// src/app/harness/core.js
// The command API a harness drives the house with (Phase 1g).
//
// window.HAL_HARNESS.call(name, args, meta) runs one named command in the page and resolves
// with { ok: true, result } or { ok: false, error: { code, message, ... } }. It never rejects.
// Every command is declared with H.def and calls the same code as the control it stands for;
// H.cover records which control that is, so the suite can check that no control of the
// interface is left without a command.
//
// What stays with the user: the API key of a provider and the "remember keys" choice (no
// command reads or writes them), and the permission for model calls at a remote provider
// (harness.allow-paid, or the ALLOW MODELS control of the strip).

import { App } from '../app.js';
import { providers } from '../llm/providers.js';
import { esc, sleep } from '../util/dom.js';

const defs = new Map();
const coverage = [];
const listeners = new Set();
const readyHooks = [];
const activity = [];      // the commands the harness ran (newest last)
const userLog = [];       // what the user did (newest last)
const errors = [];        // the errors of the page (newest last)
const KEEP = 200;
const DATA_KEYS = ['act', 'exp', 'chip', 'follow', 'hact', 'view', 'cam', 'tab', 'f', 'k', 'pk', 'insp', 'exp-id', 'p', 'id', 'ep'];

const state = {
  attached: null,          // { who, via, since } while a harness drives the page
  held: false, heldReason: '', heldAt: null, heldBy: null,   // heldBy: who placed the hold ('user' | 'harness')
  allowPaid: false,
  inputUntil: 0, inputKind: '', inputEvent: null, gestureAt: 0, keyClick: false,
  inputLeft: { click: 0, keydown: 0, change: 0 },   // what is still declared: one click or one key press, and the change of that gesture
  running: 0,              // commands in flight
  seq: 0, userSeq: 0, userSeen: 0,
  bridge: { state: 'none', base: '', page: '', error: '' },
};
let humanIds = () => [];

const now = () => new Date().toISOString();
function push(list, item) { list.push(item); if (list.length > KEEP) list.splice(0, list.length - KEEP); }

// ----- keys never leave the page -----
function keysInMemory() {
  const out = [];
  for (const k in providers) { const v = providers[k] && providers[k].key; if (typeof v === 'string' && v.length >= 8) out.push(v); }
  return out;
}
const KEY_SHAPE = /sk-[A-Za-z0-9_-]{12,}|Bearer[ \t]+[A-Za-z0-9._-]{12,}/g;
// Runs on what safe() made of a result (plain JSON), and on the arguments of a call: a cycle is cut, never followed.
function redact(v, seen) {
  if (typeof v === 'string') {
    let s = v.replace(KEY_SHAPE, '[redacted key]');
    for (const k of keysInMemory()) s = s.split(k).join('[redacted key]');
    return s;
  }
  if (!v || typeof v !== 'object') return v;
  if (!seen) seen = new Set();
  if (seen.has(v)) return '[circular]';
  seen.add(v);
  const out = Array.isArray(v) ? v.map(x => redact(x, seen)) : Object.fromEntries(Object.keys(v).map(k => [k, redact(v[k], seen)]));
  seen.delete(v);
  return out;
}

// ----- a result is plain JSON: no cycles, no functions, no undefined -----
function safe(v) {
  const stack = new Set();
  const walk = x => {
    if (x === undefined || typeof x === 'function' || typeof x === 'symbol') return null;
    if (typeof x === 'bigint') return String(x);
    if (x === null || typeof x !== 'object') return (typeof x === 'number' && !Number.isFinite(x)) ? null : x;
    if (stack.has(x)) return '[circular]';
    stack.add(x);
    let out;
    if (Array.isArray(x)) out = x.map(walk);
    else if (x instanceof Date) out = x.toISOString();
    else if (x instanceof Error) out = { name: x.name, message: x.message };
    else if (x instanceof Map) { out = {}; for (const [k, y] of x) out[String(k)] = walk(y); }
    else if (x instanceof Set) out = [...x].map(walk);
    else { out = {}; for (const k of Object.keys(x)) { const y = walk(x[k]); if (y !== undefined) out[k] = y; } }
    stack.delete(x);
    return out;
  };
  return walk(v);
}

