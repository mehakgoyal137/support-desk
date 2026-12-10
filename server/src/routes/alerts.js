const express = require('express');
const db = require('../db');
const { config } = require('../config');
const { parseId } = require('../domain/validation');
const { visibilitySql, assertCanView } = require('../services/access');
const svc = require('../services/tickets');

const router = express.Router();

// A ticket is in alerts when its clock is running and it is past, or within the window of, its deadline,
// AND nobody has acknowledged this kind of alert during the current SLA cycle.
// Reopening bumps sla_cycle, so old acknowledgements stop matching and the alert comes back.
function alertsSql(user) {
  const params = [config.alertWindowMinutes];
  const vis = visibilitySql(user, params);
  const kind = `CASE WHEN t.sla_due_at < now() THEN 'breached' ELSE 'at_risk' END`;
  const sql = `
    FROM tickets t
    LEFT JOIN users u ON u.id = t.assignee_id
    WHERE ${vis}
      AND t.archived_at IS NULL
      AND t.status IN ('new', 'open')
      AND t.sla_due_at < now() + make_interval(mins => $1)
      AND NOT EXISTS (
        SELECT 1 FROM alert_acks a
        WHERE a.ticket_id = t.id AND a.sla_cycle = t.sla_cycle AND a.kind = ${kind})`;
  return { sql, params, kind };
}

router.get('/', async (req, res) => {
  const { sql, params, kind } = alertsSql(req.user);
  const { rows } = await db.query(
    `SELECT t.id, t.subject, t.priority, t.status, t.sla_due_at, t.sla_cycle, t.assignee_id,
            u.name AS assignee_name, ${kind} AS kind,
            (COALESCE(t.assignee_id = $${params.length + 1}, false) OR $${params.length + 2}) AS can_acknowledge
     ${sql}
     ORDER BY t.sla_due_at`,
    [...params, req.user.id, req.user.role === 'supervisor'],
  );
  res.json({ alerts: rows, windowMinutes: config.alertWindowMinutes });
});

// Powers the badge in the navigation bar.
router.get('/count', async (req, res) => {
  const { sql, params } = alertsSql(req.user);
  const { rows } = await db.query(`SELECT COUNT(*) AS count ${sql}`, params);
  res.json({ count: rows[0].count });
});

router.post('/:ticketId/ack', async (req, res) => {
  const id = parseId(req.params.ticketId, 'ticket id');
  await db.tx(async (c) => {
    const ticket = await svc.loadTicket(c, id, { lock: true });
    assertCanView(req.user, ticket);
    await svc.acknowledgeAlert(c, req.user, ticket);
  });
  res.json({ ok: true });
});

module.exports = router;
