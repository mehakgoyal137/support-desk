const express = require('express');
const db = require('../db');
const { config } = require('../config');
const { HttpError, badRequest } = require('../lib/errors');
const { parseId } = require('../domain/validation');
const { slaState } = require('../domain/lifecycle');
const { assertCanView } = require('../services/access');
const { buildTicketQuery, pagination } = require('../services/ticketQuery');
const svc = require('../services/tickets');

const router = express.Router();

const LIST_COLUMNS = `t.id, t.subject, t.status, t.priority, t.category, t.requester_name, t.requester_email,
  t.assignee_id, u.name AS assignee_name, t.created_at, t.updated_at, t.archived_at,
  t.sla_due_at, t.pending_since, t.sla_cycle`;

function withSla(t, now = new Date()) {
  const { state, remainingMs } = slaState(t, now, config.alertWindowMinutes);
  return { ...t, sla_state: state, sla_remaining_ms: remainingMs };
}

// ---------- queue list (search, filter, sort, paginate — all in SQL) ----------

router.get('/', async (req, res) => {
  const { whereSql, orderSql, params } = buildTicketQuery(req.user, req.query);
  const { page, pageSize, offset } = pagination(req.query);

  const [items, count] = await Promise.all([
    db.query(
      `SELECT ${LIST_COLUMNS}
       FROM tickets t LEFT JOIN users u ON u.id = t.assignee_id
       WHERE ${whereSql}
       ORDER BY ${orderSql}
       LIMIT ${pageSize} OFFSET ${offset}`,
      params,
    ),
    db.query(`SELECT COUNT(*) AS total FROM tickets t WHERE ${whereSql}`, params),
  ]);

  const total = count.rows[0].total;
  const now = new Date();
  res.json({
    items: items.rows.map((t) => withSla(t, now)),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  });
});

// ---------- CSV export of the currently filtered queue ----------
// Must be registered before "/:id" or Express would treat "export.csv" as an id.

