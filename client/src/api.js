const csrf = () => {
  const m = document.cookie.match(/velcor_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : '';
};
export async function api(path, opts = {}) {
  const res = await fetch(path, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf(), ...(opts.headers||{}) },
    ...opts,
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { error: text }; }
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}
export const get = (p) => api(p);
export const post = (p, body) => api(p, { method: 'POST', body: JSON.stringify(body||{}) });
export const put = (p, body) => api(p, { method: 'PUT', body: JSON.stringify(body||{}) });
export const del = (p) => api(p, { method: 'DELETE' });
export const fmtKSh = (n) => 'KSh ' + Number(n||0).toLocaleString();
export const fmtNum = (n) => Number(n||0).toLocaleString();
export const fmtK = (n) => { const v = Number(n||0); if (v>=1000) return (v/1000).toFixed(1).replace(/\.0$/,'')+'k'; return String(v); };
