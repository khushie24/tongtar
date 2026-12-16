import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { createApp } from '../src/app.js';
import { User, Trip } from '../src/models.js';

// Set TEST_MONGO_URI to use an existing server; its database is DROPPED.
let mongo, server, base, admin, viewer, driver, vehicle;
before(async () => {
  process.env.JWT_SECRET = 'test-secret';
  let uri = process.env.TEST_MONGO_URI;
  if (!uri) {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    mongo = await MongoMemoryServer.create();
    uri = mongo.getUri();
  }
  await mongoose.connect(uri, { dbName: 'scheduler_test' });
  await mongoose.connection.dropDatabase();
  const passwordHash = await bcrypt.hash('password123', 4);
  await User.create([{ name: 'A', email: 'a@x.test', role: 'admin', passwordHash },
    { name: 'V', email: 'v@x.test', role: 'viewer', passwordHash }]);
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  const login = async email => (await call('POST', '/login', null, { email, password: 'password123' })).body.token;
  admin = await login('a@x.test');
  viewer = await login('v@x.test');
  driver = (await call('POST', '/drivers', admin, { name: 'Ravi' })).body._id;
  vehicle = (await call('POST', '/vehicles', admin, { name: 'Truck 1' })).body._id;
});
after(async () => { server?.close(); await mongoose.disconnect(); await mongo?.stop(); });

async function call(method, url, token, body) {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  if (body && !(body instanceof FormData)) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
  const r = await fetch(base + url, { method, headers, body });
  const json = r.headers.get('content-type')?.includes('json');
  return { status: r.status, body: json ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}
const trip = (over = {}) => ({ date: '2026-12-20', start: '09:00', end: '11:00', driver, vehicle, ...over });

test('sign-in and roles are enforced', async () => {
  assert.equal((await call('GET', '/drivers')).status, 401);
  assert.equal((await call('POST', '/trips', viewer, trip())).status, 403);
  assert.equal((await call('GET', '/audit', viewer)).status, 403);
});

test('double booking is blocked, back-to-back is allowed', async () => {
  assert.equal((await call('POST', '/trips', admin, trip())).status, 201);
  assert.equal((await call('POST', '/trips', admin, trip({ start: '10:00', end: '12:00' }))).status, 409);
  assert.equal((await call('POST', '/trips', admin, trip({ start: '11:00', end: '12:00' }))).status, 201);
});

test('simultaneous bookings: only one wins', async () => {
  const body = trip({ date: '2026-12-21' });
  const r = await Promise.all([1, 2, 3, 4, 5].map(() => call('POST', '/trips', admin, body)));
  assert.deepEqual(r.map(x => x.status).sort(), [201, 409, 409, 409, 409]);
});

test('stale edits are rejected and changes are audited', async () => {
  const t = (await call('POST', '/trips', admin, trip({ date: '2026-12-22' }))).body;
  assert.equal((await call('PATCH', `/trips/${t._id}`, admin, { version: 0, notes: 'first' })).status, 200);
  assert.equal((await call('PATCH', `/trips/${t._id}`, admin, { version: 0, notes: 'second' })).status, 409);
  assert.equal((await Trip.findById(t._id)).notes, 'first');
  const audit = (await call('GET', '/audit', admin)).body;
  assert.ok(audit.some(a => a.action === 'update' && a.entityId === t._id && a.before.notes === ''));
});

test('bad input is rejected', async () => {
  for (const over of [{ date: '2026-02-30' }, { end: '08:00' }, { start: '9am' }, { status: 'confirmed', driver: null }])
    assert.equal((await call('POST', '/trips', admin, trip({ date: '2026-12-23', ...over }))).status, 400);
});

test('rules apply to saving and to availability', async () => {
  assert.equal((await call('POST', '/rules', viewer, { values: { maxTripsPerDay: 1 } })).status, 403);
  assert.equal((await call('POST', '/rules', admin, { values: { maxTripsPerDay: 1 } })).status, 201);
  const slot = { date: '2026-12-28' };
  assert.equal((await call('POST', '/trips', admin, trip(slot))).status, 201);
  assert.equal((await call('POST', '/trips', admin, trip({ ...slot, start: '14:00', end: '15:00' }))).status, 409);
  const free = (await call('POST', '/availability', admin, { ...slot, start: '14:00', end: '15:00' })).body;
  assert.match(free.drivers.find(d => d._id === driver).reason, /^Rule:/);
  await call('POST', '/rules', admin, { values: { maxTripsPerDay: 50 } });
});

test('a driver confirms from the emailed link', async () => {
  const sent = [];
  const other = createApp(() => {}, async m => { sent.push(m); return 'sent'; }).listen(0);
  const origin = `http://127.0.0.1:${other.address().port}`;
  const send = (path, body) => fetch(origin + path, { method: 'POST', body: body && JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${admin}` } });
  await call('PATCH', `/drivers/${driver}`, admin, { email: 'ravi@x.test' });
  const t = await (await send('/api/trips', trip({ date: '2026-12-29' }))).json();
  assert.equal(t.status, 'draft');
  assert.equal(t.ackHash, undefined);
  const path = `/respond/${sent[0].token}`;
  await fetch(origin + path); // opening the link must not confirm
  assert.equal((await Trip.findById(t._id)).status, 'draft');
  assert.equal((await send(path)).status, 200);
  assert.equal((await Trip.findById(t._id)).status, 'confirmed');
  other.close();
});

test('Excel preview, commit and export', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('s');
  ws.addRow(['Date', 'Start', 'End', 'Driver', 'Vehicle']);
  ws.addRow(['2026-12-24', '9:00', '10:00', 'ravi', 'Truck 1']);
  ws.addRow(['2026-12-24', '11:00', '12:00', 'Nobody', '']);
  const form = new FormData();
  form.append('file', new Blob([await wb.xlsx.writeBuffer()]), 's.xlsx');
  const rows = (await call('POST', '/import/preview', admin, form)).body;
  assert.deepEqual(rows[0].errors, []);
  assert.match(rows[1].errors[0], /unknown driver/);
  const done = (await call('POST', '/import/commit', admin, { trips: [rows[0].trip, rows[0].trip] })).body;
  assert.equal(done.saved, 1);
  assert.equal(done.failed.length, 1);
  const out = await call('GET', '/export?date=2026-12-24', admin);
  const read = new ExcelJS.Workbook();
  await read.xlsx.load(out.body);
  assert.equal(read.worksheets[0].getRow(2).getCell(4).value, 'Ravi');
});