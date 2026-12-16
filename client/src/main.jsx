import React, { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { io } from 'socket.io-client';
import { api, session } from './api.js';
import Board from './Board.jsx';
import Rules from './Rules.jsx';
import { Masters, ImportExport, History, Users } from './Admin.jsx';
import './style.css';

function Login({ onLogin }) {
  const [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    try { onLogin(await api('/login', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) })); }
    catch (err) { setError(err.message); }
  }
  return (
    <form className="login" onSubmit={submit}>
      <h1 className="brand"><small>Tong Tar</small>iScheduler</h1>
      <label>Email<input name="email" type="email" required /></label>
      <label>Password<input name="password" type="password" required /></label>
      {error && <p className="error">{error}</p>}
      <button className="primary">Sign in</button>
    </form>
  );
}

const today = () => { const n = new Date(); return new Date(n - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

function App() {
  const [me, setMe] = useState(session.get());
  const [tab, setTab] = useState('Board');
  const [date, setDate] = useState(today());
  const [data, setData] = useState({ drivers: [], vehicles: [], customers: [], trips: [] });
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [drivers, vehicles, customers, trips] = await Promise.all(
        ['/drivers', '/vehicles', '/customers', `/trips?date=${date}`].map(u => api(u)));
      setData({ drivers, vehicles, customers, trips });
      setError('');
    } catch (e) { setError(e.message); }
  }, [date]);

  useEffect(() => {
    if (!me) return;
    load();
    const socket = io({ auth: { token: me.token } });
    socket.on('changed', load);
    socket.on('connect', load); // catch up after a dropped connection
    return () => socket.close();
  }, [me, load]);

  if (!me) return <Login onLogin={s => { session.set(s); setMe(s); }} />;
  const role = me.user.role;
  const canEdit = role !== 'viewer';
  const tabs = ['Board', 'Master data', 'Excel', 'Rules', ...(role === 'admin' ? ['History', 'Users'] : [])];
  const props = { data, date, canEdit, reload: load };
  return (
    <>
      <header>
        <div className="brand"><small>Tong Tar</small>iScheduler</div>
        <nav>{tabs.map(t => <button key={t} className={t === tab ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}</nav>
        <input type="date" aria-label="Schedule date" value={date} onChange={e => e.target.value && setDate(e.target.value)} />
        <span className="who">{me.user.name} ({role})</span>
        <button onClick={() => { session.set(null); setMe(null); }}>Sign out</button>
      </header>
      {error && <p className="error banner">{error}</p>}
      <main>
        {tab === 'Board' && <Board {...props} />}
        {tab === 'Master data' && <Masters {...props} />}
        {tab === 'Excel' && <ImportExport {...props} />}
        {tab === 'Rules' && <Rules date={date} isAdmin={role === 'admin'} />}
        {tab === 'History' && <History />}
        {tab === 'Users' && <Users />}
      </main>
    </>
  );
}
createRoot(document.getElementById('root')).render(<App />);