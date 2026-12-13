// src/engine/util/index.js
// Derived from the EN-10.3.1 single-file build.

import { RNG } from './../core/constants.js';



// ---------------- utilities ----------------
export const clone = o => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));

export const hasOwn = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);

// The value of an own property, or undefined. A name that exists only on the prototype chain
// ("constructor", "toString", "__proto__"...) is not a property of the object and is not found.
export const own = (o, k) => (hasOwn(o, k) ? o[k] : undefined);

// A dictionary without a prototype, for anything keyed by a name that comes from the world.
export const dict = () => Object.create(null);

// The maps of the world state. They are keyed by ids that come from the world and from what
// agents write, so they carry no prototype: a lookup can never reach a member of
// Object.prototype, whatever the key. bareMaps() is applied wherever the state is built.
export const STATE_MAPS = ['rooms', 'doors', 'entities', 'agents', 'minds', 'episodes', 'vars'];
export function bareMaps(w) {
  if (!w || typeof w !== 'object') return w;
  for (const k of STATE_MAPS) { const m = w[k]; if (m && typeof m === 'object' && !Array.isArray(m)) Object.setPrototypeOf(m, null); }
  return w;
}

export function norm(s) {
  return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_$ ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

export function slug(s) { return norm(s).replace(/ /g, '_').replace(/[^a-z0-9_]/g, '').replace(/^[0-9]+/, '').slice(0, 32) || 'obj'; }

export function hashStr(s) { let h = 2166136261 >>> 0; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h >>> 0; }

export function trunc(s, n) { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

// EN-10.2.4 (#8): SHA-256 sincrono (o hash do estado e do manifesto precisam ser
// computed in the same tick, without depending on crypto.subtle/async).
export const SHA_K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];

export function sha256(str) {
  const s = String(str == null ? '' : str);
  const rr = (n, x) => (x >>> n) | (x << (32 - n));
  let H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const msg = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c < 0x80) msg.push(c);
    else if (c < 0x800) msg.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const c2 = s.charCodeAt(i + 1); i++;
      const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff);
      msg.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    } else msg.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  const len = msg.length;
  msg.push(0x80);
  while (msg.length % 64 !== 56) msg.push(0);
  const bits = len * 8, hi = Math.floor(bits / 4294967296), lo = bits >>> 0;
  msg.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255, (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
  const w = new Array(64);
  for (let off = 0; off < msg.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = (msg[off + i * 4] << 24) | (msg[off + i * 4 + 1] << 16) | (msg[off + i * 4 + 2] << 8) | msg[off + i * 4 + 3];
    for (let i = 16; i < 64; i++) {
      const x = w[i - 15], y = w[i - 2];
      const s0 = rr(7, x) ^ rr(18, x) ^ (x >>> 3);
      const s1 = rr(17, y) ^ rr(19, y) ^ (y >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (let i = 0; i < 64; i++) {
      const S1 = rr(6, e) ^ rr(11, e) ^ rr(25, e);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA_K[i] + w[i]) | 0;
      const S0 = rr(2, a) ^ rr(13, a) ^ rr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    H = [(H[0] + a) | 0, (H[1] + b) | 0, (H[2] + c) | 0, (H[3] + d) | 0, (H[4] + e) | 0, (H[5] + f) | 0, (H[6] + g) | 0, (H[7] + h) | 0];
  }
  return H.map(x => ('00000000' + (x >>> 0).toString(16)).slice(-8)).join('');
}

// EN-10.2.4 (#8): canonical serialisation — sorted keys, without the volatile UI metadata.
export const VOLATILE_STATE_KEYS = new Set(['_ui', 'ui', 'viewState', '_view', '_lastFrame']);

export function canonicalSerialize(v) {
  if (v === undefined) return 'null';
  if (v === null || typeof v !== 'object') { const s = JSON.stringify(v); return s === undefined ? 'null' : s; }
  if (Array.isArray(v)) return '[' + v.map(canonicalSerialize).join(',') + ']';
  const keys = Object.keys(v).filter(k => !VOLATILE_STATE_KEYS.has(k)).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + canonicalSerialize(v[k])).join(',') + '}';
}

// EN-10.2.4 (#7/#8): the application of a delta over a state (used by the replay).
export function applyDeltaTo(base, d) {
  const s = clone(base);
  if (!d) return s;
  if (d.full) return s;
  if (d.meta) Object.assign(s.meta, d.meta);
  if (d.vars) { for (const k in d.vars) { if (d.vars[k] === null) delete s.vars[k]; else s.vars[k] = d.vars[k]; } }
  for (const key of ['rooms', 'doors', 'entities', 'agents']) {
    if (!d[key]) continue;
    const arr = s[key] || []; const idx = {}; arr.forEach((x, i) => { if (x && x.id != null) idx[x.id] = i; });
    for (const id in d[key]) {
      if (d[key][id] === null) { if (hasOwn(idx, id)) arr.splice(idx[id], 1); continue; }
      if (hasOwn(idx, id)) arr[idx[id]] = d[key][id]; else arr.push(d[key][id]);
    }
    s[key] = arr;
  }
  if (d.minds) { s.minds = s.minds || {}; for (const id in d.minds) { if (d.minds[id] === null) delete s.minds[id]; else s.minds[id] = d.minds[id]; } }
  if (d.rules) s.rules = d.rules;
  if (d.recipes) s.recipes = d.recipes;
  if (d.scheduled) s.scheduled = d.scheduled;
  if (d.episodes) s.episodes = d.episodes;
  return s;
}

// EN-10.2.4 (#8): diff estrutural entre dois estados (props divergentes).
export function diffStates(a, b, prefix, out) {
  out = out || []; prefix = prefix || '';
  const seen = new Set([a, b]);
  if (a === b) return out;
  const ta = a === null || typeof a !== 'object', tb = b === null || typeof b !== 'object';
  if (ta || tb) { if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ path: prefix || '(root)', a: a === undefined ? null : a, b: b === undefined ? null : b }); return out; }
  if (Array.isArray(a) !== Array.isArray(b)) { out.push({ path: prefix || '(root)', a, b }); return out; }
  if (Array.isArray(a)) {
    const n = Math.max(a.length, b.length);
    for (let i = 0; i < n; i++) diffStates(a[i], b[i], prefix + '[' + i + ']', out);
    return out;
  }
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'rngState') continue;
    diffStates(a[k], b[k], prefix ? prefix + '.' + k : k, out);
  }
  return out;
}

