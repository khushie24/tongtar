import ExcelJS from 'exceljs';
import { cellText } from './excel.js';
import { HttpError } from './rules.js';

const HEADERS = { 'driver id': 'code', name: 'name', phone: 'phone', email: 'email' };
const lower = s => String(s ?? '').toLowerCase();

/** The current drivers as a sheet: fill in the gaps and upload it again. */
export async function driverSheet(drivers) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Drivers');
  ws.addRow(['Driver ID', 'Name', 'Phone', 'Email']).font = { bold: true };
  for (const d of drivers) ws.addRow([d.code, d.name, d.phone, d.email]);
  [14, 28, 18, 34].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  return wb.xlsx.writeBuffer();
}

export async function readDrivers(buffer) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); } catch { throw new HttpError(400, 'Not a readable .xlsx file'); }
  const ws = wb.worksheets[0];
  const col = {};
  ws?.getRow(1).eachCell((c, i) => { const k = HEADERS[lower(cellText(c.value))]; if (k) col[k] = i; });
  if (!col.name) throw new HttpError(400, 'The first row needs the columns Driver ID, Name, Phone, Email');
  if (ws.rowCount > 2001) throw new HttpError(400, 'Import at most 2000 drivers at a time');
  const rows = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const get = k => col[k] ? cellText(row.getCell(col[k]).value) : '';
    const r = { row: n, code: get('code'), name: get('name'), phone: get('phone'), email: get('email') };
    if (r.code || r.name || r.phone || r.email) rows.push(r);
  });
  return rows;
}

/**
 * Decides what each row would do. Matches on Driver ID, or on name when an ID is missing.
 * Empty cells never erase what is already stored.
 */
export function planDrivers(rows, existing) {
  const seen = new Set();
  return rows.map(r => {
    const data = {};
    for (const k of ['code', 'name', 'phone', 'email']) {
      const v = String(r[k] ?? '').trim();
      if (v) data[k] = v;
    }
    const errors = [];
    if (data.email && !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(data.email)) errors.push('invalid email');

    let matches = data.code ? existing.filter(d => lower(d.code) === lower(data.code)) : [];
    if (!matches.length && data.name)
      matches = existing.filter(d => lower(d.name) === lower(data.name) && (!data.code || !d.code));
    if (matches.length > 1) errors.push('matches more than one driver, add a unique Driver ID');
    const match = matches[0];
    if (!match && !data.name) errors.push('name is missing');

    const key = match ? `id:${match._id}` : data.code ? `code:${lower(data.code)}` : `name:${lower(data.name)}`;
    if (seen.has(key)) errors.push('same driver appears twice');
    seen.add(key);

    const changed = match && Object.keys(data).some(k => data[k] !== (match[k] ?? ''));
    return { row: r.row, data, id: match ? String(match._id) : null,
      action: match ? (changed ? 'update' : 'unchanged') : 'add', errors };
  });
}