function brief(v, n) {
  let s; try { s = JSON.stringify(v); } catch (e) { s = String(v); }
  if (s == null) s = 'null';
  return s.length > n ? s.slice(0, n) + '…' : s;
}

// A line of the LOG pane for what the harness and the user do: the record of who did what.
function note(cls, text) {
  if (typeof App.logLine !== 'function') return;
  try { App.logLine('<div class="ev ' + cls + '">' + esc(String(text)) + '</div>', null); } catch (e) { /* the log never breaks a command */ }
}

// ----- providers: which ones are a remote (paid) service -----
function remoteOf(key) {
  const p = providers[key];
  if (!p) return null;
  const base = String(p.baseUrl || '');
  const remote = p.kind !== 'mock' && base !== '' && !/^mock:/.test(base) && !/localhost|127\.0\.0\.1|\[::1\]/.test(base);
  return { provider: key, label: p.label || key, baseUrl: base, remote };
}
function remoteCalls(list) {
  const out = [];
  for (const c of (Array.isArray(list) ? list : [])) {
    if (!c) continue;
    const r = remoteOf(c.provider);
    if (r && r.remote) out.push({ provider: r.provider, label: r.label, baseUrl: r.baseUrl, model: c.model || '', agents: c.agents || [], where: c.where || '', per: c.per || '' });
  }
  return out;
}
// The model calls the simulation would make for the given inhabitants (all of them by default).
function agentsModels(ids) {
  const E = App.E; if (!E) return [];
  const want = Array.isArray(ids) && ids.length ? ids : Object.keys(E.w.agents);
  const out = [];
  for (const id of want) {
    const a = E.w.agents[id]; if (!a || !a.active) continue;
    const c = a.controller || {};
    if (c.type !== 'llm') continue;
    out.push({ provider: c.provider || 'openrouter', model: c.model || '', agents: [id], where: 'the simulation', per: c.architecture && c.architecture !== 'legacy' ? 'turn (an architecture may make several calls)' : 'tick' });
  }
  return out;
}

function fail(code, message, extra) {
  const e = new Error(message);
  e.harness = Object.assign({ code, message }, extra || {});
  return e;
}

// ----- the registry -----
function def(name, summary, args, fn, opts) {
  if (defs.has(name)) throw new Error('harness: the command ' + name + ' is already defined');
  if (typeof fn !== 'function') throw new Error('harness: the command ' + name + ' has no function');
  const spec = [];
  for (const k of Object.keys(args || {})) {
    const a = args[k];
    spec.push({ name: k, type: a[0] || 'any', required: !!a[1], default: a[2] === undefined ? null : a[2], description: a[3] || '' });
  }
  const o = opts || {};
  defs.set(name, { name, group: String(name).split('.')[0], summary: summary || '', args: spec, fn, writes: o.writes !== false, models: o.models || null });
}
function commands() {
  return [...defs.values()].map(d => ({ name: d.name, group: d.group, summary: d.summary, args: d.args, writes: d.writes, models: !!d.models }));
}
function cover(tab, rows) {
  for (const r of rows) coverage.push({ tab, selector: r[0], command: r[1] || null, note: r[2] || '' });
}

function validate(d, args) {
  if (args != null && (typeof args !== 'object' || Array.isArray(args))) throw fail('bad_args', 'the arguments of ' + d.name + ' must be an object');
  const given = args || {};
  const allowed = d.args.map(s => s.name);
  const unknown = Object.keys(given).filter(k => allowed.indexOf(k) < 0);
  if (unknown.length) throw fail('bad_args', 'unknown argument(s) for ' + d.name + ': ' + unknown.join(', ') + '. Allowed: ' + (allowed.join(', ') || '(none)'), { allowed });
  const a = {};
  for (const s of d.args) {
    let v = given[s.name];
    if (v === undefined || v === null) {
      if (s.required) throw fail('bad_args', d.name + ' needs the argument ' + s.name + (s.description ? ' (' + s.description + ')' : ''), { argument: s.name });
      v = s.default;
    }
    if (v !== null && s.type !== 'any' && s.type !== 'json') {
      const t = typeof v;
      const ok = (s.type === 'number' && t === 'number' && Number.isFinite(v)) || (s.type === 'string' && t === 'string') || (s.type === 'boolean' && t === 'boolean');
      if (!ok) throw fail('bad_args', d.name + ': ' + s.name + ' must be a ' + s.type, { argument: s.name, type: s.type });
    }
    a[s.name] = v;
  }
  return a;
}

