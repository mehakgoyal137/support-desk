const { badRequest } = require('../lib/errors');

const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const CATEGORIES = ['bug', 'billing', 'how_to', 'account', 'other'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function str(value, field, { min = 0, max }, errors) {
  if (typeof value !== 'string') {
    errors.push(`${field} must be text`);
    return undefined;
  }
  const v = value.trim();
  if (v.length < min) errors.push(min === 1 ? `${field} is required` : `${field} is too short`);
  if (max && v.length > max) errors.push(`${field} must be at most ${max} characters`);
  return v;
}

/**
 * Validates ticket fields. With partial=true (editing) only the fields present are checked.
 * Returns a clean object containing only known fields.
 */
function validateTicketInput(body, { partial = false } = {}) {
  const errors = [];
  const out = {};
  const has = (k) => body[k] !== undefined;
  const need = (k) => !partial || has(k);

  if (need('subject')) out.subject = str(body.subject ?? '', 'Subject', { min: 1, max: 200 }, errors);
  if (need('description'))
    out.description = str(body.description ?? '', 'Description', { max: 10000 }, errors);
  if (need('requester_name'))
    out.requester_name = str(body.requester_name ?? '', 'Requester name', { min: 1, max: 120 }, errors);
  if (need('requester_email')) {
    const email = str(body.requester_email ?? '', 'Requester email', { min: 1, max: 200 }, errors);
    if (email && !EMAIL_RE.test(email)) errors.push('Requester email is not a valid email address');
    out.requester_email = email?.toLowerCase();
  }
  if (need('priority')) {
    if (!PRIORITIES.includes(body.priority)) errors.push(`Priority must be one of: ${PRIORITIES.join(', ')}`);
    out.priority = body.priority;
  }
  if (need('category')) {
    if (!CATEGORIES.includes(body.category)) errors.push(`Category must be one of: ${CATEGORIES.join(', ')}`);
    out.category = body.category;
  }

  if (errors.length) throw badRequest(errors.join('. ') + '.', { errors });
  return out;
}

function parseId(value, label = 'id') {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw badRequest(`Invalid ${label}.`);
  return n;
}

module.exports = { PRIORITIES, CATEGORIES, validateTicketInput, parseId };
