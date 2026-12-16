import React, { useEffect, useState } from 'react';
import { api } from './api.js';

export default function Rules({ date, isAdmin }) {
  const [active, setActive] = useState(null);
  const [preview, setPreview] = useState(null);
  const [msg, setMsg] = useState('');
  const attempt = async fn => { try { setMsg(''); await fn(); } catch (e) { setMsg(e.message); } };
  const load = () => attempt(async () => setActive(await api('/rules')));
  useEffect(() => { load(); }, []);

  const download = () => attempt(async () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await api('/rules/template', { blob: true }));
    a.download = 'scheduling-rules.xlsx';
    a.click();
    URL.revokeObjectURL(a.href);
  });
  const upload = e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const form = new FormData();
    form.append('file', file);
    setPreview(null);
    attempt(async () => setPreview(await api(`/rules/preview?from=${date}`, { method: 'POST', body: form })));
  };
  const apply = () => attempt(async () => {
    await api('/rules', { method: 'POST', body: preview });
    setPreview(null);
    setActive(await api('/rules'));
    setMsg('Rules are now active.');
  });
  const table = rules => (
    <table><thead><tr><th>Rule</th><th>Value</th></tr></thead>
      <tbody>{rules.map(r => <tr key={r.label}><td>{r.label}</td><td>{r.value}</td></tr>)}</tbody></table>
  );

  return (
    <section className="panel">
      <h2>Scheduling rules</h2>
      <p><button onClick={download}>Download Excel template</button>{' '}
        {isAdmin && <label className="upload">Upload rules<input type="file" accept=".xlsx" onChange={upload} hidden /></label>}</p>
      {msg && <p role="status">{msg}</p>}
      {preview && <>
        <h2>Check before applying: {preview.fileName}</h2>
        {table(preview.rules)}
        <p>{preview.conflicts.length} trips from {date} onwards already break these rules. They will not be changed.</p>
        {preview.conflicts.length > 0 && <ul>{preview.conflicts.slice(0, 50).map((c, i) =>
          <li key={i}><span>{c.date} {c.start}-{c.end} {c.driver}</span><span>{c.reason}</span></li>)}</ul>}
        <p><button className="primary" onClick={apply}>Apply these rules</button> <button onClick={() => setPreview(null)}>Discard</button></p>
      </>}
      <h2>Active rules</h2>
      {active?.rules.length ? <>
        <p>From {active.fileName}, uploaded by {active.uploadedBy} on {new Date(active.at).toLocaleString()}</p>
        {table(active.rules)}
      </> : <p>No rules uploaded yet. Only double-booking, leave and vehicle availability are checked.</p>}
    </section>
  );
}