// The scheduling rules an administrator can set. Pure logic, no database.
export const RULES = {
  maxHoursPerDay: { label: 'Max trip hours per driver per day', type: 'number', example: 9 },
  maxTripsPerDay: { label: 'Max trips per driver per day', type: 'number', example: 4 },
  minGapMinutes: { label: 'Min gap between trips (minutes)', type: 'number', example: 30 },
  maxDutyHours: { label: 'Max duty span per day (hours)', type: 'number', example: 12 },
  minRestHours: { label: 'Min overnight rest (hours)', type: 'number', example: 10 },
  earliestStart: { label: 'Earliest trip start', type: 'time', example: '05:00' },
  latestEnd: { label: 'Latest trip end', type: 'time', example: '22:00' }
};

export const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
export const shiftDate = (date, days) =>
  new Date(Date.parse(date + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);

/**
 * Returns why this trip breaks a rule, or null.
 * others = the same driver's other active trips on the day before, the day, and the day after.
 */
export function brokenRule(rules, trip, others = []) {
  const { date, start, end } = trip;
  if (rules.earliestStart && start < rules.earliestStart) return `Rule: trips cannot start before ${rules.earliestStart}`;
  if (rules.latestEnd && end > rules.latestEnd) return `Rule: trips must end by ${rules.latestEnd}`;
  if (!trip.driver) return null;

  const day = [...others.filter(t => t.date === date), trip];
  const set = k => rules[k] !== undefined;
  if (set('maxTripsPerDay') && day.length > rules.maxTripsPerDay)
    return `Rule: at most ${rules.maxTripsPerDay} trips per day`;
  if (set('maxHoursPerDay') && day.reduce((sum, t) => sum + mins(t.end) - mins(t.start), 0) > rules.maxHoursPerDay * 60)
    return `Rule: at most ${rules.maxHoursPerDay} trip hours per day`;
  if (set('maxDutyHours')
    && Math.max(...day.map(t => mins(t.end))) - Math.min(...day.map(t => mins(t.start))) > rules.maxDutyHours * 60)
    return `Rule: duty span cannot exceed ${rules.maxDutyHours} hours`;
  if (set('minGapMinutes') && others.some(t => t.date === date
    && mins(t.start) < mins(end) + rules.minGapMinutes && mins(t.end) > mins(start) - rules.minGapMinutes))
    return `Rule: keep ${rules.minGapMinutes} minutes between trips`;
  if (set('minRestHours')) {
    const need = rules.minRestHours * 60;
    const before = others.filter(t => t.date === shiftDate(date, -1));
    const after = others.filter(t => t.date === shiftDate(date, 1));
    const firstStart = Math.min(...day.map(t => mins(t.start)));
    const lastEnd = Math.max(...day.map(t => mins(t.end)));
    if (before.length && firstStart + 1440 - Math.max(...before.map(t => mins(t.end))) < need
      || after.length && Math.min(...after.map(t => mins(t.start))) + 1440 - lastEnd < need)
      return `Rule: ${rules.minRestHours} hours overnight rest needed`;
  }
  return null;
}