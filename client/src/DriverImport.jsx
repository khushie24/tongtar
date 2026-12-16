import React, { useState } from 'react';
import { api } from './api.js';

export default function DriverImport({ reload }) {
  const [plan, setPlan] = useState([]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const attempt = async fn => { try { setMsg(''); await fn(); } catch (e) { setMsg(e.message); } };
  const good = plan.filter(p => !p.errors.length && p.action !== 'unchanged');

  const download = () => attempt(async () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await api('/drivers/export', { blob: true }));
    a.download = 'drivers.xlsx';
    a.click();
    URL.revokeObjectURL(a.href);
  });
  const preview = e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    setPlan([]);
    attempt(async () => setPlan(await api('/drivers/import/preview', { method: 'POST', body: form })));
  };
  const commit = async () => {
    setBusy(true);
    await attempt(async () => {
      const r = await api('/drivers/import', { method: 'POST', body: { rows: good.map(p => ({ row: p.row, ...p.data })) } });
      setPlan([]);
      setMsg(`${r.added} added, ${r.updated} updated, ${r.skipped} skipped.`);
      await reload();
    });
    setBusy(false);
  };

  return (
    <section className="panel" style={{ marginBottom: 16 }}>
      <h2>Import drivers from Excel</h2>
      <p>Columns: Driver ID, Name, Phone, Email. Download the current list, fill it in and upload it.</p>
      <p><button onClick={download}>Download driver list</button>{' '}
        <label className="upload">Upload drivers<input type="file" accept=".xlsx" onChange={preview} hidden /></label></p>
      {msg && <p role="status">{msg}</p>}
      {plan.length > 0 && <>
        <p><button className="primary" disabled={busy || !good.length} onClick={commit}>Save {good.length} changes</button>{' '}
          <button onClick={() => setPlan([])}>Discard</button></p>
        <table>
          <thead><tr><th>Row</th><th>Driver ID</th><th>Name</th><th>Email</th><th>Result</th></tr></thead>
          <tbody>{plan.map(p => <tr key={p.row}>
            <td>{p.row}</td><td>{p.data.code}</td><td>{p.data.name}</td><td>{p.data.email}</td>
            <td className={p.errors.length ? 'error' : ''}>{p.errors.join(', ') || { add: 'New driver', update: 'Will update', unchanged: 'No change' }[p.action]}</td>
          </tr>)}</tbody>
        </table>
      </>}
    </section>
  );
}