const express = require('express');
const db = require('../db');
const { visibilitySql } = require('../services/access');

const router = express.Router();

// Every number is a SQL aggregate, scoped to what the user can see.
// Supervisors see the whole queue; agents see their own work plus the unassigned pile.
router.get('/', async (req, res) => {
  const params = [];
  const vis = visibilitySql(req.user, params);
  const live = `${vis} AND t.archived_at IS NULL`;

  const [headline, byStatus, byAgent, weekly] = await Promise.all([
    db.query(
      `SELECT
         COUNT(*) FILTER (WHERE t.status IN ('new', 'open'))                           AS open,
         COUNT(*) FILTER (WHERE t.status = 'pending')                                  AS pending,
         COUNT(*) FILTER (WHERE t.status IN ('new', 'open') AND t.sla_due_at < now())  AS breaching,
         COUNT(*) FILTER (WHERE t.status = 'new' AND t.assignee_id IS NULL)            AS unassigned
       FROM tickets t WHERE ${live}`,
      params,
    ),
    db.query(`SELECT t.status, COUNT(*) AS count FROM tickets t WHERE ${live} GROUP BY t.status`, params),
    db.query(
      `SELECT u.id, u.name,
              COUNT(t.id) FILTER (WHERE t.status = 'new')      AS new,
              COUNT(t.id) FILTER (WHERE t.status = 'open')     AS open,
              COUNT(t.id) FILTER (WHERE t.status = 'pending')  AS pending,
              COUNT(t.id) FILTER (WHERE t.status = 'resolved') AS resolved,
              COUNT(t.id) FILTER (WHERE t.status IN ('new','open') AND t.sla_due_at < now()) AS breaching
       FROM users u
       LEFT JOIN tickets t ON t.assignee_id = u.id AND ${live}
       WHERE u.role = 'agent'
       GROUP BY u.id, u.name
       ORDER BY u.name`,
      params,
    ),
    // Resolutions come from the timeline, not from tickets.resolved_at, so a ticket that was
    // resolved, reopened and resolved again counts in both weeks. generate_series fills empty weeks.
    db.query(
      `WITH weeks AS (
         SELECT generate_series(date_trunc('week', now()) - interval '7 weeks',
                                date_trunc('week', now()), interval '1 week') AS week_start
       )
       SELECT w.week_start, COUNT(e.id) AS resolved
       FROM weeks w
       LEFT JOIN (
         SELECT e.id, e.created_at FROM ticket_events e
         JOIN tickets t ON t.id = e.ticket_id
         WHERE e.type = 'status_changed' AND e.new_value = 'resolved' AND ${live}
       ) e ON e.created_at >= w.week_start AND e.created_at < w.week_start + interval '1 week'
       GROUP BY w.week_start
       ORDER BY w.week_start`,
      params,
    ),
  ]);

  const weeklyRows = weekly.rows;
  res.json({
    headline: {
      ...headline.rows[0],
      resolvedThisWeek: weeklyRows[weeklyRows.length - 1]?.resolved ?? 0,
    },
    byStatus: Object.fromEntries(byStatus.rows.map((r) => [r.status, r.count])),
    byAgent: byAgent.rows,
    resolvedPerWeek: weeklyRows,
  });
});

module.exports = router;
