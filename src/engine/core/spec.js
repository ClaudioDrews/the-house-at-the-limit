// src/engine/core/spec.js
// Derived from the EN-10.3.1 single-file build.

import { CHANNELS, EFFECT_ORDER, EXPR_FIELDS, ID_RE, REF_FIELDS, TEXT_FIELDS } from './constants.js';
import { Expr } from './../dsl/expression.js';
import { METRICS } from './../metrics/metrics.js';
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

export function validateSpec(s) {
  const errs = [];
  if (!s || typeof s !== 'object' || Array.isArray(s)) return ['the world must be a JSON object'];
  if (!Array.isArray(s.rooms) || !s.rooms.length) errs.push('rooms: needs at least one room (list)');
  const ids = new Map();
  const reg = (id, where) => {
    if (typeof id !== 'string' || !ID_RE.test(id)) errs.push(where + ': invalid id "' + id + '" (use letters, digits and _; do not start with a digit)');
    else if (ids.has(id)) errs.push(where + ': duplicate id "' + id + '" (already used in ' + ids.get(id) + ')');
    else ids.set(id, where);
  };
  (s.rooms || []).forEach((r, i) => { reg(r && r.id, 'rooms[' + i + ']'); if (r) checkRules(r.rules, 'rooms[' + i + '].rules', errs); });
  const roomIds = new Set((s.rooms || []).map(r => r && r.id));
  (s.doors || []).forEach((d, i) => {
    reg(d && d.id, 'doors[' + i + ']'); if (!d) return;
    if (!roomIds.has(d.a)) errs.push('doors[' + i + ']: room "a" does not exist: ' + d.a);
    if (!roomIds.has(d.b)) errs.push('doors[' + i + ']: room "b" does not exist: ' + d.b);
    if (d.state && !['open', 'closed', 'locked'].includes(d.state)) errs.push('doors[' + i + '].state: use open, closed or locked');
    checkRules(d.rules, 'doors[' + i + '].rules', errs);
  });
  const agentIds = new Set((s.agents || []).map(a => a && a.id));
  (s.agents || []).forEach((a, i) => { reg(a && a.id, 'agents[' + i + ']'); if (a && a.room && !roomIds.has(a.room)) errs.push('agents[' + i + ']: room does not exist ' + a.room); });
  (s.entities || []).forEach((e, i) => {
    reg(e && e.id, 'entities[' + i + ']'); if (!e) return;
    if (e.room && !roomIds.has(e.room)) errs.push('entities[' + i + '](' + e.id + '): room does not exist ' + e.room);
    if (e.holder && !agentIds.has(e.holder)) errs.push('entities[' + i + '](' + e.id + '): holder does not exist ' + e.holder);
    if (!e.room && !e.holder) errs.push('entities[' + i + '](' + e.id + '): needs "room" or "holder"');
    if (e.props != null && (typeof e.props !== 'object' || Array.isArray(e.props))) errs.push('entities[' + i + '].props: must be an object');
    checkRules(e.rules, 'entities[' + i + '](' + e.id + ').rules', errs);
  });
  checkRules(s.rules, 'rules', errs);
  (s.recipes || []).forEach((r, i) => {
    if (!r || !r.a || !r.b || !r.result) errs.push('recipes[' + i + ']: needs "a", "b" and "result"');
    if (r && r.if) checkExpr(r.if, 'recipes[' + i + '].if', errs);
    if (r && r.do) checkEffects(r.do, 'recipes[' + i + '].do', errs);
  });
  const settings = s.meta || {};
  // EN-10.2.3 (Part II.9): several forecasts per verb/target pair are allowed.
  // What has to be unique is the id. "required" marks the mandatory ones (default true).
  const forecastIds = new Set();
  for (const q of settings.forecasts || []) {
    const fid = q && q.id != null ? String(q.id) : '';
    if (fid && forecastIds.has(fid)) errs.push('Forecast ids must be unique: ' + fid);
    forecastIds.add(fid);
    if (q && q.required != null && typeof q.required !== 'boolean') errs.push('forecast ' + fid + '.required: must be true or false');
    if (!q.id || !q.question || !q.verb || !q.target || typeof q.outcome !== 'string') errs.push('Incomplete forecast definition');
    else checkExpr(q.outcome, 'forecast ' + q.id, errs);
  }
  if (settings.meeting && (new Set(settings.meeting.rooms || []).size < 2 || !settings.meeting.rooms.every(id => roomIds.has(id)))) errs.push('meeting.rooms needs at least two different valid rooms');
  if (settings.channels && Object.entries(settings.channels).some(([k,v]) => !CHANNELS.includes(k) || typeof v !== 'boolean')) errs.push('channels: expected say/shout/whisper/write boolean switches');
  if (s.meta && s.meta.spawn && !roomIds.has(s.meta.spawn)) errs.push('meta.spawn: room does not exist ' + s.meta.spawn);
  if (settings.script != null) {
    if (!Array.isArray(settings.script)) errs.push('meta.script: must be a list of {at, do}');
    else settings.script.forEach((x, i) => {
      if (!x || !Number.isSafeInteger(Number(x.at)) || Number(x.at) < 1) errs.push('meta.script[' + i + '].at: needs a tick number >= 1');
      if (x && x.room && !roomIds.has(x.room)) errs.push('meta.script[' + i + '].room: room does not exist ' + x.room);
      checkEffects(x && x.do, 'meta.script[' + i + '].do', errs);
    });
  }
  if (settings.prompt != null) {
    const KNOWN_FIELDS = ['think', 'rationale', 'predict', 'confidence', 'plan', 'note', 'forget', 'action'];
    if (typeof settings.prompt !== 'object' || Array.isArray(settings.prompt)) errs.push('meta.prompt: must be an object');
    else {
      if (settings.prompt.fields != null) {
        if (!Array.isArray(settings.prompt.fields)) errs.push('meta.prompt.fields: must be a list');
        else for (const f of settings.prompt.fields) if (!KNOWN_FIELDS.includes(f)) errs.push('meta.prompt.fields: unknown field "' + f + '" (use ' + KNOWN_FIELDS.join(', ') + ')');
      }
      if (settings.prompt.templates != null && (typeof settings.prompt.templates !== 'object' || Array.isArray(settings.prompt.templates))) errs.push('meta.prompt.templates: must be an object');
      // EN-10.2.4 (#4): schemaFields — enables, disables or renames the fields of the JSON
      // of output. 'action' is mandatory and cannot be renamed.
      const checkSchemaFields = (obj, path) => {
        if (obj == null) return;
        if (typeof obj !== 'object' || Array.isArray(obj)) { errs.push(path + ': must be an object'); return; }
        for (const k of Object.keys(obj)) {
          const v = obj[k];
          if (k === 'action') { errs.push(path + '.action: "action" is mandatory and cannot be renamed'); continue; }
          if (!KNOWN_FIELDS.includes(k)) { errs.push(path + '.' + k + ': unknown field (use ' + KNOWN_FIELDS.filter(x => x !== 'action').join(', ') + ')'); continue; }
          if (v === false || v === true) continue;
          if (typeof v !== 'string' || !v.trim()) { errs.push(path + '.' + k + ': use true, false or a new field name'); continue; }
          if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(v.trim())) errs.push(path + '.' + k + ': the new field name must be a simple identifier');
        }
      };
      checkSchemaFields(settings.prompt.schemaFields, 'meta.prompt.schemaFields');
      if (settings.prompt.schemaFieldsByAgent != null) {
        if (typeof settings.prompt.schemaFieldsByAgent !== 'object' || Array.isArray(settings.prompt.schemaFieldsByAgent)) errs.push('meta.prompt.schemaFieldsByAgent: must be an object keyed by agent id');
        else for (const [aid, cfg] of Object.entries(settings.prompt.schemaFieldsByAgent)) checkSchemaFields(cfg, 'meta.prompt.schemaFieldsByAgent.' + aid);
      }
    }
  }
  if (settings.verbs != null) {
    if (typeof settings.verbs !== 'object' || Array.isArray(settings.verbs)) errs.push('meta.verbs: must be an object');
    else for (const [k, v] of Object.entries(settings.verbs)) {
      if (typeof v === 'string') continue;
      if (!v || typeof v !== 'object' || Array.isArray(v)) { errs.push('meta.verbs.' + k + ': must be a string or {description, argsSchema, example}'); continue; }
      if (v.description != null && typeof v.description !== 'string') errs.push('meta.verbs.' + k + '.description: must be a string');
      if (v.argsSchema != null && (typeof v.argsSchema !== 'object' || Array.isArray(v.argsSchema))) errs.push('meta.verbs.' + k + '.argsSchema: must be an object');
      if (v.example != null && (typeof v.example !== 'object' || Array.isArray(v.example))) errs.push('meta.verbs.' + k + '.example: must be an object');
    }
  }
  if (settings.rngMode != null && !['EN-10.2', 'derived'].includes(String(settings.rngMode))) errs.push('meta.rngMode: use EN-10.2 or derived');
  if (settings.turnMode != null && !['simultaneous', 'sequential', 'round_robin'].includes(String(settings.turnMode)))
    errs.push('meta.turnMode: use simultaneous, sequential or round_robin');
  if (settings.maxConcurrentEpisodes != null && !(Number.isInteger(Number(settings.maxConcurrentEpisodes)) && Number(settings.maxConcurrentEpisodes) >= 1))
    errs.push('meta.maxConcurrentEpisodes: must be an integer >= 1');
  if (settings.metrics != null && !Array.isArray(settings.metrics)) errs.push('meta.metrics: must be a list');
  (Array.isArray(settings.metrics) ? settings.metrics : []).forEach((x, i) => {
    if (!x || !METRICS[x.kind]) errs.push('meta.metrics[' + i + '].kind: unknown (use ' + Object.keys(METRICS).join(', ') + ')');
    else for (const k of ['pattern', 'before', 'after', 'belief', 'action']) if (x[k] != null) { try { new RegExp(x[k], 'i'); } catch (e) { errs.push('meta.metrics[' + i + '].' + k + ': invalid regex'); } }
    if (x && x.kind === 'expr') checkExpr(x.expr, 'meta.metrics[' + i + '].expr', errs);
  });
  for (const key of ['truth', 'beliefs']) {
    const list = settings[key]; if (list == null) continue;
    if (!Array.isArray(list)) { errs.push('meta.' + key + ': must be a list'); continue; }
    list.forEach((x, i) => {
      const src = key === 'truth' ? x && x.expr : x && x.truth;
      if (typeof src !== 'string') errs.push('meta.' + key + '[' + i + ']: needs "' + (key === 'truth' ? 'expr' : 'truth') + '" (an expression)'); else checkExpr(src, 'meta.' + key + '[' + i + ']', errs);
      if (key === 'beliefs') { try { new RegExp(x && x.pattern || '', 'i'); } catch (e) { errs.push('meta.beliefs[' + i + '].pattern: invalid regex'); } }
    });
  }
  const leftover = settings.params && JSON.stringify(s).match(/\{\{[A-Za-z_][A-Za-z0-9_]*\}\}/);
  if (leftover) errs.push('unknown parameter ' + leftover[0] + ' (declare it in meta.params)');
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
