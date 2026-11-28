// src/app/util/dom.js
// Derived from the EN-10.3.1 single-file build.



// ---------------- utilities ----------------
export const $ = (s, r = document) => r.querySelector(s);

export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const sleep = ms => new Promise(r => setTimeout(r, ms));

export const pad = (n, k = 3) => String(n).padStart(k, '0');

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export const LS = {
  get(k, d) { try { const v = localStorage.getItem('hal_en.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('hal_en.' + k, JSON.stringify(v)); } catch (e) { } },
  del(k) { try { localStorage.removeItem('hal_en.' + k); } catch (e) { } }
}
;
