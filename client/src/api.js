export const session = {
  get: () => JSON.parse(localStorage.getItem('session') || 'null'),
  set: s => s ? localStorage.setItem('session', JSON.stringify(s)) : localStorage.removeItem('session')
};

export async function api(url, { method = 'GET', body, blob } = {}) {
  const headers = {};
  const s = session.get();
  if (s) headers.Authorization = `Bearer ${s.token}`;
  if (body && !(body instanceof FormData)) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
  const r = await fetch('/api' + url, { method, headers, body });
  if (r.status === 401 && s) { session.set(null); location.reload(); }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Request failed');
  return blob ? r.blob() : r.json();
}
