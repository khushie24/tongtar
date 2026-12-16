import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import Availability from './Availability.jsx';

const DAY = 1440, SNAP = 15;
const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const time = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const label = t => { const h = Number(t.slice(0, 2)); return `${h % 12 || 12}:${t.slice(3)} ${h < 12 ? 'AM' : 'PM'}`; };
const clamp = (v, max) => Math.min(Math.max(v, 0), max);

export default function Board({ data, date, canEdit, reload }) {
  const { drivers, vehicles, customers, trips } = data;
  const [moving, setMoving] = useState({}); // dropped trips still being saved
  const [filter, setFilter] = useState('');
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState('');
  const vehicleName = Object.fromEntries(vehicles.map(v => [v._id, v.name]));
  const customerName = Object.fromEntries(customers.map(c => [c._id, c.name]));
  const live = trips.map(t => moving[t._id] ? { ...t, ...moving[t._id], saving: true } : t).filter(t => t.status !== 'cancelled');
  const [fullDay, setFullDay] = useState(false);
  // Working hours by default, widened so that no trip is ever hidden.
  const first = fullDay ? 0 : Math.min(6, ...live.map(t => Math.floor(mins(t.start) / 60)));
  const last = fullDay ? 24 : Math.max(20, ...live.map(t => Math.ceil(mins(t.end) / 60)));
  const from = first * 60, span = (last - first) * 60;
  const left = m => `${((m - from) / span) * 100}%`;
  const width = m => `${(m / span) * 100}%`;
  const at = e => { const r = e.currentTarget.getBoundingClientRect(); return from + ((e.clientX - r.left) / r.width) * span; };
  const grid = { backgroundSize: `${100 / (last - first)}% 100%` };
  const rows = [{ _id: null, name: 'Unassigned', unavailable: [] },
    ...drivers.filter(d => d.active && `${d.code} ${d.name}`.toLowerCase().includes(filter.toLowerCase()))];

  async function drop(e, driverId) {
    e.preventDefault();
    if (!canEdit) return;
    const [id, offset] = e.dataTransfer.getData('text/plain').split('|');
    const t = trips.find(x => x._id === id);
    if (!t || moving[id]) return;
    const length = mins(t.end) - mins(t.start);
    const start = clamp(Math.round((at(e) - Number(offset)) / SNAP) * SNAP, DAY - SNAP - length);
    if ((t.driver ?? null) === driverId && t.start === time(start)) return;
    const change = { driver: driverId, start: time(start), end: time(start + length) };
    setMoving(m => ({ ...m, [id]: change })); // show the move at once
    setError('');
    try {
      await api(`/trips/${id}`, { method: 'PATCH', body: { version: t.version, ...change } });
    } catch (err) { setError(err.message); }
    await reload(); // if the save was rejected, this puts the trip back
    setMoving(({ [id]: done, ...rest }) => rest);
  }

  function create(e, driverId) {
    if (!canEdit || e.target !== e.currentTarget) return;
    const start = clamp(Math.floor(at(e) / SNAP) * SNAP, DAY - 75);
    setEditing({ date, driver: driverId, start: time(start), end: time(start + 60), status: 'draft' });
  }

  return (
    <>
      <div className="toolbar">
        <input placeholder="Find driver or ID" value={filter} onChange={e => setFilter(e.target.value)} />
        <span className="chip">{live.length} trips</span>
        <span className="chip draft">{live.filter(t => t.status === 'draft').length} draft</span>
        <span className="chip unassigned">{live.filter(t => !t.driver).length} unassigned</span>
        <button onClick={() => setFullDay(!fullDay)}>{fullDay ? 'Show working hours' : 'Show 24 hours'}</button>
        {canEdit && <button className="primary" onClick={() => setEditing({ date, start: '09:00', end: '10:00', status: 'draft' })}>New trip</button>}
      </div>
      {error && <p className="error banner" role="alert">{error}</p>}
      <div className="workspace">
      <div className="board">
        <div className="row hours"><div className="name">Driver</div>
          <div className="lane">{Array.from({ length: last - first }, (_, i) => <span key={i} style={{ left: left((first + i) * 60) }}>{label(time((first + i) * 60))}</span>)}</div>
        </div>
        {rows.map(d => (
          <div className={`row${d.unavailable.includes(date) ? ' off' : ''}`} key={d._id ?? 'none'}>
            <div className="name" title={d.name}>{d.code && <b>{d.code}</b>} {d.name}</div>
            <div className="lane" style={grid} onClick={e => create(e, d._id)} onDragOver={e => e.preventDefault()} onDrop={e => drop(e, d._id)}>
              {live.filter(t => (t.driver ?? null) === d._id).map(t => (
                <button key={t._id} className={`trip ${t.status}${t.saving ? ' saving' : ''}`} draggable={canEdit && !t.saving}
                  style={{ left: left(mins(t.start)), width: width(mins(t.end) - mins(t.start)) }}
                  title={`${label(t.start)} - ${label(t.end)} ${customerName[t.customer] ?? ''}\n${t.pickup} → ${t.dropoff}\n${vehicleName[t.vehicle] ?? 'No vehicle'} · ${t.status}`}
                  onDragStart={e => {
                    const r = e.currentTarget.parentElement.getBoundingClientRect();
                    const grab = ((e.clientX - e.currentTarget.getBoundingClientRect().left) / r.width) * span;
                    e.dataTransfer.setData('text/plain', `${t._id}|${grab}`);
                  }}
                  onClick={() => !t.saving && setEditing(t)}>
                  {label(t.start)} {t.dropoff || customerName[t.customer] || ''}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <Availability data={data} date={date} canEdit={canEdit}
        onPick={p => setEditing({ date, status: 'draft', ...p })} />
      </div>
      {editing && <TripForm trip={editing} data={data} canEdit={canEdit} onClose={() => setEditing(null)} onSaved={saved => {
        setEditing(null);
        setError(saved?.emailStatus === 'skipped' ? `Trip saved, but no email was sent: ${saved.emailError}` : '');
        reload();
      }} />}
    </>
  );
}

function TripForm({ trip, data, canEdit, onClose, onSaved }) {
  const [t, setT] = useState(trip);
  const [error, setError] = useState('');
  const [slot, setSlot] = useState(null); // who is free for the chosen date and time
  useEffect(() => {
    let current = true;
    setSlot(null);
    api('/availability', { method: 'POST', body: { date: t.date, start: t.start, end: t.end, ignoreId: t._id } })
      .then(r => current && setSlot(r), e => current && setSlot({ error: e.message }));
    return () => { current = false; };
  }, [t.date, t.start, t.end, t._id, data.trips]);
  const set = k => e => setT({ ...t, [k]: e.target.value || (['driver', 'vehicle', 'customer'].includes(k) ? null : '') });
  const saved = data.trips.find(x => x._id === t._id); // live copy, updates while the form is open
  const mail = saved && (saved.confirmedByDriverAt ? `Confirmed by driver on ${new Date(saved.confirmedByDriverAt).toLocaleString()}`
    : { sending: 'Sending email…', sent: 'Email sent. Waiting for the driver.', logged: 'Email not set up: link printed in the server window.',
      failed: `Email failed: ${saved.emailError}`, skipped: `No email sent: ${saved.emailError}` }[saved.emailStatus]);
  async function sendEmail() {
    try { await api(`/trips/${t._id}/email`, { method: 'POST' }); onSaved(); }
    catch (e) { setError(e.message); }
  }
  async function save(changes) {
    try {
      onSaved(await api(t._id ? `/trips/${t._id}` : '/trips', { method: t._id ? 'PATCH' : 'POST', body: { ...t, ...changes } }));
    } catch (e) { setError(e.message); }
  }
  // Only free drivers and vehicles are offered. A current choice that is no longer free stays visible with the reason.
  const resource = (key, label, list) => {
    const free = list?.filter(x => !x.reason) ?? [];
    const chosen = t[key] && !free.some(x => x._id === t[key])
      && (list?.find(x => x._id === t[key]) ?? data[`${key}s`].find(x => x._id === t[key]));
    const text = x => x.code ? `${x.code} · ${x.name}` : x.name;
    return (
      <label>{label}{list && ` (${free.length} available)`}<select value={t[key] ?? ''} onChange={set(key)}>
        <option value="">None</option>
        {chosen && <option value={chosen._id}>{text(chosen)}{list && ` – ${chosen.reason ?? 'not available'}`}</option>}
        {free.map(x => <option key={x._id} value={x._id}>{text(x)}</option>)}
      </select></label>
    );
  };
  const select = (key, label, list) => (
    <label>{label}<select value={t[key] ?? ''} onChange={set(key)}>
      <option value="">None</option>
      {list.filter(x => x.active || x._id === t[key]).map(x => <option key={x._id} value={x._id}>{x.name}</option>)}
    </select></label>
  );
  const input = (key, label, type = 'text') => (
    <label>{label}<input type={type} value={t[key] ?? ''} onChange={set(key)} /></label>
  );
  return (
    <div className="overlay" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <form className="dialog" onSubmit={e => { e.preventDefault(); save(); }}>
        <h2>{t._id ? 'Trip' : 'New trip'}</h2>
        <fieldset disabled={!canEdit}>
          {input('date', 'Date', 'date')}
          {input('start', 'Start', 'time')}
          {input('end', 'End', 'time')}
          {resource('driver', 'Driver', slot?.drivers)}
          {resource('vehicle', 'Vehicle', slot?.vehicles)}
          {select('customer', 'Customer', data.customers)}
          {input('pickup', 'Pickup')}
          {input('dropoff', 'Drop-off')}
          {input('notes', 'Notes')}
          <label>Status<select value={t.status} onChange={set('status')}>
            <option value="draft">Draft</option><option value="confirmed">Confirmed</option><option value="cancelled">Cancelled</option>
          </select></label>
        </fieldset>
        {(slot?.error || slot?.slotReason) && <p className="error">{slot.error || slot.slotReason}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {mail && <p>{mail}</p>}
        <div className="actions">
          {canEdit && saved?.status === 'draft' && <button type="button" onClick={sendEmail}>Send email to driver</button>}
          <button type="button" onClick={onClose}>Close</button>
          {canEdit && <button className="primary">Save</button>}
        </div>
      </form>
    </div>
  );
}