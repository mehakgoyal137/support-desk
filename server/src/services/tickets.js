// Every change to a ticket goes through this file. Each function:
//   1. checks permissions,
//   2. checks the business rule,
//   3. updates the ticket,
//   4. appends a timeline event,
// using the caller's transaction client, so 3 and 4 always commit together.
// `now` is a parameter everywhere so the seed script can replay realistic history.

const { config } = require('../config');
const { badRequest, forbidden, notFound, conflict } = require('../lib/errors');
const lifecycle = require('../domain/lifecycle');
const { validateTicketInput } = require('../domain/validation');
const { isSupervisor, canView, canAct, assertCanAct, assertNotArchived } = require('./access');

const MINUTE = 60 * 1000;

// ---------- low-level helpers ----------

async function loadTicket(c, id, { lock = false } = {}) {
  const { rows } = await c.query(`SELECT * FROM tickets WHERE id = $1 ${lock ? 'FOR UPDATE' : ''}`, [id]);
  if (!rows[0]) throw notFound(`Ticket #${id} not found.`);
  const collab = await c.query('SELECT user_id FROM ticket_collaborators WHERE ticket_id = $1', [id]);
  rows[0].collaborator_ids = collab.rows.map((r) => r.user_id);
  return rows[0];
}

// Only internal code calls this, with a fixed set of column names, so building SET from keys is safe.
async function updateTicketRow(c, id, changes) {
  const keys = Object.keys(changes);
  const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
  const { rows } = await c.query(`UPDATE tickets SET ${sets} WHERE id = $1 RETURNING *`, [
    id,
    ...keys.map((k) => changes[k]),
  ]);
  return rows[0];
}