// ----- events -----
function on(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(ev, data) {
  if (ev === 'allowPaid') note('hy', '◆ model calls for the harness: ' + (data ? 'allowed' : 'not allowed'));
  for (const fn of listeners) { try { fn(ev, data); } catch (e) { /* a listener never breaks a command */ } } }

// ----- the dialogs that block a run: answered by declared arguments, never by a native dialog -----
function gated(ctx, fn) {
  const pt = App.askText, py = App.askYes, wc = window.confirm;
  window.confirm = msg => {
    ctx.asked.push({ kind: 'confirm', message: String(msg) });
    if (ctx.answers.proceed !== true) { ctx.blocked = true; return false; }
    return true;
  };
  App.askText = (msg, def) => {
    ctx.asked.push({ kind: 'prompt', message: String(msg), default: def == null ? null : String(def) });
    const v = ctx.answers.frameSize;
    if (v == null) { ctx.blocked = true; return null; }
    return String(v);
  };
  App.askYes = msg => {
    ctx.asked.push({ kind: 'confirm', message: String(msg) });
    if (ctx.answers.proceed !== true) { ctx.blocked = true; return false; }
    return true;
  };
  try { return fn(); } finally { App.askText = pt; App.askYes = py; window.confirm = wc; }
}

// Wait for a promise, watching a stop condition and the deadline.
async function until(p, ctx, stopWhen) {
  let done = false;
  p.then(() => { done = true; }, () => { done = true; });
  while (!done) {
    if (stopWhen && stopWhen()) return 'stopped';
    if (ctx.expired()) return 'timeout';
    await sleep(40);
  }
  return 'done';
}

function waitingList() {
  const q = (App.st && App.st.manualQ) || [];
  return q.map(x => ({ agent: x.agent.id, name: x.agent.name, tick: x.obs ? x.obs.tick : null, human: humanIds().indexOf(x.agent.id) >= 0 }));
}

function status() {
  const E = App.E, sim = App.sim;
  const agents = E ? Object.values(E.w.agents).map(a => {
    const c = a.controller || {};
    return { id: a.id, name: a.name, room: a.room, active: !!a.active, controller: c.type || 'bot', provider: c.provider || null, model: c.model || null, human: humanIds().indexOf(a.id) >= 0 };
  }) : [];
  const user = userLog.filter(e => e.seq > state.userSeen);
  if (user.length) state.userSeen = user[user.length - 1].seq;
  return {
    harness: { version: H.version, attached: state.attached, held: state.held, heldReason: state.heldReason, heldAt: state.heldAt, heldBy: state.heldBy, allowPaid: state.allowPaid, running: state.running, bridge: state.bridge },
    page: {
      url: location.href, title: document.title, width: window.innerWidth, height: window.innerHeight,
      touch: !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches),
      compact: typeof App.isCompact === 'function' ? App.isCompact() : false, tab: App.st ? App.st.tab : null,
    },
    world: E ? { name: E.w.meta.name, tick: E.w.meta.tick, ended: !!E.w.meta.ended, running: !!(sim && sim.running), busy: !!(sim && sim.busy), runId: E.runId || null, manifestHash: E.manifestHash || null } : null,
    agents,
    waiting: { manual: waitingList(), llm: sim ? Object.keys(sim.pending) : [] },
    activity: activity.slice(-20),
    user,
    errors: errors.length,
  };
}

