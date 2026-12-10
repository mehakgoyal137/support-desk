// Who may see and who may act on a ticket. Every route goes through these; the UI only mirrors them.
//
// Supervisors: see and act on everything.
// Agents: see tickets they are assigned to, collaborate on, or that are unassigned (so they can pick
//         them up). They can only ACT on tickets where they are the primary assignee or a collaborator.
const { forbidden, conflict } = require('../lib/errors');

const isSupervisor = (user) => user.role === 'supervisor';

function isInvolved(user, ticket) {
  return ticket.assignee_id === user.id || (ticket.collaborator_ids || []).includes(user.id);
}

function canView(user, ticket) {
  return isSupervisor(user) || ticket.assignee_id === null || isInvolved(user, ticket);
}

function canAct(user, ticket) {
  return isSupervisor(user) || isInvolved(user, ticket);
}

function assertCanView(user, ticket) {
  if (!canView(user, ticket)) throw forbidden(`You don't have access to ticket #${ticket.id}.`);
}

function assertCanAct(user, ticket) {
  if (!canAct(user, ticket)) {
    throw forbidden(
      ticket.assignee_id === null
        ? `Ticket #${ticket.id} is unassigned. Pick it up before working on it.`
        : `You can only work on tickets where you are the primary assignee or a collaborator.`,
    );
  }
}

function assertNotArchived(ticket) {
  if (ticket.archived_at) throw conflict(`Ticket #${ticket.id} is archived. Restore it before changing it.`);
}

/**
 * SQL fragment restricting a query on `tickets t` to what this user may see.
 * Pushes its parameter onto `params` so the caller's $n numbering stays correct.
 */
function visibilitySql(user, params) {
  if (isSupervisor(user)) return 'TRUE';
  params.push(user.id);
  const p = `$${params.length}`;
  return `(t.assignee_id = ${p} OR t.assignee_id IS NULL OR EXISTS (
            SELECT 1 FROM ticket_collaborators tc WHERE tc.ticket_id = t.id AND tc.user_id = ${p}))`;
}

module.exports = {
  isSupervisor,
  canView,
  canAct,
  assertCanView,
  assertCanAct,
  assertNotArchived,
  visibilitySql,
};
