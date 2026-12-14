// src/app/harness/bridge.js
// The page side of the bridge (protocol version 1): the page the user already opened connects to the
// local host of tools/house.mjs, receives the commands on an event stream and posts the results back.
//   served by the bridge:  http://127.0.0.1:8787/               (the page asks /session for the token)
//   opened from a file:    index.html?bridge=<base>&token=<token>
// The token only opens the bridge of this machine; it is taken out of the address bar once read.

import { App } from '../app.js';
import { H } from './core.js';

const VERSION = 1;

function pageId() {
  const make = () => 'page-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  try {
    let id = sessionStorage.getItem('hal_en.bridgePage');
    if (!id) { id = make(); sessionStorage.setItem('hal_en.bridgePage', id); }
    return id;
  } catch (e) { return make(); }
}

function cleanUrl() {
  try {
    const u = new URL(location.href);
    if (!u.searchParams.has('token')) return;
    u.searchParams.delete('token');
    history.replaceState(null, '', u.pathname + (u.search || '') + u.hash);
  } catch (e) { /* the address bar keeps the token */ }
}

function connect(base, token) {
  const id = pageId();
  const label = (document.title || 'The House at the Limit') + (App.E ? ' · ' + App.E.w.meta.name : '');
  const q = 'token=' + encodeURIComponent(token) + '&page=' + encodeURIComponent(id) + '&label=' + encodeURIComponent(label)
    + '&ua=' + encodeURIComponent(navigator.userAgent) + '&vw=' + window.innerWidth + '&vh=' + window.innerHeight + '&v=' + VERSION;
  let es;
  try { es = new EventSource(base + '/events?' + q); }
  catch (e) { H.setBridge({ state: 'error', base, page: id, error: String(e && e.message || e) }); return; }
  let detached = false;
  const post = body => fetch(base + '/result?' + q.split('&').slice(0, 2).join('&'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {});
  H.setBridge({ state: 'connecting', base, page: id });
  es.addEventListener('hello', () => {
    detached = false;
    H.setBridge({ state: 'connected', base, page: id });
    if (!H.isAttached()) H.attach('harness', 'bridge');
  });
  es.addEventListener('cmd', e => {
    let m;
    try { m = JSON.parse(e.data); } catch (err) { return; }
    if (!m || typeof m.id !== 'number' || typeof m.name !== 'string') return;
    if (!detached && m.name !== 'harness.detach') H.attach(m.who || 'harness', 'bridge');
    Promise.resolve(H.call(m.name, m.args, { who: m.who || 'harness', via: 'bridge', timeout: m.timeout }))
      .then(res => { if (m.name === 'harness.detach' && res && res.ok) detached = true; return post(Object.assign({ id: m.id }, res)); });
  });
  es.addEventListener('bye', () => {
    es.close();
    if (H.isAttached() && H.state.attached && H.state.attached.via === 'bridge') H.detach();
    H.setBridge({ state: 'closed', base, page: id });
  });
  es.onerror = () => { if (es.readyState !== EventSource.CLOSED) H.setBridge({ state: 'reconnecting', base, page: id }); };
}

async function start() {
  const q = new URLSearchParams(location.search);
  let base = (q.get('bridge') || '').replace(/\/+$/, ''), token = q.get('token') || '';
  if (!base) {
    // the page may be served by the bridge itself: then the session is on the same origin
    if (!/^https?:$/.test(location.protocol)) return;
    try {
      const r = await fetch('/session', { cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      if (!j || typeof j.token !== 'string' || !j.token) return;
      token = j.token; base = location.origin;
    } catch (e) { return; }
  }
  if (!/^https?:\/\//.test(base)) { H.setBridge({ state: 'error', base, error: 'the bridge address must be http or https' }); return; }
  if (!token) { H.setBridge({ state: 'error', base, error: 'the bridge needs its token: open the address the command line prints' }); return; }
  cleanUrl();
  connect(base, token);
}

H.onReady(() => { start().catch(e => H.setBridge({ state: 'error', error: String(e && e.message || e) })); });