// ----- the runner -----
async function call(name, args, meta) {
  const t0 = performance.now();
  meta = (meta && typeof meta === 'object') ? meta : {};
  const who = String(meta.who || 'harness'), via = String(meta.via || 'direct');
  const d = defs.get(String(name));
  if (!d) {
    const group = String(name).split('.')[0];
    return { ok: false, error: { code: 'unknown_command', message: 'there is no command named "' + name + '"', commands: [...defs.keys()].filter(k => k.split('.')[0] === group).slice(0, 60) } };
  }
  let a;
  try { a = validate(d, args); } catch (e) { return { ok: false, error: e.harness }; }
  if (state.held && d.writes) {
    return { ok: false, error: { code: 'held_by_user', message: 'the user holds the house (' + state.heldReason + '): the harness may only read until they release it', heldAt: state.heldAt } };
  }
  // The deadline is the caller's: every command answers within it, whatever it does. A command with a loop
  // of its own stops there (ctx.expired); one without is left to finish in the background, unanswered.
  const timeout = Math.min(Math.max(1, Number(meta.timeout) > 0 ? Number(meta.timeout) : 600000), 2147483647);
  const ctx = {
    who, via, timeout, t0, deadline: t0 + timeout,
    asked: [], blocked: false,
    answers: { frameSize: a.frameSize, proceed: a.proceed },
    left: () => Math.max(0, ctx.deadline - performance.now()),
    expired: () => performance.now() >= ctx.deadline,
    held: () => state.held,
    gate: fn => gated(ctx, fn),
    idle: async what => {
      while (App.sim && App.sim.busy) {
        if (ctx.expired()) throw fail('timeout', 'the tick in progress did not end within ' + Math.round(timeout / 1000) + ' s' + (what ? ' (' + what + ')' : ''));
        if (state.held) throw fail('held_by_user', 'the user holds the house: the harness may only read until they release it');
        await sleep(25);
      }
    },
  };
  let calls = [];
  if (d.models) { try { calls = remoteCalls(d.models(a, ctx)); } catch (e) { calls = []; } }
  if (calls.length && !state.allowPaid) {
    const what = calls.map(c => c.label + (c.model ? '/' + c.model : '') + (c.agents.length ? ' for ' + c.agents.join(', ') : '')).join('; ');
    return { ok: false, error: { code: 'paid_not_allowed', message: 'this would call a model at a remote provider (' + what + '). Model calls are not allowed for the harness in this session: ask the user, then allow them (harness.allow-paid {on:true}, or ALLOW MODELS in the house). Local providers need no permission.', calls } };
  }
  state.running++;
  emit('call', { name: d.name, who, via });
  let res;
  let timer = null;
  try {
    if (d.writes && App.sim) App.sim.driver = 'harness';
    const work = Promise.resolve().then(() => d.fn(a, ctx));
    work.catch(() => {});   // a late failure of a command that timed out is not an unhandled rejection
    const late = new Promise((_, reject) => { timer = setTimeout(() => reject(fail('timeout', d.name + ' did not answer within ' + Math.round(timeout / 1000) + ' s')), timeout); });
    const out = await Promise.race([work, late]);
    if (ctx.blocked) throw fail('blocked_by_dialog', 'the run is blocked until this is declared: answer with the arguments named in the dialogs and call again', { dialogs: ctx.asked });
    res = { ok: true, result: redact(safe(out === undefined ? null : out)) };
  } catch (e) {
    res = { ok: false, error: redact(safe(e && e.harness ? e.harness : { code: 'failed', message: String(e && e.message || e) })) };
  } finally {
    clearTimeout(timer);
    state.running--;
  }
  const entry = { seq: ++state.seq, at: now(), who, via, name: d.name, args: brief(redact(a), 300), ok: res.ok, ms: Math.round(performance.now() - t0) };
  if (!res.ok) entry.error = res.error.code + ': ' + res.error.message;
  push(activity, entry);
  note('hn', '⇢ ' + who + ' · ' + d.name + ' ' + entry.args + (res.ok ? ' · ✓ ' + entry.ms + ' ms' : ' · ✗ ' + entry.error));
  emit('activity', entry);
  return res;
}

