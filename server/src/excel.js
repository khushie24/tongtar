import ExcelJS from 'exceljs';
import { Driver, Vehicle, Customer } from './models.js';
import { HttpError, isDate, isTime } from './rules.js';
import { RULES } from './ruleset.js';

export const COLUMNS = ['Date', 'Start', 'End', 'Driver', 'Vehicle', 'Customer', 'Pickup', 'Dropoff', 'Notes'];
const pad = n => String(n).padStart(2, '0');

export function cellText(v, kind) {
  if (v == null) return '';
  if (v instanceof Date) return kind === 'time'
    ? `${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}` : v.toISOString().slice(0, 10);
  if (kind === 'time' && typeof v === 'number') {
    const m = Math.round((v % 1) * 1440);
    return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  }
  if (typeof v === 'object') v = v.richText?.map(r => r.text).join('') ?? v.result ?? v.text ?? '';
  const s = String(v).trim();
  return kind === 'time' && /^\d:\d\d$/.test(s) ? '0' + s : s;
}

/** Reads the first sheet and matches names to master data. Saves nothing. */
export async function parseWorkbook(buffer) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); } catch { throw new HttpError(400, 'Not a readable .xlsx file'); }
  const ws = wb.worksheets[0];
  if (!ws) throw new HttpError(400, 'The file has no sheets');
  const col = {};
  ws.getRow(1).eachCell((c, i) => { col[cellText(c.value).toLowerCase()] = i; });
  const missing = ['date', 'start', 'end'].filter(h => !col[h]);
  if (missing.length) throw new HttpError(400, `Missing column(s): ${missing.join(', ')}`);
  if (ws.rowCount > 2001) throw new HttpError(400, 'Import at most 2000 rows at a time');

  const lookup = async M => new Map((await M.find({ active: true }))
    .flatMap(d => [d.name, d.code].filter(Boolean).map(k => [k.toLowerCase(), d.id])));
  const maps = { driver: await lookup(Driver), vehicle: await lookup(Vehicle), customer: await lookup(Customer) };

  const rows = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const get = (k, kind) => col[k] ? cellText(row.getCell(col[k]).value, kind) : '';
    const trip = { date: get('date'), start: get('start', 'time'), end: get('end', 'time'),
      pickup: get('pickup'), dropoff: get('dropoff'), notes: get('notes') };
    const errors = [];
    if (!isDate(trip.date)) errors.push('bad date');
    if (!isTime(trip.start) || !isTime(trip.end)) errors.push('bad time');
    for (const k of ['driver', 'vehicle', 'customer']) {
      const value = get(k);
      trip[k] = value ? maps[k].get(value.toLowerCase()) ?? null : null;
      if (value && !trip[k]) errors.push(`unknown ${k} "${value}"`);
    }
    rows.push({ row: n, trip, errors });
  });
  return rows;
}

export async function exportWorkbook(trips) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Schedule');
  ws.addRow([...COLUMNS, 'Status']).font = { bold: true };
  for (const t of trips) ws.addRow([t.date, t.start, t.end, t.driver?.name ?? '', t.vehicle?.name ?? '',
    t.customer?.name ?? '', t.pickup, t.dropoff, t.notes, t.status]);
  ws.columns.forEach(c => { c.width = 16; });
  return wb.xlsx.writeBuffer();
}

export async function ruleTemplate(current = {}) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Rules');
  ws.addRow(['Rule', 'Value', 'Enabled']).font = { bold: true };
  const none = !Object.keys(current).length;
  for (const [key, r] of Object.entries(RULES))
    ws.addRow([r.label, current[key] ?? r.example, none || current[key] !== undefined ? 'Yes' : 'No']);
  ws.getColumn(1).width = 40;
  ws.getColumn(2).width = 12;
  return wb.xlsx.writeBuffer();
}

/** Checks rule values; throws with every problem listed, so nothing is silently ignored. */
export function validateRules(entries) {
  const values = {}, errors = [];
  for (const [key, raw, where = key] of entries) {
    const rule = RULES[key];
    if (!rule) { errors.push(`${where}: unknown rule`); continue; }
    if (rule.type === 'time') {
      if (isTime(raw)) values[key] = raw; else errors.push(`${where}: use a time such as 06:00`);
    } else {
      const n = Number(raw);
      if (raw !== '' && raw !== null && Number.isFinite(n) && n >= 0 && n <= 1440) values[key] = n;
      else errors.push(`${where}: use a number`);
    }
  }
  if (errors.length) throw new HttpError(400, errors.join('; '));
  return values;
}

export async function parseRules(buffer) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); } catch { throw new HttpError(400, 'Not a readable .xlsx file'); }
  const ws = wb.worksheets[0];
  if (!ws || cellText(ws.getRow(1).getCell(1).value).toLowerCase() !== 'rule')
    throw new HttpError(400, 'Use the rule template: columns Rule, Value, Enabled');
  const keys = new Map(Object.entries(RULES).map(([k, r]) => [r.label.toLowerCase(), k]));
  const entries = [], seen = new Set();
  ws.eachRow((row, n) => {
    const label = cellText(row.getCell(1).value);
    if (n === 1 || !label || /^(no|n)$/i.test(cellText(row.getCell(3).value))) return;
    const key = keys.get(label.toLowerCase()) ?? label;
    if (seen.has(key)) throw new HttpError(400, `"${label}" appears twice`);
    seen.add(key);
    entries.push([key, cellText(row.getCell(2).value, RULES[key]?.type), `Row ${n} "${label}"`]);
  });
  if (!entries.length) throw new HttpError(400, 'No enabled rules found in the file');
  return validateRules(entries);
}