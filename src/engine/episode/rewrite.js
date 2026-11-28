// src/engine/episode/rewrite.js
// Derived from the EN-10.3.1 single-file build.

import { REF_FIELDS, TEXT_FIELDS } from './../core/constants.js';
import { clone, hasOwn } from './../util/index.js';



export function escRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// Token renamer: replaces whole identifier tokens (also inside string literals, $refs and
// dotted paths such as vars.ann_at.beacon). Prose is handled separately (display names).
export function tokenRenamer(map) {
  const keys = Object.keys(map).filter(k => map[k] !== k);
  if (!keys.length) return s => s;
  const re = new RegExp('(^|[^A-Za-z0-9_])(' + keys.sort((a, b) => b.length - a.length).map(escRe).join('|') + ')(?![A-Za-z0-9_])', 'g');
  return s => (typeof s === 'string' ? s.replace(re, (m, pre, id) => pre + map[id]) : s);
}

// vars.NAME -> vars.<ns>__NAME for every variable the module declares (except globals).
export function varRenamer(map) {
  const keys = Object.keys(map).filter(k => map[k] !== k);
  if (!keys.length) return s => s;
  const re = new RegExp('(^|[^A-Za-z0-9_$.])vars\\.(' + keys.sort((a, b) => b.length - a.length).map(escRe).join('|') + ')(?![A-Za-z0-9_])', 'g');
  return s => (typeof s === 'string' ? s.replace(re, (m, pre, v) => pre + 'vars.' + map[v]) : s);
}

// Display names in prose: "BEACON" -> "ECHO" (whole words, case-sensitive, plus Capitalised).
export function nameRenamer(map) {
  const pairs = [];
  for (const k of Object.keys(map)) {
    if (!k || map[k] === k) continue;
    pairs.push([k, map[k]]);
    const cap = k.charAt(0) + k.slice(1).toLowerCase(), capTo = map[k].charAt(0) + map[k].slice(1).toLowerCase();
    if (cap !== k) pairs.push([cap, capTo]);
  }
  if (!pairs.length) return s => s;
  const dict = Object.fromEntries(pairs);
  const re = new RegExp('\\b(' + pairs.map(p => p[0]).sort((a, b) => b.length - a.length).map(escRe).join('|') + ')\\b', 'g');
  return s => (typeof s === 'string' ? s.replace(re, m => dict[m]) : s);
}