// ----- what the user did -----
// The real input the harness declared (harness.input) is not the user's. What is declared is one gesture:
// the next trusted click or key press that reaches the page is the harness's, and so is what belongs to that
// same gesture: a change it makes (a box or a menu it changed) and the click an Enter or a Space makes on a
// button or a box, within 100 ms of it. The gesture ends there, or when the user makes a gesture of their own,
// however soon: a declaration that is still pending never takes an action of the user for the harness's.
// Typing (kind "type") makes neither a click nor a key press, and declares nothing. The event itself is
// remembered while it is dispatched, so that the control it reaches can tell who acts: a harness that presses
// RUN/PAUSE does not hold the house, and does not lift the hold of the user.
function declared(e) {
  if (!e || e.isTrusted !== true) return false;
  const t = performance.now();
  if (e.type === 'change') return state.inputLeft.change > 0 && t <= state.gestureAt + 100;
  if (e.type === 'click' && state.keyClick) return t <= state.gestureAt + 100;   // the click that an Enter or a Space makes
  return state.inputLeft[e.type] > 0 && t <= state.inputUntil;
}
function isUser(e) { return !!e && e.isTrusted === true && !declared(e); }
function markInput(e) {
  if (!declared(e)) return;
  if (e.type === 'click' || e.type === 'keydown') {
    state.inputLeft.click = 0; state.inputLeft.keydown = 0; state.gestureAt = performance.now();
    state.keyClick = e.type === 'keydown' && (e.key === 'Enter' || e.key === ' ')
      && !!(e.target && e.target.closest && e.target.closest('button, summary, input[type=checkbox], input[type=radio], [role=button]'));
  } else if (state.inputLeft[e.type] > 0) state.inputLeft[e.type]--;
  state.inputEvent = e;
}
// A gesture of the user after the gesture of the harness: the harness's is over, and nothing of it is still to come.
function userGesture() { if (state.gestureAt) { state.inputLeft.change = 0; state.keyClick = false; } }
const isHarnessInput = e => !!e && state.inputEvent === e;
function describe(el) {
  const tag = el.tagName.toLowerCase();
  if (el.id) return '#' + el.id;
  for (const k of DATA_KEYS) { const v = el.getAttribute('data-' + k); if (v != null) return tag + '[data-' + k + '="' + v + '"]'; }
  const row = el.closest('[data-p], [data-id], [data-exp-id], [data-ep]');
  const txt = String(el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  return (row ? describe(row) + ' > ' : '') + tag + (txt ? ' "' + txt + '"' : '');
}
function userAction(kind, detail) {
  const e = { seq: ++state.userSeq, at: now(), kind, detail: redact(detail) };
  push(userLog, e);
  if (state.attached) note('hy', '◆ you · ' + kind + ' ' + e.detail);
  emit('user', e);
  return e;
}

// ----- the user's hold: the harness may only read -----
// by: who places the hold. The holds of the user (STOP & HOLD in the strip, the pause of the run) are lifted by
// the user alone; a hold the harness placed with harness.hold is its own to lift.
function hold(reason, by) {
  if (!state.held) { state.held = true; state.heldAt = now(); }
  state.heldReason = String(reason || 'the user stopped the simulation');
  state.heldBy = by === 'harness' ? 'harness' : 'user';
  if (App.sim && App.sim.running) App.sim.stop();
  note('hy', '■ the house is held: ' + state.heldReason);
  emit('hold', { reason: state.heldReason, by: state.heldBy });
}
function release() {
  if (!state.held) return;
  state.held = false; state.heldReason = ''; state.heldAt = null; state.heldBy = null;
  note('hy', '▶ the house is released');
  emit('release', null);
}

function attach(who, via) {
  state.attached = { who: String(who || 'harness'), via: String(via || 'direct'), since: now() };
  note('hn', '◆ harness ' + state.attached.who + ' attached (' + state.attached.via + ')');
  emit('attach', state.attached);
}
function detach() {
  if (!state.attached) return;
  state.attached = null;
  note('hn', '◇ harness detached');
  emit('detach', null);
}

function pageError(kind, message, where) {
  const e = { at: now(), kind, message: redact(String(message || '').slice(0, 800)), where: where || '' };
  push(errors, e);
  emit('error', e);
}

function init() {
  if (H.ready) return;
  window.addEventListener('error', e => pageError('error', e.message || String(e.error || 'error'), (e.filename || '') + ':' + (e.lineno || 0)));
  window.addEventListener('unhandledrejection', e => pageError('rejection', String((e.reason && e.reason.message) || e.reason)));
  const ce = console.error;
  console.error = function () {
    try { pageError('console.error', [...arguments].map(x => (x && x.stack) || String(x)).join(' ').slice(0, 600)); } catch (x) { /* never break the caller */ }
    return ce.apply(console, arguments);
  };
  // What the user does is told to the harness; a real input of the harness (HAL_HARNESS.input) is not the user's.
  document.addEventListener('click', e => {
    if (!isUser(e)) { markInput(e); return; }
    userGesture();
    if (App.sim) App.sim.driver = 'user';
    const t = e.target && e.target.closest ? e.target.closest('button, summary, .chip, tr[data-insp], [data-act], [data-exp], [data-follow], [data-hact], [data-chip], [data-view], [data-cam]') : null;
    if (t) userAction('click', describe(t));
  }, true);
  document.addEventListener('change', e => {
    if (!isUser(e)) { markInput(e); return; }
    const t = e.target;
    if (!t || !t.matches || !t.matches('select, input[type=checkbox], input[type=radio], input[type=file]')) return;
    const v = (t.type === 'checkbox' || t.type === 'radio') ? '=' + t.checked : (t.type === 'file' ? '' : (t.type === 'password' ? '=***' : '=' + String(t.value).slice(0, 80)));
    userAction('change', describe(t) + v);
  }, true);
  document.addEventListener('keydown', e => {
    if (!isUser(e)) { markInput(e); return; }
    userGesture();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if (/^(Escape| |n|N|0|[1-9]|\[|\]|ArrowLeft|ArrowRight|ArrowUp|ArrowDown|\+|=|-|_)$/.test(e.key)) {
      if (App.sim) App.sim.driver = 'user';
      userAction('key', e.key === ' ' ? 'Space' : e.key);
    }
  }, true);
  H.ready = true;
  for (const fn of readyHooks) { try { fn(); } catch (e) { pageError('error', 'harness init: ' + ((e && e.message) || e)); } }
  emit('ready', null);
}

const H = {
  version: 1,
  ready: false,
  state,
  def, commands, cover, coverage: () => coverage.slice(),
  call, fail, safe, redact, remoteOf, remoteCalls, agentsModels, until, waitingList,
  status,
  on, emit,
  onReady(fn) { readyHooks.push(fn); },
  // One real gesture that reaches the page within 1.5 s: a click or a key press, with what belongs to it (the
  // change it makes, the click an Enter or a Space makes on a button or a box). Typing (kind "type") makes
  // neither, and declares nothing.
  input(kind) {
    const k = String(kind || 'input');
    state.inputKind = k;
    if (k !== 'type' && k !== 'text') { state.inputUntil = performance.now() + 1500; state.inputLeft = { click: 1, keydown: 1, change: 1 }; state.gestureAt = 0; state.keyClick = false; }
    return true;
  },
  isUser, isHarnessInput, describe, userAction,
  hold, release, attach, detach,
  isAttached: () => !!state.attached,
  setBridge(b) { state.bridge = Object.assign({ state: 'none', base: '', page: '', error: '' }, b || {}); emit('bridge', state.bridge); },
  setHumanIds(fn) { humanIds = fn; },
  humanIds: () => humanIds(),
  activity: n => activity.slice(-Math.max(1, Math.min(KEEP, Number(n) || 20))),
  userActions: n => userLog.slice(-Math.max(1, Math.min(KEEP, Number(n) || 20))),
  pageErrors(clear) { const out = errors.slice(); if (clear) errors.length = 0; return out; },
  pageError,
  init,
};

// The application asks the harness about the user's hold.
App.initHarness = () => H.init();
App.harnessHeld = () => state.held;
App.harnessAttached = () => !!state.attached;
App.harnessHold = reason => hold(reason);
App.harnessRelease = () => release();
App.harnessInput = e => isHarnessInput(e);

export { H };