async function logEvent(c, { ticketId, actorId, type, oldValue = null, newValue = null, replyId = null, meta = null, at }) {
  await c.query(
    `INSERT INTO ticket_events (ticket_id, actor_id, type, old_value, new_value, reply_id, meta, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [ticketId, actorId, type, oldValue, newValue, replyId, meta ? JSON.stringify(meta) : null, at],
  );
}

async function targetMinutes(c, priority) {
  const { rows } = await c.query('SELECT target_minutes FROM sla_policies WHERE priority = $1', [priority]);
  return rows[0].target_minutes;
}

async function getAgent(c, userId) {
  const { rows } = await c.query('SELECT id, name, role FROM users WHERE id = $1', [userId]);
  if (!rows[0]) throw badRequest(`User #${userId} does not exist.`);
  if (rows[0].role !== 'agent') throw badRequest(`${rows[0].name} is not an agent. Tickets can only be assigned to agents.`);
  return rows[0];
}

// ---------- create / edit ----------

async function createTicket(c, user, body, now = new Date()) {
  const input = validateTicketInput(body);

  // Supervisors choose the assignee (or leave it unassigned). An agent's new ticket is theirs.
  let assigneeId = null;
  if (isSupervisor(user)) {
    if (body.assignee_id != null) assigneeId = (await getAgent(c, Number(body.assignee_id))).id;
  } else {
    if (body.assignee_id != null && Number(body.assignee_id) !== user.id) {
      throw forbidden('Agents can only create tickets assigned to themselves.');
    }
    assigneeId = user.id;
  }

  const target = await targetMinutes(c, input.priority);
  const { rows } = await c.query(
    `INSERT INTO tickets (subject, description, requester_name, requester_email, priority, category,
                          assignee_id, created_by, created_at, updated_at, sla_due_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, $10) RETURNING *`,
    [
      input.subject,
      input.description,
      input.requester_name,
      input.requester_email,
      input.priority,
      input.category,
      assigneeId,
      user.id,
      now,
      new Date(now.getTime() + target * MINUTE),
    ],
  );
  const ticket = rows[0];
  await logEvent(c, { ticketId: ticket.id, actorId: user.id, type: 'created', newValue: 'new', at: now });
  if (assigneeId) {
    await logEvent(c, {
      ticketId: ticket.id,
      actorId: user.id,
      type: 'reassigned',
      newValue: String(assigneeId),
      at: now,
    });
  }
  return ticket;
}

async function updateTicket(c, user, ticket, body, now = new Date()) {
  assertCanAct(user, ticket);
  assertNotArchived(ticket);
  const input = validateTicketInput(body, { partial: true });

  const changes = {};
  const diff = {};
  for (const [k, v] of Object.entries(input)) {
    if (v !== undefined && v !== ticket[k]) {
      changes[k] = v;
      diff[k] = k === 'description' ? { changed: true } : { from: ticket[k], to: v };
    }
  }
  if (!Object.keys(changes).length) return ticket;

  if (changes.priority) {
    const [oldT, newT] = [await targetMinutes(c, ticket.priority), await targetMinutes(c, changes.priority)];
    changes.sla_due_at = lifecycle.dueAfterPriorityChange(ticket, oldT, newT);
  }
  changes.updated_at = now;
  const updated = await updateTicketRow(c, ticket.id, changes);
  await logEvent(c, { ticketId: ticket.id, actorId: user.id, type: 'edited', meta: diff, at: now });
  return updated;
}

// ---------- lifecycle ----------

async function changeStatus(c, user, ticket, to, now = new Date(), { reason = null } = {}) {
  assertCanAct(user, ticket);
  assertNotArchived(ticket);

  const check = lifecycle.checkTransition({
    from: ticket.status,
    to,
    closedAt: ticket.closed_at,
    now,
    reopenWindowDays: config.reopenWindowDays,
    role: user.role,
  });
  if (!check.ok) throw conflict(check.reason);

  const changes = {
    status: to,
    ...lifecycle.slaChangesFor({ ticket, to, now, targetMinutes: await targetMinutes(c, ticket.priority) }),
    updated_at: now,
  };
  const updated = await updateTicketRow(c, ticket.id, changes);
  await logEvent(c, {
    ticketId: ticket.id,
    actorId: user.id,
    type: 'status_changed',
    oldValue: ticket.status,
    newValue: to,
    meta: reason ? { reason } : null,
    at: now,
  });
  updated.collaborator_ids = ticket.collaborator_ids;
  return updated;
}

async function reassign(c, user, ticket, assigneeId, now = new Date()) {
  assertNotArchived(ticket);
  if (ticket.status === 'closed') throw conflict('Closed tickets cannot be reassigned. Reopen it first.');

  if (!isSupervisor(user)) {
    const claimingUnassigned = ticket.assignee_id === null && assigneeId === user.id;
    if (!claimingUnassigned) {
      if (ticket.assignee_id === user.id) {
        throw forbidden('Agents cannot reassign a ticket away from themselves. Ask a supervisor.');
      }
      throw forbidden('Only supervisors can reassign tickets. Agents can only pick up unassigned tickets.');
    }
  }
  if (assigneeId === null && !isSupervisor(user)) throw forbidden('Only supervisors can unassign tickets.');

  const target = assigneeId === null ? null : await getAgent(c, assigneeId);
  if (ticket.assignee_id === assigneeId) {
    throw conflict(target ? `Ticket is already assigned to ${target.name}.` : 'Ticket is already unassigned.');
  }

  const updated = await updateTicketRow(c, ticket.id, { assignee_id: assigneeId, updated_at: now });
  await logEvent(c, {
    ticketId: ticket.id,
    actorId: user.id,
    type: 'reassigned',
    oldValue: ticket.assignee_id === null ? null : String(ticket.assignee_id),
    newValue: assigneeId === null ? null : String(assigneeId),
    at: now,
  });

  // The new primary assignee should not also be listed as a collaborator.
  if (assigneeId !== null && ticket.collaborator_ids.includes(assigneeId)) {
    await c.query('DELETE FROM ticket_collaborators WHERE ticket_id = $1 AND user_id = $2', [ticket.id, assigneeId]);
    await logEvent(c, {
      ticketId: ticket.id,
      actorId: user.id,
      type: 'collaborator_removed',
      oldValue: String(assigneeId),
      meta: { reason: 'became primary assignee' },
      at: now,
    });
  }
  return updated;
}

// ---------- replies ----------

async function addReply(c, user, ticket, { body, internal = false, fromCustomer = false }, now = new Date()) {
  assertCanAct(user, ticket);
  const text = typeof body === 'string' ? body.trim() : '';
  if (!text) throw badRequest('Reply cannot be empty.');
  if (text.length > 20000) throw badRequest('Reply must be at most 20000 characters.');
  if (fromCustomer && internal) throw badRequest('A customer reply cannot be an internal note.');

  const { rows } = await c.query(
    `INSERT INTO replies (ticket_id, author_id, source, is_internal, body, created_at)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [ticket.id, user.id, fromCustomer ? 'customer' : 'agent', Boolean(internal), text, now],
  );
  const reply = rows[0];
  await logEvent(c, {
    ticketId: ticket.id,
    actorId: user.id,
    type: 'reply_added',
    newValue: internal ? 'internal' : 'public',
    replyId: reply.id,
    meta: { source: reply.source },
    at: now,
  });

  // Side effects on the lifecycle (archived tickets keep their status untouched).
  if (!ticket.archived_at) {
    if (fromCustomer && ticket.status === 'pending') {
      // The customer answered: the ticket is back in our court and the clock resumes.
      await changeStatus(c, user, ticket, 'open', now, { reason: 'customer replied' });
      return reply;
    }
    if (!fromCustomer && !internal && ticket.status === 'new') {
      // First public answer from staff means someone is working on it.
      await changeStatus(c, user, ticket, 'open', now, { reason: 'first public reply' });
      return reply;
    }
  }
  await updateTicketRow(c, ticket.id, { updated_at: now });
  return reply;
}

// ---------- collaborators ----------

function assertCanManageCollaborators(user, ticket) {
  if (!isSupervisor(user) && ticket.assignee_id !== user.id) {
    throw forbidden('Only the primary assignee or a supervisor can change collaborators.');
  }
}

async function addCollaborator(c, user, ticket, userId, now = new Date()) {
  assertCanManageCollaborators(user, ticket);
  assertNotArchived(ticket);
  const agent = await getAgent(c, userId);
  if (ticket.assignee_id === agent.id) throw conflict(`${agent.name} is already the primary assignee.`);
  if (ticket.collaborator_ids.includes(agent.id)) throw conflict(`${agent.name} is already a collaborator.`);
  await c.query('INSERT INTO ticket_collaborators (ticket_id, user_id, added_at) VALUES ($1, $2, $3)', [
    ticket.id,
    agent.id,
    now,
  ]);
  await logEvent(c, { ticketId: ticket.id, actorId: user.id, type: 'collaborator_added', newValue: String(agent.id), at: now });
  await updateTicketRow(c, ticket.id, { updated_at: now });
}

async function removeCollaborator(c, user, ticket, userId, now = new Date()) {
  assertCanManageCollaborators(user, ticket);
  assertNotArchived(ticket);
  if (!ticket.collaborator_ids.includes(userId)) throw notFound('That user is not a collaborator on this ticket.');
  await c.query('DELETE FROM ticket_collaborators WHERE ticket_id = $1 AND user_id = $2', [ticket.id, userId]);
  await logEvent(c, { ticketId: ticket.id, actorId: user.id, type: 'collaborator_removed', oldValue: String(userId), at: now });
  await updateTicketRow(c, ticket.id, { updated_at: now });
}

// ---------- archive ----------

async function archive(c, user, ticket, now = new Date()) {
  assertCanAct(user, ticket);
  if (ticket.archived_at) throw conflict('Ticket is already archived.');
  const updated = await updateTicketRow(c, ticket.id, { archived_at: now, updated_at: now });
  await logEvent(c, { ticketId: ticket.id, actorId: user.id, type: 'archived', at: now });
  return updated;
}

async function restore(c, user, ticket, now = new Date()) {
  assertCanAct(user, ticket);
  if (!ticket.archived_at) throw conflict('Ticket is not archived.');
  const updated = await updateTicketRow(c, ticket.id, { archived_at: null, updated_at: now });
  await logEvent(c, { ticketId: ticket.id, actorId: user.id, type: 'restored', at: now });
  return updated;
}

// ---------- SLA alerts ----------

async function acknowledgeAlert(c, user, ticket, now = new Date()) {
  if (!isSupervisor(user) && ticket.assignee_id !== user.id) {
    throw forbidden('You can only acknowledge alerts for tickets assigned to you.');
  }
  if (ticket.archived_at) throw conflict('Archived tickets have no active alerts.');
  const { state } = lifecycle.slaState(ticket, now, config.alertWindowMinutes);
  if (state !== 'breached' && state !== 'at_risk') throw conflict('This ticket has no active SLA alert.');

  const { rowCount } = await c.query(
    `INSERT INTO alert_acks (ticket_id, sla_cycle, kind, user_id, acked_at)
     VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
    [ticket.id, ticket.sla_cycle, state, user.id, now],
  );
  if (!rowCount) throw conflict('This alert has already been acknowledged.');
  await logEvent(c, {
    ticketId: ticket.id,
    actorId: user.id,
    type: 'alert_acknowledged',
    newValue: state,
    meta: { sla_cycle: ticket.sla_cycle },
    at: now,
  });
}

// ---------- read helpers for the detail page ----------

// `ackedKinds`: alert kinds ('at_risk' / 'breached') already acknowledged in the ticket's current SLA cycle.
function permissionsFor(user, ticket, now = new Date(), ackedKinds = []) {
  const act = canAct(user, ticket) && !ticket.archived_at;
  const { state } = lifecycle.slaState(ticket, now, config.alertWindowMinutes);
  return {
    canView: canView(user, ticket),
    canAct: canAct(user, ticket),
    canEdit: act,
    canReply: canAct(user, ticket),
    canReassign: isSupervisor(user) && !ticket.archived_at && ticket.status !== 'closed',
    canClaim: !isSupervisor(user) && ticket.assignee_id === null && !ticket.archived_at,
    canManageCollaborators: (isSupervisor(user) || ticket.assignee_id === user.id) && !ticket.archived_at,
    canArchive: canAct(user, ticket),
    canAcknowledge:
      (isSupervisor(user) || ticket.assignee_id === user.id) &&
      !ticket.archived_at &&
      (state === 'breached' || state === 'at_risk') &&
      !ackedKinds.includes(state),
    allowedTransitions: act
      ? lifecycle.allowedTransitions({ ticket, now, reopenWindowDays: config.reopenWindowDays, role: user.role })
      : [],
  };
}

module.exports = {
  loadTicket,
  createTicket,
  updateTicket,
  changeStatus,
  reassign,
  addReply,
  addCollaborator,
  removeCollaborator,
  archive,
  restore,
  acknowledgeAlert,
  permissionsFor,
};
