import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { brokenRule } from '../src/ruleset.js';
import { parseRules, ruleTemplate } from '../src/excel.js';

const trip = (start, end, date = '2026-12-20') => ({ date, start, end, driver: 'd' });

test('each rule allows the limit and blocks beyond it', () => {
  const day = [trip('08:00', '10:00')];
  const cases = [
    [{ maxTripsPerDay: 2 }, { maxTripsPerDay: 1 }, trip('12:00', '13:00'), day],
    [{ maxHoursPerDay: 3 }, { maxHoursPerDay: 2.5 }, trip('12:00', '13:00'), day],
    [{ maxDutyHours: 5 }, { maxDutyHours: 4 }, trip('12:00', '13:00'), day],
    [{ minGapMinutes: 30 }, { minGapMinutes: 31 }, trip('10:30', '11:00'), day],
    [{ minGapMinutes: 30 }, { minGapMinutes: 31 }, trip('07:00', '07:30'), day],
    [{ minRestHours: 10 }, { minRestHours: 11 }, trip('08:00', '09:00'), [trip('20:00', '22:00', '2026-12-19')]],
    [{ minRestHours: 10 }, { minRestHours: 11 }, trip('20:00', '22:00'), [trip('08:00', '09:00', '2026-12-21')]],
    [{ earliestStart: '06:00' }, { earliestStart: '06:01' }, trip('06:00', '07:00'), []],
    [{ latestEnd: '22:00' }, { latestEnd: '21:59' }, trip('21:00', '22:00'), []]
  ];
  for (const [ok, bad, t, others] of cases) {
    assert.equal(brokenRule(ok, t, others), null, JSON.stringify(ok));
    assert.match(brokenRule(bad, t, others), /^Rule:/, JSON.stringify(bad));
  }
});

test('the downloaded template can be uploaded again', async () => {
  const rules = await parseRules(await ruleTemplate());
  assert.equal(rules.maxHoursPerDay, 9);
  assert.equal(rules.earliestStart, '05:00');
  assert.deepEqual(await parseRules(await ruleTemplate({ maxTripsPerDay: 3 })), { maxTripsPerDay: 3 });
});

test('unknown rules are rejected, not ignored', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('r');
  ws.addRow(['Rule', 'Value', 'Enabled']);
  ws.addRow(['No night driving for new joiners', 'yes', 'Yes']);
  await assert.rejects(parseRules(await wb.xlsx.writeBuffer()), /unknown rule/);
});