// src/engine/core/spec.js
// Derived from the EN-10.3.1 single-file build.

import { EFFECT_ORDER, EXPR_FIELDS, ID_RE, REF_FIELDS, RESERVED_IDS, TEXT_FIELDS } from './constants.js';
import { Expr } from './../dsl/expression.js';
import { clone, hasOwn, trunc } from './../util/index.js';



export function matchOn(ruleOn, on) {
  if (Array.isArray(ruleOn)) return ruleOn.some(x => matchOn(x, on));
  if (ruleOn === on) return true;
  if (ruleOn === '*') return on !== 'tick' && !String(on).startsWith('before:');
  return false;
}


// ---------------- validation (clear feedback for LLM authors) ----------------
export function checkExpr(src, where, errs) { if (typeof src !== 'string') return; try { Expr.compile(src); } catch (e) { errs.push(where + ': ' + e.message + ' — in "' + trunc(src, 80) + '"'); } }

export function checkEffects(list, where, errs, depth = 0) {
  if (list == null) return;
  if (!Array.isArray(list)) { errs.push(where + ': "do" must be a list of effects'); return; }
  if (depth > 12) return;
  list.forEach((ef, i) => {
    const w = where + '[' + i + ']';
    if (!ef || typeof ef !== 'object' || Array.isArray(ef)) { errs.push(w + ': effect must be an object'); return; }
    const type = EFFECT_ORDER.find(k => hasOwn(ef, k));
    if (!type) { errs.push(w + ': unknown effect (keys: ' + Object.keys(ef).join(', ') + '). Valid effects: ' + EFFECT_ORDER.join(', ')); return; }
    if (hasOwn(ef, 'if')) checkExpr(ef.if, w + '.if', errs);
    EXPR_FIELDS.forEach(k => { if (typeof ef[k] === 'string') checkExpr(ef[k], w + '.' + k, errs); });
    if (typeof ef.set === 'string') checkExpr(ef.set, w + '.set', errs);
    if (typeof ef.inc === 'string') checkExpr(ef.inc, w + '.inc', errs);
    if (typeof ef.to === 'string') checkExpr(ef.to, w + '.to', errs);
    REF_FIELDS.forEach(k => { if (typeof ef[k] === 'string' && k !== 'door' && k !== 'reveal' && k !== 'hide') checkExpr(ef[k], w + '.' + k, errs); });
    TEXT_FIELDS.forEach(k => { if (typeof ef[k] === 'string') Expr.tplErrors(ef[k]).forEach(e => errs.push(w + '.' + k + ' ' + e)); });
    if (ef.let) { if (typeof ef.let !== 'object') errs.push(w + '.let: must be an object'); else for (const k in ef.let) checkExpr(ef.let[k], w + '.let.' + k, errs); }
    if (type === 'set' && !hasOwn(ef, 'value') && !hasOwn(ef, 'expr')) errs.push(w + ': "set" needs "value" or "expr"');
    if (type === 'if') { checkEffects(ef.then || [], w + '.then', errs, depth + 1); checkEffects(ef.else || [], w + '.else', errs, depth + 1); }
    if (type === 'after') checkEffects(ef.do || [], w + '.do', errs, depth + 1);
    if (type === 'spawn' && (typeof ef.spawn !== 'object' || !ef.spawn)) errs.push(w + ': "spawn" must be an entity object');
    if (type === 'spawn' && ef.spawn && ef.spawn.rules) checkRules(ef.spawn.rules, w + '.spawn.rules', errs);
    if (type === 'rule') checkRules([ef.rule], w + '.rule', errs);
  });
}

export function checkRules(rules, where, errs) {
  if (rules == null) return;
  if (!Array.isArray(rules)) { errs.push(where + ': must be a list'); return; }
  rules.forEach((r, i) => {
    const w = where + '[' + i + ']' + (r && r.id ? '(' + r.id + ')' : '');
    if (!r || typeof r !== 'object') { errs.push(w + ': rule must be an object'); return; }
    if (!r.on || !(typeof r.on === 'string' || Array.isArray(r.on))) errs.push(w + ': missing "on" (event or list of events)');
    if (r.if != null && r.if !== '') checkExpr(r.if, w + '.if', errs);
    if (r.chance != null && typeof r.chance !== 'number') errs.push(w + '.chance: must be a number between 0 and 1');
    checkEffects(r.do || [], w + '.do', errs);
  });
}

