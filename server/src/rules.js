import { Trip, Driver, Vehicle, Customer, RuleSet } from './models.js';
import { brokenRule, shiftDate } from './ruleset.js';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export const isDate = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
  && !Number.isNaN(Date.parse(s)) && new Date(s + 'T00:00:00Z').toISOString().startsWith(s);
export const isTime = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

/** Throws if the trip is invalid or double-books a driver or vehicle. */
export async function checkTrip(t, ignoreId, { applyRules = true } = {}) {
  if (!isDate(t.date)) throw new HttpError(400, 'Date must be a real date (YYYY-MM-DD)');
  if (!isTime(t.start) || !isTime(t.end)) throw new HttpError(400, 'Times must be HH:mm');
  if (t.end <= t.start) throw new HttpError(400, 'End time must be after start time');
  if (t.status === 'cancelled') return;
  if (t.status === 'confirmed' && (!t.driver || !t.vehicle))
    throw new HttpError(400, 'A confirmed trip needs a driver and a vehicle');

  const [driver, vehicle, customer] = await Promise.all([
    t.driver && Driver.findById(t.driver), t.vehicle && Vehicle.findById(t.vehicle),
    t.customer && Customer.findById(t.customer)]);
  if (t.driver && !driver?.active) throw new HttpError(400, 'Driver not found or inactive');
  if (t.vehicle && !vehicle?.active) throw new HttpError(400, 'Vehicle not found or inactive');
  if (t.customer && !customer) throw new HttpError(400, 'Customer not found');
  if (driver?.unavailable.includes(t.date)) throw new HttpError(409, `${driver.name} is unavailable on ${t.date}`);
  if (vehicle?.status === 'unavailable') throw new HttpError(409, `${vehicle.name} is unavailable`);

  for (const [field, doc] of [['driver', driver], ['vehicle', vehicle]]) {
    if (!doc) continue;
    const clash = await Trip.findOne({
      _id: { $ne: ignoreId ?? null }, date: t.date, [field]: doc._id,
      status: { $ne: 'cancelled' }, start: { $lt: t.end }, end: { $gt: t.start }
    });
    if (clash) throw new HttpError(409, `${doc.name} is already booked ${clash.start}-${clash.end}`);
  }

  if (!applyRules) return;
  const others = driver ? await Trip.find({ _id: { $ne: ignoreId ?? null }, driver: driver._id,
    status: { $ne: 'cancelled' }, date: { $gte: shiftDate(t.date, -1), $lte: shiftDate(t.date, 1) } }) : [];
  const broken = brokenRule(await currentRules(), { date: t.date, start: t.start, end: t.end, driver: driver?.id }, others);
  if (broken) throw new HttpError(409, broken);
}

export const currentRules = async () => (await RuleSet.findOne().sort({ createdAt: -1 }))?.values ?? {};

/** For one time slot: every active driver and vehicle, with the reason it cannot be booked (null = free). */
export async function availabilityFor({ date, start, end }, ignoreId) {
  if (!isDate(date) || !isTime(start) || !isTime(end) || end <= start)
    throw new HttpError(400, 'Choose a date and an end time after the start time');
  const [drivers, vehicles, trips, rules] = await Promise.all([
    Driver.find({ active: true }).sort({ code: 1, name: 1 }), Vehicle.find({ active: true }).sort({ name: 1 }),
    Trip.find({ _id: { $ne: ignoreId || null }, status: { $ne: 'cancelled' },
      date: { $gte: shiftDate(date, -1), $lte: shiftDate(date, 1) } }),
    currentRules()]);
  const booked = (field, id) => {
    const t = trips.find(x => x.date === date && String(x[field]) === id && x.start < end && x.end > start);
    return t ? `Booked ${t.start}-${t.end}` : null;
  };
  return {
    drivers: drivers.map(d => ({ _id: d.id, name: d.name, code: d.code,
      reason: (d.unavailable.includes(date) ? 'Off today' : null) ?? booked('driver', d.id)
        ?? brokenRule(rules, { date, start, end, driver: d.id }, trips.filter(t => String(t.driver) === d.id)) })),
    vehicles: vehicles.map(v => ({ _id: v.id, name: v.name,
      reason: (v.status === 'unavailable' ? 'Unavailable' : null) ?? booked('vehicle', v.id) })),
    slotReason: brokenRule(rules, { date, start, end })
  };
}

// Serialises trip writes so two simultaneous saves cannot both pass the clash check.
// Valid for ONE server process only.
let queue = Promise.resolve();
export function locked(fn) {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
}