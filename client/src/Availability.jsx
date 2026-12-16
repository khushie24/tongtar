import React, { useEffect, useState } from 'react';
import { api } from './api.js';

export default function Availability({ data, date, canEdit, onPick }) {
  const [kind, setKind] = useState('driver');
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('10:00');
  const [result, setResult] = useState(null);
  const isDriver = kind === 'driver';

  useEffect(() => {
    let current = true;
    setResult(null);
    api('/availability', { method: 'POST', body: { date, start, end } })
      .then(r => current && setResult(r), e => current && setResult({ error: e.message }));
    return () => { current = false; };
  }, [date, start, end, data]);

  const list = result?.[`${kind}s`] ?? [];
  const groups = [['free', 'Available', list.filter(x => !x.reason)], ['busy', 'Not available', list.filter(x => x.reason)]];

  return (
    <aside className="avail">
      <div className="tabs">
        <button className={isDriver ? 'on' : ''} onClick={() => setKind('driver')}>Drivers</button>
        <button className={isDriver ? '' : 'on'} onClick={() => setKind('vehicle')}>Fleet</button>
      </div>
      <div className="window">
        <label>From<input type="time" value={start} onChange={e => setStart(e.target.value)} /></label>
        <label>To<input type="time" value={end} onChange={e => setEnd(e.target.value)} /></label>
      </div>
      {(result?.error || result?.slotReason) && <p className="error">{result.error || result.slotReason}</p>}
      {result && !result.error && groups.map(([key, title, items]) => (
        <details key={`${kind}-${key}`} open={key === 'free'}>
          <summary className={key}>{title} ({items.length})</summary>
          <ul>{items.map(x => (
            <li key={x._id}>
              <span>{x.code ? `${x.code} · ${x.name}` : x.name}{x.reason && <small> {x.reason}</small>}</span>
              {key === 'free' && canEdit && <button onClick={() => onPick({ [kind]: x._id, start, end })}>Schedule</button>}
            </li>
          ))}</ul>
        </details>
      ))}
    </aside>
  );
}