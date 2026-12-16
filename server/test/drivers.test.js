import { test } from 'node:test';
import assert from 'node:assert/strict';
import { driverSheet, readDrivers, planDrivers } from '../src/driverImport.js';

const existing = [{ _id: '1', code: 'DRV-001', name: 'Amit Sharma', phone: '', email: '' }];

test('the downloaded sheet reads back with nothing to change', async () => {
  const plan = planDrivers(await readDrivers(await driverSheet(existing)), existing);
  assert.equal(plan[0].action, 'unchanged');
});

test('adds, updates and rejects rows correctly', () => {
  const plan = planDrivers([
    { row: 2, code: 'drv-001', email: 'amit@example.test' },
    { row: 3, code: 'DRV-002', name: 'Ravi Verma', email: 'ravi@example.test' },
    { row: 4, code: 'DRV-003', name: 'Bad Email', email: 'nope' },
    { row: 5, code: 'DRV-002', name: 'Ravi Verma' }
  ], existing);
  assert.deepEqual(plan.map(p => p.action), ['update', 'add', 'add', 'add']);
  assert.equal(plan[0].data.name, undefined); // empty cells do not erase
  assert.deepEqual(plan[2].errors, ['invalid email']);
  assert.deepEqual(plan[3].errors, ['same driver appears twice']);
});