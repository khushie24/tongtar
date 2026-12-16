/** Splits drivers or vehicles into free, busy and off for a time window on one day. */
export function availability(items, field, trips, start, end, isOff) {
  const result = { free: [], busy: [], off: [] };
  for (const item of items.filter(x => x.active)) {
    const trip = trips.find(t => t.status !== 'cancelled' && t[field] === item._id && t.start < end && t.end > start);
    if (isOff(item)) result.off.push({ item });
    else if (trip) result.busy.push({ item, trip });
    else result.free.push({ item });
  }
  return result;
}