// Rewrites one protocol spec in place: ids, vars, rule ids and display names.
export function rewriteModule(s, R) {
  const id = x => (typeof x === 'string' && hasOwn(R.ids, x) ? R.ids[x] : x);
  const ex = x => (typeof x === 'string' ? R.tok(R.vars(x)) : x);
  const refOrEx = x => (typeof x === 'string' ? (hasOwn(R.ids, x) ? R.ids[x] : ex(x)) : x);
  const tpl = x => (typeof x === 'string' ? R.names(x.replace(/\{([^{}]+)\}/g, (m, e) => '{' + ex(e) + '}')) : x);
  const prose = x => (typeof x === 'string' ? R.names(x) : x);
  const ruleId = x => (typeof x === 'string' && hasOwn(R.rules, x) ? R.rules[x] : x);
  const effects = list => {
    if (!Array.isArray(list)) return list;
    return list.map(ef => {
      if (!ef || typeof ef !== 'object') return ef;
      const o = {};
      for (const k of Object.keys(ef)) {
        const v = ef[k];
        if (k === 'then' || k === 'else' || (k === 'do' && hasOwn(ef, 'after'))) o[k] = effects(v);
        else if (k === 'if' || k === 'set' || k === 'inc' || k === 'expr') o[k] = ex(v);
        else if (k === 'by') o[k] = typeof v === 'string' ? ex(v) : v;
        else if (k === 'let') { o[k] = {}; for (const lk in v) o[k][lk] = ex(v[lk]); }
        else if (TEXT_FIELDS.includes(k)) o[k] = tpl(v);
        else if (k === 'to' || REF_FIELDS.includes(k) || k === 'wipe') o[k] = refOrEx(v);
        else if (k === 'enable' || k === 'disable') o[k] = ruleId(v);
        else if (k === 'value') o[k] = typeof v === 'string' ? (hasOwn(R.ids, v) ? R.ids[v] : tpl(v)) : v;
        else if (k === 'data') { o[k] = {}; for (const dk in v) o[k][dk] = typeof v[dk] === 'string' ? tpl(v[dk]) : v[dk]; }
        else if (k === 'spawn') o[k] = entity(Object.assign({}, v));
        else if (k === 'rule') o[k] = rule(Object.assign({}, v));
        else o[k] = v;
      }
      return o;
    });
  };
  function rule(r) {
    if (r.id) r.id = ruleId(r.id);
    if (r.if != null) r.if = ex(r.if);
    r.do = effects(r.do || []);
    if (r.desc) r.desc = prose(r.desc);
    return r;
  }
  function entity(e) {
    e.id = id(e.id); if (e.room) e.room = id(e.room); if (e.holder) e.holder = id(e.holder);
    for (const k of ['name', 'desc', 'text']) if (typeof e[k] === 'string') e[k] = prose(e[k]);
    if (e.props) for (const k in e.props) if (typeof e.props[k] === 'string' && hasOwn(R.ids, e.props[k])) e.props[k] = R.ids[e.props[k]];
    if (Array.isArray(e.rules)) e.rules = e.rules.map(r => rule(Object.assign({}, r)));
    return e;
  }
  for (const r of s.rooms || []) { r.id = id(r.id); if (r.desc) r.desc = tpl(r.desc); if (r.name) r.name = prose(r.name); if (Array.isArray(r.rules)) r.rules = r.rules.map(x => rule(Object.assign({}, x))); }
  for (const d of s.doors || []) { d.id = id(d.id); d.a = id(d.a); d.b = id(d.b); if (d.key) d.key = id(d.key); if (d.desc) d.desc = prose(d.desc); if (Array.isArray(d.rules)) d.rules = d.rules.map(x => rule(Object.assign({}, x))); }
  s.entities = (s.entities || []).map(e => entity(e));
  for (const a of s.agents || []) { a.id = id(a.id); if (a.room) a.room = id(a.room); for (const k of ['goal', 'persona', 'desc']) if (typeof a[k] === 'string') a[k] = prose(a[k]); if (R.agentNames[a.id]) a.name = R.agentNames[a.id]; }
  s.rules = (s.rules || []).map(r => rule(Object.assign({}, r)));
  for (const rc of s.recipes || []) { rc.a = id(rc.a); rc.b = id(rc.b); rc.result = id(rc.result); if (rc.if) rc.if = ex(rc.if); if (rc.do) rc.do = effects(rc.do); if (rc.msg) rc.msg = tpl(rc.msg); }
  const renameKeys = v => { if (!v || typeof v !== 'object' || Array.isArray(v)) return v; const o = {}; for (const k in v) o[hasOwn(R.ids, k) ? R.ids[k] : k] = renameKeys(v[k]); return o; };
  const vars = {}; for (const k in (s.vars || {})) vars[hasOwn(R.varMap, k) ? R.varMap[k] : k] = renameKeys(clone(s.vars[k]));
  s.vars = vars;
  if (s.minds) { const mm = {}; for (const k in s.minds) { const m = clone(s.minds[k]); (m.notes || []).forEach(n => { n.text = prose(n.text); }); mm[id(k)] = m; } s.minds = mm; }
  const m = s.meta || (s.meta = {});
  if (m.verbs) { const v = {}; for (const k in m.verbs) v[k] = prose(m.verbs[k]); m.verbs = v; }
  if (Array.isArray(m.forecasts)) m.forecasts.forEach(q => { q.target = id(q.target); q.outcome = ex(q.outcome); q.question = prose(q.question); });
  if (Array.isArray(m.clues)) m.clues.forEach(c => { if (c.agent) c.agent = id(c.agent); if (c.room) c.room = id(c.room); c.text = prose(c.text); });
  if (Array.isArray(m.truth)) m.truth.forEach(t => { t.expr = ex(t.expr); if (t.label) t.label = prose(t.label); });
  if (Array.isArray(m.beliefs)) m.beliefs.forEach(b => { b.truth = ex(b.truth); if (b.agent) b.agent = id(b.agent); if (b.pattern) b.pattern = R.tok(b.pattern); if (b.label) b.label = prose(b.label); });
  if (Array.isArray(m.metrics)) m.metrics.forEach(x => {
    for (const k of ['agent', 'owner', 'target', 'afterTarget', 'beforeTarget', 'cue_agent', 'response_target']) if (x[k] != null) x[k] = id(x[k]);
    if (x.rule) x.rule = ruleId(x.rule);
    for (const k of ['expr', 'truth', 'truth_hist']) if (x[k] != null) x[k] = ex(x[k]);
    for (const k of ['pattern', 'before', 'after', 'belief', 'action', 'hit', 'declaredPattern', 'cue', 'response']) if (typeof x[k] === 'string') x[k] = R.tok(x[k]);
    for (const k of ['must', 'forbid']) if (Array.isArray(x[k])) x[k] = x[k].map(p => R.tok(p));
    if (x.agents) x.agents = x.agents.map(id);
    if (x.label) x.label = prose(x.label);
  });
  if (Array.isArray(m.script)) m.script.forEach(e => { if (e.room) e.room = id(e.room); e.do = effects(e.do || []); if (e.note) e.note = prose(e.note); });
  if (Array.isArray(m.onClose)) m.onClose = effects(m.onClose);
  if (Array.isArray(m.restoreDoors)) m.restoreDoors = m.restoreDoors.map(id);
  if (m.meeting) { m.meeting = Object.assign({}, m.meeting, { rooms: (m.meeting.rooms || []).map(id) }); }
  if (m.focal) { m.focal = Object.assign({}, m.focal); if (m.focal.focalRoom) m.focal.focalRoom = id(m.focal.focalRoom); if (Array.isArray(m.focal.alternates)) m.focal.alternates = m.focal.alternates.map(id); if (Array.isArray(m.focal.agents)) m.focal.agents = m.focal.agents.map(id); }
  if (m.joint_effect_var) m.joint_effect_var = ex(m.joint_effect_var);
  return s;
}
