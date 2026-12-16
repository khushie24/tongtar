import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import DriverImport from './DriverImport.jsx';

const attempt = async (setMsg, fn) => { try { setMsg(''); await fn(); } catch (e) { setMsg(e.message); } };

export function Masters({ data, date, canEdit, reload }) {
  const [msg, setMsg] = useState('');
  const save = (kind, id, body) => attempt(setMsg, async () => {
    await api(`/${kind}${id ? '/' + id : ''}`, { method: id ? 'PATCH' : 'POST', body });
    await reload();
  });
  return (
    <>
      {msg && <p className="error">{msg}</p>}
      {canEdit && <DriverImport reload={reload} />}
      <div className="columns">
        {['drivers', 'vehicles', 'customers'].map(kind => (
          <section key={kind}>
            <h2>{kind[0].toUpperCase() + kind.slice(1)} ({data[kind].length})</h2>
            {canEdit && <form onSubmit={e => { e.preventDefault(); save(kind, null, Object.fromEntries(new FormData(e.target))); e.target.reset(); }}>
              {kind === 'drivers' && <input name="code" placeholder="Driver ID" required />}<input name="name" placeholder="Name" required />{kind === 'drivers' && <input name="email" type="email" placeholder="Email" />}<button className="primary">Add</button>
            </form>}
            <ul>{data[kind].map(x => (
              <li key={x._id} className={x.active ? '' : 'inactive'}>
                <span>{x.code ? `${x.code} · ` : ''}{x.name}</span>
                {canEdit && <span>
                  {kind === 'drivers' && <button title={x.email || 'No email yet'} onClick={() => {
                    const email = window.prompt(`Email for ${x.name}`, x.email || '');
                    if (email !== null) save(kind, x._id, { email: email.trim() });
                  }}>{x.email ? 'Edit email' : 'Add email'}</button>}
                  {kind === 'drivers' && <button onClick={() => save(kind, x._id, { unavailable: x.unavailable.includes(date)
                    ? x.unavailable.filter(d => d !== date) : [...x.unavailable, date] })}>
                    {x.unavailable.includes(date) ? `Back on ${date}` : `Off on ${date}`}</button>}
                  {kind === 'vehicles' && <button onClick={() => save(kind, x._id, { status: x.status === 'available' ? 'unavailable' : 'available' })}>
                    {x.status === 'available' ? 'Mark unavailable' : 'Mark available'}</button>}
                  <button onClick={() => save(kind, x._id, { active: !x.active })}>{x.active ? 'Deactivate' : 'Activate'}</button>
                </span>}
              </li>
            ))}</ul>
          </section>
        ))}
      </div>
    </>
  );
}

export function ImportExport({ date, canEdit, reload }) {
  const [rows, setRows] = useState([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [to, setTo] = useState(date);
  const good = rows.filter(r => !r.errors.length);

  const preview = e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    attempt(setMsg, async () => setRows(await api('/import/preview', { method: 'POST', body: form })));
  };
  const commit = async () => {
    setBusy(true);
    await attempt(setMsg, async () => {
      const r = await api('/import/commit', { method: 'POST', body: { trips: good.map(x => x.trip) } });
      setRows([]);
      setMsg(`Saved ${r.saved} draft trips. ${r.failed.map(f => `Row ${good[f.index].row}: ${f.error}`).join('; ')}`);
      await reload();
    });
    setBusy(false);
  };
  const download = () => attempt(setMsg, async () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await api(`/export?from=${date}&to=${to}`, { blob: true }));
    a.download = `schedule-${date}.xlsx`;
    a.click();
    URL.revokeObjectURL(a.href);
  });

  return (
    <section className="panel">
      {canEdit && <>
        <h2>Import</h2>
        <p>Columns: Date, Start, End, Driver, Vehicle, Customer, Pickup, Dropoff, Notes. Nothing is saved until you confirm.</p>
        <input type="file" accept=".xlsx" onChange={preview} />
      </>}
      <h2>Export</h2>
      <p>From {date} to <input type="date" value={to} min={date} onChange={e => setTo(e.target.value)} /> <button onClick={download}>Download</button></p>
      {msg && <p role="status">{msg}</p>}
      {rows.length > 0 && <>
        <button className="primary" disabled={busy || !good.length} onClick={commit}>Confirm {good.length} of {rows.length} rows</button>
        <table>
          <thead><tr><th>Row</th><th>Date</th><th>Time</th><th>Route</th><th>Result</th></tr></thead>
          <tbody>{rows.map(r => <tr key={r.row}>
            <td>{r.row}</td><td>{r.trip.date}</td><td>{r.trip.start}-{r.trip.end}</td><td>{r.trip.pickup} → {r.trip.dropoff}</td>
            <td className={r.errors.length ? 'error' : ''}>{r.errors.join(', ') || 'Ready'}</td>
          </tr>)}</tbody>
        </table>
      </>}
    </section>
  );
}

export function History() {
  const [items, setItems] = useState([]);
  const [msg, setMsg] = useState('');
  useEffect(() => { attempt(setMsg, async () => setItems(await api('/audit'))); }, []);
  const changes = a => Object.keys(a.after ?? {})
    .filter(k => !['_id', '__v', 'createdAt', 'updatedAt', 'version'].includes(k) && JSON.stringify(a.before?.[k]) !== JSON.stringify(a.after[k]))
    .map(k => `${k}: ${a.before ? JSON.stringify(a.before[k]) + ' → ' : ''}${JSON.stringify(a.after[k])}`).join(', ');
  return (
    <section className="panel"><h2>Last 200 changes</h2>{msg && <p className="error">{msg}</p>}
      <table><thead><tr><th>When</th><th>Who</th><th>What</th><th>Changes</th></tr></thead>
        <tbody>{items.map(a => <tr key={a._id}><td>{new Date(a.createdAt).toLocaleString()}</td><td>{a.user}</td><td>{a.action} {a.entity}</td><td>{changes(a)}</td></tr>)}</tbody>
      </table>
    </section>
  );
}

export function Users() {
  const [users, setUsers] = useState([]);
  const [msg, setMsg] = useState('');
  const load = () => attempt(setMsg, async () => setUsers(await api('/users')));
  useEffect(() => { load(); }, []);
  const add = e => {
    e.preventDefault();
    const form = e.target;
    attempt(setMsg, async () => {
      await api('/users', { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      form.reset();
      setUsers(await api('/users'));
    });
  };
  return (
    <section className="panel"><h2>Users</h2>{msg && <p className="error">{msg}</p>}
      <form onSubmit={add}>
        <input name="name" placeholder="Name" required /><input name="email" type="email" placeholder="Email" required />
        <input name="password" type="password" placeholder="Password (8+)" minLength="8" required />
        <select name="role"><option>scheduler</option><option>viewer</option><option>admin</option></select>
        <button className="primary">Add user</button>
      </form>
      <ul>{users.map(u => <li key={u._id}><span>{u.name} · {u.email}</span><span>{u.role}</span></li>)}</ul>
    </section>
  );
}