// validateSpec keeps only what cannot run: the shape of the world (an object with at least one
// room), the ids, a door that joins a room which does not exist, a meeting round in a room
// which does not exist, and any expression, effect or rule the engine cannot execute.
// Everything else is advice: lintWorld() reports it (dangling references, malformed options,
// unknown values) and the world still loads.
export function validateSpec(s) {
  const errs = [];
  if (!s || typeof s !== 'object' || Array.isArray(s)) return ['the world must be a JSON object'];
  if (!Array.isArray(s.rooms) || !s.rooms.length) errs.push('rooms: needs at least one room (list)');
  // whatever is not a list is reported by the checks below and never walked
  const list = k => (Array.isArray(s[k]) ? s[k] : []);
  const ids = new Map();
  const reg = (id, where) => {
    if (typeof id !== 'string' || !ID_RE.test(id)) errs.push(where + ': invalid id "' + id + '" (use letters, digits and _; do not start with a digit)');
    else if (RESERVED_IDS.has(id)) errs.push(where + ': reserved id "' + id + '" (a name of Object.prototype: pick another id)');
    else if (ids.has(id)) errs.push(where + ': duplicate id "' + id + '" (already used in ' + ids.get(id) + ')');
    else ids.set(id, where);
  };
  list('rooms').forEach((r, i) => { reg(r && r.id, 'rooms[' + i + ']'); if (r) checkRules(r.rules, 'rooms[' + i + '].rules', errs); });
  const roomIds = new Set(list('rooms').map(r => r && r.id));
  list('doors').forEach((d, i) => {
    reg(d && d.id, 'doors[' + i + ']'); if (!d) return;
    if (!roomIds.has(d.a)) errs.push('doors[' + i + ']: room "a" does not exist: ' + d.a);
    if (!roomIds.has(d.b)) errs.push('doors[' + i + ']: room "b" does not exist: ' + d.b);
    checkRules(d.rules, 'doors[' + i + '].rules', errs);
  });
  list('agents').forEach((a, i) => { reg(a && a.id, 'agents[' + i + ']'); });
  list('entities').forEach((e, i) => {
    reg(e && e.id, 'entities[' + i + ']'); if (!e) return;
    checkRules(e.rules, 'entities[' + i + '](' + e.id + ').rules', errs);
  });
  checkRules(s.rules, 'rules', errs);
  list('recipes').forEach((r, i) => {
    if (r && r.if) checkExpr(r.if, 'recipes[' + i + '].if', errs);
    if (r && r.do) checkEffects(r.do, 'recipes[' + i + '].do', errs);
  });
  const settings = (s.meta && typeof s.meta === 'object') ? s.meta : {};
  for (const q of Array.isArray(settings.forecasts) ? settings.forecasts : []) if (q && typeof q.outcome === 'string') checkExpr(q.outcome, 'forecast ' + (q.id != null ? q.id : '?'), errs);
  if (settings.meeting && Array.isArray(settings.meeting.rooms)) for (const id of settings.meeting.rooms) if (!roomIds.has(id)) errs.push('meeting.rooms: room does not exist ' + id);
  if (Array.isArray(settings.script)) settings.script.forEach((x, i) => { if (x) checkEffects(x.do, 'meta.script[' + i + '].do', errs); });
  return errs;
}


// ---------------- normalization ----------------
export function normRule(r, fallbackId) {
  return Object.assign({}, r, {
    id: r.id || fallbackId, on: r.on, if: r.if == null || r.if === '' ? null : r.if, do: r.do || [],
    once: !!r.once, every: r.every || 0, chance: r.chance == null ? null : r.chance, listen: !!r.listen,
    priority: r.priority || 0, enabled: r.enabled !== false, desc: r.desc || '', fires: r.fires || 0
  });
}

export function normRoom(r) {
  return {
    id: r.id, name: r.name || r.id, desc: r.desc || '', light: r.light == null ? 1 : Number(r.light),
    grid: Array.isArray(r.grid) ? r.grid : null, size: Array.isArray(r.size) ? r.size : null, hidden: !!r.hidden,
    tags: r.tags || [], props: Object.assign({}, r.props || {}), rules: (r.rules || []).map((x, i) => normRule(x, r.id + '_r' + i))
  };
}

export function normDoor(d) {
  return {
    id: d.id, a: d.a, b: d.b, name: d.name || null, desc: d.desc || '', state: d.state || 'open', hidden: !!d.hidden,
    key: d.key || null, props: Object.assign({}, d.props || {}), rules: (d.rules || []).map((x, i) => normRule(x, d.id + '_r' + i))
  };
}

export function normEntity(e) {
  return {
    id: e.id, name: e.name || e.id, desc: e.desc || '', room: e.holder ? null : (e.room || null), holder: e.holder || null,
    shape: e.shape || 'box', glyph: e.glyph || null, tags: e.tags || [], text: e.text == null ? null : String(e.text),
    props: Object.assign({}, e.props || {}), pos: e.pos || null, author: e.author || null,
    rules: (e.rules || []).map((x, i) => normRule(x, e.id + '_r' + i))
  };
}

export function controllerLabel(c) {
  if (!c) return 'bot';
  if (c.type === 'llm') return c.model || (c.provider || 'llm');
  return c.type || 'bot';
}

export function normAgent(a, meta, rooms) {
  const ag = {
    id: a.id, name: a.name || a.id, kind: 'agent', desc: a.desc || '',
    room: a.room && rooms[a.room] ? a.room : meta.spawn,
    shape: a.shape || 'octa', color: a.color || null, persona: a.persona || '', goal: a.goal || '',
    canAuthor: !!a.canAuthor, active: a.active !== false,
    controller: Object.assign({ type: 'bot' }, a.controller || {}),
    props: Object.assign({}, a.props || {}), tags: a.tags || [], rules: [],
    stats: Object.assign({ actions: 0, moves: 0, says: 0, born: meta.tick || 0, errors: 0 }, a.stats || {})
  };
  delete ag.controller.apiKey;
  ag.model = controllerLabel(ag.controller);
  return ag;
}

export function normMind(m) {
  return Object.assign({ notes: [], knowledge: { evidence: [], claims: [] }, visited: {}, met: {}, inspected: {}, history: [], inbox: [], lastThink: '', prevThink: '', lastPredict: '', lastResult: null, chat: [] }, clone(m) || {});
}

export function stateName(s) { return s === 'open' ? 'open' : s === 'closed' ? 'closed' : s === 'locked' ? 'locked' : s; }
