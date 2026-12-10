// Ticket lifecycle and SLA clock rules.
// Pure functions only: no database, no Express. Every input (including "now") is passed in,
// which makes the rules easy to unit-test and lets the seed script replay history at past times.

const STATUSES = ['new', 'open', 'pending', 'resolved', 'closed'];

const LABELS = {
  new: 'New',
  open: 'Open',
  pending: 'Pending',
  resolved: 'Resolved',
  closed: 'Closed',
};

// The only moves the server accepts. Anything not listed here is rejected with an explanation.
const TRANSITIONS = {
  new: ['open'],
  open: ['pending', 'resolved'],
  pending: ['open', 'resolved'], // pending -> open also happens automatically on a customer reply
  resolved: ['open', 'closed'], // resolved -> open = customer says it is not fixed
  closed: ['open'], // only inside the reopen window
};

// The clock runs only while the ball is in our court.
const CLOCK_RUNNING = new Set(['new', 'open']);

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

function formatDate(d) {
  return d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

/**
 * Can a ticket move from `from` to `to`?
 * Returns { ok: true } or { ok: false, reason } where reason is shown to the user as-is.
 */
function checkTransition({ from, to, closedAt, now, reopenWindowDays, role }) {
  if (!STATUSES.includes(to)) {
    return { ok: false, reason: `"${to}" is not a valid status.` };
  }
  if (from === to) {
    return { ok: false, reason: `Ticket is already ${LABELS[to]}.` };
  }
  if (!TRANSITIONS[from].includes(to)) {
    const allowed = TRANSITIONS[from].map((s) => LABELS[s]).join(' or ');
    return {
      ok: false,
      reason: `Cannot move a ticket from ${LABELS[from]} to ${LABELS[to]}. From ${LABELS[from]} it can only move to ${allowed}.`,
    };
  }
  if (to === 'closed' && role !== 'supervisor') {
    return { ok: false, reason: 'Only supervisors can close tickets. Mark it Resolved instead.' };
  }
  if (from === 'closed') {
    const deadline = new Date(new Date(closedAt).getTime() + reopenWindowDays * DAY);
    if (now > deadline) {
      return {
        ok: false,
        reason: `Cannot reopen: closed tickets can only be reopened within ${reopenWindowDays} days, and this one's window ended ${formatDate(deadline)}.`,
      };
    }
  }
  return { ok: true };
}

/** All statuses this ticket could move to right now (used to draw the buttons in the UI). */
function allowedTransitions({ ticket, now, reopenWindowDays, role }) {
  return TRANSITIONS[ticket.status].filter(
    (to) =>
      checkTransition({ from: ticket.status, to, closedAt: ticket.closed_at, now, reopenWindowDays, role })
        .ok,
  );
}

/**
 * The column changes a status move causes, besides `status` itself.
 *
 * - Entering Pending remembers when the pause started.
 * - Leaving Pending pushes the deadline back by the length of the pause, so time spent waiting
 *   on the customer never counts against the agent.
 * - Reopening a Resolved/Closed ticket starts a fresh SLA cycle with a fresh deadline.
 */
function slaChangesFor({ ticket, to, now, targetMinutes }) {
  const from = ticket.status;
  const changes = {};

  if (to === 'pending') {
    changes.pending_since = now;
  }
  if (from === 'pending') {
    const pausedMs = now.getTime() - new Date(ticket.pending_since).getTime();
    changes.sla_due_at = new Date(new Date(ticket.sla_due_at).getTime() + pausedMs);
    changes.pending_since = null;
  }
  if (to === 'resolved') {
    changes.resolved_at = now;
  }
  if (to === 'closed') {
    changes.closed_at = now;
  }
  if (to === 'open' && (from === 'resolved' || from === 'closed')) {
    changes.sla_cycle = ticket.sla_cycle + 1;
    changes.sla_due_at = new Date(now.getTime() + targetMinutes * MINUTE);
    changes.resolved_at = null;
    changes.closed_at = null;
  }
  return changes;
}

/**
 * Where the clock stands right now.
 * state: 'breached' | 'at_risk' | 'ok' | 'paused' | 'stopped'
 * remainingMs: time left before breach (negative once breached; frozen while paused).
 */
function slaState(ticket, now, alertWindowMinutes) {
  const due = new Date(ticket.sla_due_at).getTime();
  if (ticket.status === 'pending') {
    return { state: 'paused', remainingMs: due - new Date(ticket.pending_since).getTime() };
  }
  if (!CLOCK_RUNNING.has(ticket.status)) {
    return { state: 'stopped', remainingMs: null };
  }
  const remainingMs = due - now.getTime();
  if (remainingMs < 0) return { state: 'breached', remainingMs };
  if (remainingMs < alertWindowMinutes * MINUTE) return { state: 'at_risk', remainingMs };
  return { state: 'ok', remainingMs };
}

/** When the priority changes, the deadline moves by the difference between the two targets. */
function dueAfterPriorityChange(ticket, oldTargetMinutes, newTargetMinutes) {
  const delta = (newTargetMinutes - oldTargetMinutes) * MINUTE;
  return new Date(new Date(ticket.sla_due_at).getTime() + delta);
}

module.exports = {
  STATUSES,
  LABELS,
  TRANSITIONS,
  CLOCK_RUNNING,
  checkTransition,
  allowedTransitions,
  slaChangesFor,
  slaState,
  dueAfterPriorityChange,
};
