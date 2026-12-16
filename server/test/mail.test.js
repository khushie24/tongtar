import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emailBlocker, sendTripEmail, page } from '../src/mail.js';

const trip = { date: '2026-12-20', start: '19:15', end: '20:15', status: 'draft', vehicle: 'v' };
const driver = { name: 'Amit', email: 'amit@example.test' };

test('says why an email cannot be sent', () => {
  assert.equal(emailBlocker(trip, driver), null);
  assert.match(emailBlocker({ ...trip, vehicle: null }, driver), /vehicle/);
  assert.match(emailBlocker(trip, { name: 'Amit' }), /no email/);
});

test('without SMTP the link is printed, not sent', async t => {
  delete process.env.SMTP_HOST;
  const log = t.mock.method(console, 'log', () => {});
  assert.equal(await sendTripEmail({ trip, driver, vehicle: 'TRK-001', token: 'abc' }), 'logged');
  assert.match(log.mock.calls[0].arguments[0], /7:15 PM[\s\S]*\/respond\/abc/);
});

test('driver page escapes text and only shows the button when asked', () => {
  const html = page('Hi', [['Notes', '<script>']], false);
  assert.ok(!html.includes('<script>') && !html.includes('<form'));
});