const csvCell = (v) => {
  if (v === null || v === undefined) return '';
  const s = v instanceof Date ? v.toISOString() : String(v);
  // Prefix formula-like values so spreadsheet apps don't execute them (CSV injection).
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

router.get('/export.csv', async (req, res) => {
  const { whereSql, orderSql, params } = buildTicketQuery(req.user, req.query);
  const { rows } = await db.query(
    `SELECT ${LIST_COLUMNS}
     FROM tickets t LEFT JOIN users u ON u.id = t.assignee_id
     WHERE ${whereSql}
     ORDER BY ${orderSql}
     LIMIT 10000`,
    params,
  );
  const now = new Date();
  const header = ['id', 'subject', 'status', 'priority', 'category', 'requester_name', 'requester_email',
    'assignee', 'sla_state', 'sla_due_at', 'created_at', 'updated_at'];
  const lines = rows.map((r) => {
    const t = withSla(r, now);
    return [t.id, t.subject, t.status, t.priority, t.category, t.requester_name, t.requester_email,
      t.assignee_name, t.sla_state, t.sla_due_at, t.created_at, t.updated_at].map(csvCell).join(',');
  });
  const filename = `tickets-${now.toISOString().slice(0, 10)}.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send([header.join(','), ...lines].join('\r\n'));
});

// ---------- bulk actions: per-ticket results, never all-or-nothing ----------

router.post('/bulk', async (req, res) => {
  const { ids, action } = req.body || {};
  if (!Array.isArray(ids) || ids.length === 0) throw badRequest('Select at least one ticket.');
  if (ids.length > 200) throw badRequest('You can act on at most 200 tickets at once.');
  if (!['reassign', 'close'].includes(action)) throw badRequest('Action must be "reassign" or "close".');
  const uniqueIds = [...new Set(ids.map((id) => parseId(id, 'ticket id')))];
  const assigneeId = action === 'reassign' ? parseId(req.body.assigneeId, 'assignee') : null;

  const results = [];
  for (const id of uniqueIds) {
    try {
      // One transaction per ticket: a refusal on one ticket doesn't roll back the others.
      await db.tx(async (c) => {
        const ticket = await svc.loadTicket(c, id, { lock: true });
        assertCanView(req.user, ticket);
        if (action === 'close') await svc.changeStatus(c, req.user, ticket, 'closed');
        else await svc.reassign(c, req.user, ticket, assigneeId);
      });
      results.push({ id, ok: true });
    } catch (err) {
      if (!(err instanceof HttpError)) throw err;
      results.push({ id, ok: false, reason: err.message });
    }
  }
  const succeeded = results.filter((r) => r.ok).length;
  res.json({ action, succeeded, failed: results.length - succeeded, results });
});

// ---------- create ----------

router.post('/', async (req, res) => {
  const ticket = await db.tx((c) => svc.createTicket(c, req.user, req.body || {}));
  res.status(201).json({ ticket });
});

// ---------- one ticket: details, replies, timeline ----------

router.get('/:id', async (req, res) => {
  const id = parseId(req.params.id, 'ticket id');
  const ticket = await svc.loadTicket(db, id);
  assertCanView(req.user, ticket);

  const [assignee, collaborators, replies, timeline, acks] = await Promise.all([
    ticket.assignee_id
      ? db.query('SELECT id, name FROM users WHERE id = $1', [ticket.assignee_id])
      : { rows: [] },
    db.query(
      `SELECT u.id, u.name, tc.added_at FROM ticket_collaborators tc JOIN users u ON u.id = tc.user_id
       WHERE tc.ticket_id = $1 ORDER BY tc.added_at`,
      [id],
    ),
    db.query(
      `SELECT r.*, u.name AS author_name FROM replies r JOIN users u ON u.id = r.author_id
       WHERE r.ticket_id = $1 ORDER BY r.created_at, r.id`,
      [id],
    ),
    db.query(
      `SELECT e.id, e.type, e.old_value, e.new_value, e.meta, e.created_at, e.reply_id,
              a.name AS actor_name,
              ou.name AS old_user_name, nu.name AS new_user_name,
              r.is_internal AS reply_internal, r.source AS reply_source, left(r.body, 140) AS reply_excerpt
       FROM ticket_events e
       JOIN users a ON a.id = e.actor_id
       -- old_value/new_value hold user ids only for these event types; compare as text so a
       -- status value like 'open' is never cast to int.
       LEFT JOIN users ou ON e.type IN ('reassigned','collaborator_added','collaborator_removed') AND ou.id::text = e.old_value
       LEFT JOIN users nu ON e.type IN ('reassigned','collaborator_added','collaborator_removed') AND nu.id::text = e.new_value
       LEFT JOIN replies r ON r.id = e.reply_id
       WHERE e.ticket_id = $1
       ORDER BY e.created_at, e.id`,
      [id],
    ),
    db.query('SELECT kind FROM alert_acks WHERE ticket_id = $1 AND sla_cycle = $2', [id, ticket.sla_cycle]),
  ]);

  const now = new Date();
  res.json({
    ticket: { ...withSla(ticket, now), assignee_name: assignee.rows[0]?.name ?? null },
    collaborators: collaborators.rows,
    replies: replies.rows,
    timeline: timeline.rows,
    permissions: svc.permissionsFor(req.user, ticket, now, acks.rows.map((r) => r.kind)),
    reopenWindowDays: config.reopenWindowDays,
  });
});

// Small helper: load + lock the ticket, check visibility, run the action, all in one transaction.
function ticketAction(handler) {
  return async (req, res) => {
    const id = parseId(req.params.id, 'ticket id');
    const result = await db.tx(async (c) => {
      const ticket = await svc.loadTicket(c, id, { lock: true });
      assertCanView(req.user, ticket);
      return handler(c, req, ticket);
    });
    res.json(result ?? { ok: true });
  };
}

router.patch('/:id', ticketAction(async (c, req, t) => ({ ticket: await svc.updateTicket(c, req.user, t, req.body || {}) })));

router.post('/:id/status', ticketAction(async (c, req, t) => {
  const status = req.body?.status;
  if (typeof status !== 'string') throw badRequest('status is required.');
  return { ticket: await svc.changeStatus(c, req.user, t, status) };
}));

router.post('/:id/assign', ticketAction(async (c, req, t) => {
  const raw = req.body?.assigneeId;
  const assigneeId = raw === null ? null : parseId(raw, 'assignee');
  return { ticket: await svc.reassign(c, req.user, t, assigneeId) };
}));

router.post('/:id/replies', ticketAction(async (c, req, t) => {
  const { body, internal, fromCustomer } = req.body || {};
  return { reply: await svc.addReply(c, req.user, t, { body, internal: !!internal, fromCustomer: !!fromCustomer }) };
}));

router.post('/:id/collaborators', ticketAction(async (c, req, t) => {
  await svc.addCollaborator(c, req.user, t, parseId(req.body?.userId, 'user'));
}));

router.delete('/:id/collaborators/:userId', ticketAction(async (c, req, t) => {
  await svc.removeCollaborator(c, req.user, t, parseId(req.params.userId, 'user'));
}));

router.post('/:id/archive', ticketAction(async (c, req, t) => ({ ticket: await svc.archive(c, req.user, t) })));
router.post('/:id/restore', ticketAction(async (c, req, t) => ({ ticket: await svc.restore(c, req.user, t) })));

module.exports = router;
