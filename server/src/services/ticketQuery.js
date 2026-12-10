// Turns the queue's query-string filters into a parameterised SQL WHERE / ORDER BY.
// The queue list, the CSV export and "My tickets" all use this one builder, so the export
// always contains exactly what the filtered list shows.
const { config } = require('../config');
const { badRequest } = require('../lib/errors');
const { STATUSES } = require('../domain/lifecycle');
const { PRIORITIES, CATEGORIES } = require('../domain/validation');
const { visibilitySql } = require('./access');

const PRIORITY_RANK = `CASE t.priority WHEN 'urgent' THEN 4 WHEN 'high' THEN 3 WHEN 'normal' THEN 2 ELSE 1 END`;

// Whitelist: user input never reaches ORDER BY directly.
const SORTS = {
  created: 't.created_at',
  updated: 't.updated_at',
  priority: PRIORITY_RANK,
};

function listParam(value, allowed, label) {
  if (value === undefined || value === '') return null;
  const items = String(value).split(',').map((s) => s.trim()).filter(Boolean);
  const bad = items.filter((i) => !allowed.includes(i));
  if (bad.length) throw badRequest(`Unknown ${label}: ${bad.join(', ')}.`);
  return items;
}

// Escape the LIKE wildcards so searching for "50%" means the literal text "50%".
const escapeLike = (s) => s.replace(/[\\%_]/g, (ch) => '\\' + ch);

function buildTicketQuery(user, q = {}) {
  const params = [];
  const add = (v) => {
    params.push(v);
    return `$${params.length}`;
  };
  const where = [visibilitySql(user, params)];

  // Archived tickets are hidden from every default view.
  if (q.archived === 'only') where.push('t.archived_at IS NOT NULL');
  else if (q.archived !== 'all') where.push('t.archived_at IS NULL');

  if (q.q && String(q.q).trim()) {
    const p = add(`%${escapeLike(String(q.q).trim())}%`);
    where.push(`(t.subject ILIKE ${p} OR t.description ILIKE ${p})`);
  }

  const statuses = listParam(q.status, STATUSES, 'status');
  if (statuses) where.push(`t.status = ANY(${add(statuses)})`);
  const priorities = listParam(q.priority, PRIORITIES, 'priority');
  if (priorities) where.push(`t.priority = ANY(${add(priorities)})`);
  const categories = listParam(q.category, CATEGORIES, 'category');
  if (categories) where.push(`t.category = ANY(${add(categories)})`);

  if (q.assignee === 'unassigned') where.push('t.assignee_id IS NULL');
  else if (q.assignee === 'me') where.push(`t.assignee_id = ${add(user.id)}`);
  else if (q.assignee) {
    const id = Number(q.assignee);
    if (!Number.isInteger(id)) throw badRequest('Invalid assignee filter.');
    where.push(`t.assignee_id = ${add(id)}`);
  }

  // "My tickets": primary assignee OR collaborator.
  if (q.scope === 'mine') {
    const p = add(user.id);
    where.push(`(t.assignee_id = ${p} OR EXISTS (
      SELECT 1 FROM ticket_collaborators mc WHERE mc.ticket_id = t.id AND mc.user_id = ${p}))`);
  }

  if (q.sla === 'breaching') {
    where.push(`t.status IN ('new','open') AND t.sla_due_at < now()`);
  } else if (q.sla === 'at_risk') {
    where.push(`t.status IN ('new','open') AND t.sla_due_at >= now()
                AND t.sla_due_at < now() + make_interval(mins => ${add(config.alertWindowMinutes)})`);
  }

  const sortCol = SORTS[q.sort] || SORTS.created;
  const dir = q.dir === 'asc' ? 'ASC' : 'DESC';

  return {
    whereSql: where.join('\n  AND '),
    orderSql: `${sortCol} ${dir}, t.id ${dir}`,
    params,
  };
}

function pagination(q) {
  const pageSize = Math.min(Math.max(parseInt(q.pageSize, 10) || 20, 1), 100);
  const page = Math.max(parseInt(q.page, 10) || 1, 1);
  return { page, pageSize, offset: (page - 1) * pageSize };
}

module.exports = { buildTicketQuery, pagination };