// EN-10.2.4 (#5): congelamento profundo (o manifesto e somente leitura).
export function deepFreeze(o) {
  if (!o || typeof o !== 'object' || Object.isFrozen(o)) return o;
  Object.freeze(o);
  for (const k of Object.keys(o)) { const v = o[k]; if (v && typeof v === 'object' && !Object.isFrozen(v)) deepFreeze(v); }
  return o;
}

// EN-10.2.4 (#5): the hash of the engine bundle (the executed code), for auditing.
export function engineBundleHash() {
  try {
    if (typeof document === 'undefined') return null;
    const scripts = document.getElementsByTagName('script');
    let best = '';
    for (let i = 0; i < scripts.length; i++) { const tx = scripts[i].textContent || ''; if (tx.indexOf('class Engine') >= 0 && tx.length > best.length) best = tx; }
    return best ? sha256(best) : null;
  } catch (e) { return null; }
}

// EN-10.2.4 (#6): the hash-derived PRNG — mulberry32 fed by the FNV-1a of the
// tuple (domain + keys), combined with the world's master seed.
export function deriveRng(masterSeed, domain, ...keys) {
  const key = [String(domain), ...keys.map(k => String(k))].join('|');
  const seed = ((((Number(masterSeed) || 0) >>> 0) ^ (hashStr(key) >>> 0)) >>> 0) || 1;
  return new RNG(seed);
}
