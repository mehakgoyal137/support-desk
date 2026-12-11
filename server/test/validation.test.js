const test = require('node:test');
const assert = require('node:assert/strict');
const { validateTicketInput, parseId } = require('../src/domain/validation');

test('validateTicketInput accepts valid ticket creation payload and normalizes email', () => {
  const result = validateTicketInput({
    subject: '  Checkout timeout  ',
    description: 'Customer sees 504 on payment step',
    requester_name: ' Priya Nair ',
    requester_email: 'Priya.Nair@Example.COM ',
    priority: 'high',
    category: 'billing',
  });

  assert.deepEqual(result, {
    subject: 'Checkout timeout',
    description: 'Customer sees 504 on payment step',
    requester_name: 'Priya Nair',
    requester_email: 'priya.nair@example.com',
    priority: 'high',
    category: 'billing',
  });
});

test('validateTicketInput supports partial updates without requiring omitted fields', () => {
  const result = validateTicketInput({ priority: 'urgent' }, { partial: true });
  assert.deepEqual(result, { priority: 'urgent' });
});

test('validateTicketInput rejects invalid email, priority, and missing subject', () => {
  assert.throws(
    () =>
      validateTicketInput({
        subject: '   ',
        requester_name: 'Test',
        requester_email: 'not-an-email',
        priority: 'critical',
        category: 'bug',
      }),
    (err) => err.status === 400 && err.details?.errors?.length >= 3
  );
});

test('parseId accepts positive integers and rejects invalid values', () => {
  assert.equal(parseId('42'), 42);
  assert.throws(() => parseId('0', 'ticket id'), (err) => err.status === 400);
  assert.throws(() => parseId('-5', 'ticket id'), (err) => err.status === 400);
  assert.throws(() => parseId('abc', 'ticket id'), (err) => err.status === 400);
});
