const test = require('node:test');
const assert = require('node:assert/strict');
const { checkTransition, slaChangesFor, slaState, allowedTransitions } = require('../src/domain/lifecycle');

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const now = new Date('2026-12-09T12:00:00Z');

test('allows the happy path New -> Open -> Pending -> Open -> Resolved -> Closed', () => {
  const steps = [['new', 'open'], ['open', 'pending'], ['pending', 'open'], ['open', 'resolved'], ['resolved', 'closed']];
  for (const [from, to] of steps) {
    assert.equal(checkTransition({ from, to, now, reopenWindowDays: 7, role: 'supervisor' }).ok, true, `${from}->${to}`);
  }
});

test('rejects skipping states, with a reason', () => {
  const r = checkTransition({ from: 'new', to: 'resolved', now, reopenWindowDays: 7, role: 'supervisor' });
  assert.equal(r.ok, false);
  assert.match(r.reason, /Cannot move a ticket from New to Resolved/);
});

test('only supervisors can close', () => {
  const r = checkTransition({ from: 'resolved', to: 'closed', now, reopenWindowDays: 7, role: 'agent' });
  assert.equal(r.ok, false);
  assert.match(r.reason, /Only supervisors/);
});

test('closed tickets reopen only inside the window', () => {
  const inside = checkTransition({ from: 'closed', to: 'open', closedAt: new Date(now - 6 * DAY), now, reopenWindowDays: 7, role: 'agent' });
  const outside = checkTransition({ from: 'closed', to: 'open', closedAt: new Date(now - 8 * DAY), now, reopenWindowDays: 7, role: 'agent' });
  assert.equal(inside.ok, true);
  assert.equal(outside.ok, false);
  assert.match(outside.reason, /within 7 days/);
});

test('time in Pending pushes the deadline back by exactly the pause', () => {
  const due = new Date(now.getTime() + 30 * MIN);
  const ticket = { status: 'pending', pending_since: new Date(now.getTime() - 2 * 60 * MIN), sla_due_at: due, sla_cycle: 1 };
  const changes = slaChangesFor({ ticket, to: 'open', now, targetMinutes: 60 });
  assert.equal(changes.sla_due_at.getTime(), due.getTime() + 2 * 60 * MIN);
  assert.equal(changes.pending_since, null);
});

test('reopening starts a new SLA cycle with a fresh deadline', () => {
  const ticket = { status: 'closed', sla_due_at: new Date(now - DAY), sla_cycle: 1, closed_at: new Date(now - DAY) };
  const changes = slaChangesFor({ ticket, to: 'open', now, targetMinutes: 60 });
  assert.equal(changes.sla_cycle, 2);
  assert.equal(changes.sla_due_at.getTime(), now.getTime() + 60 * MIN);
  assert.equal(changes.closed_at, null);
});

test('slaState: breached, at risk, ok, paused, stopped', () => {
  const base = { sla_cycle: 1 };
  assert.equal(slaState({ ...base, status: 'open', sla_due_at: new Date(now - MIN) }, now, 30).state, 'breached');
  assert.equal(slaState({ ...base, status: 'open', sla_due_at: new Date(now.getTime() + 10 * MIN) }, now, 30).state, 'at_risk');
  assert.equal(slaState({ ...base, status: 'new', sla_due_at: new Date(now.getTime() + 90 * MIN) }, now, 30).state, 'ok');
  assert.equal(slaState({ ...base, status: 'pending', pending_since: now, sla_due_at: new Date(now - MIN) }, now, 30).state, 'paused');
  assert.equal(slaState({ ...base, status: 'resolved', sla_due_at: new Date(now - MIN) }, now, 30).state, 'stopped');
});

test('allowedTransitions hides Close from agents', () => {
  const ticket = { status: 'resolved' };
  assert.deepEqual(allowedTransitions({ ticket, now, reopenWindowDays: 7, role: 'agent' }), ['open']);
  assert.deepEqual(allowedTransitions({ ticket, now, reopenWindowDays: 7, role: 'supervisor' }), ['open', 'closed']);
});
