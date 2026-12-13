// src/engine/episode/episode.js
// Derived from the EN-10.3.1 single-file build.

import { ID_RE, RESERVED_IDS } from './../core/constants.js';
import { nameRenamer, rewriteModule, tokenRenamer, varRenamer } from './rewrite.js';
import { materialize } from './../experiment/params.js';
import { clone, hasOwn } from './../util/index.js';




// ---------------- house mode: episodes ----------------
// An episode is a protocol mounted inside a running world (normally the house). It is
// built from a protocol spec (the same object a lab run loads) plus an adapter that says
// where it goes and who plays which role. Everything the episode adds is tagged with its
// id, so the engine can switch it on, measure it inside its own tick window and switch it
// off again without touching the rest of the world.
//
//   armed   -> mounted, waiting for its trigger (tick, room entry, touch, condition, manual)
//   active  -> rules enabled, window open [t0, ...]
//   closed  -> window closed [t0, t1]; the state at t1 is captured for the metrics
//   expired -> the trigger never fired before the deadline (no metrics are reported)
//
// With no episodes in the world every hook below is a no-op, so lab runs are unchanged.

export const EP_TRIGGERS = ['at', 'enter', 'touch', 'when', 'manual'];

export const EP_GUARD_VERBS = ['take', 'use', 'open', 'close', 'lock', 'read', 'write', 'combine', 'give', 'drop'];

export const RESIDENT_LINES = ['Quiet in here today.', 'Have you been to the garden lately?', 'I keep losing track of the time.', 'The doors creak more than they used to.', 'Did you hear the bell earlier?', 'I like this room.', 'Someone left the lantern on again.', 'Long day.'];


// Builds the episode record (the protocol already rewritten) without touching the world.
// src = { key, spec, adapter } (the catalog's houseSource); opts override the adapter.
export function buildEpisode(E, src, opts = {}) {
  if (!src || !src.spec) throw new Error('buildEpisode: missing protocol spec');
  const ad = Object.assign({}, src.adapter || {}, opts);
  const w = E.w, n = Object.keys(w.episodes || {}).length;
  let ns = opts.id || ad.id || ('e' + (n + 1));
  while (w.episodes[ns]) ns = ns + 'x';
  if (!ID_RE.test(ns) || RESERVED_IDS.has(ns)) throw new Error('invalid episode id: ' + ns);
  // 1. choose the variant and resolve parameters exactly as a lab run would
  const raw = clone(src.spec); raw.meta = raw.meta || {};
  if (ad.variant) raw.meta.variant = ad.variant; else delete raw.meta.variant;
  if (ad.paramValues) raw.meta.paramValues = Object.assign({}, raw.meta.paramValues || {}, ad.paramValues);
  const s = materialize(raw); delete s.variants;
  // overrides declared by the adapter (house fixes) apply to the materialized spec, before renaming
  if (Array.isArray(ad.ruleOverrides)) for (const ov of ad.ruleOverrides) { const i = (s.rules || []).findIndex(r => r.id === ov.id); if (i >= 0) s.rules[i] = clone(ov); else (s.rules = s.rules || []).push(clone(ov)); }
  if (ad.metricsOverride) s.meta.metrics = clone(ad.metricsOverride);
  if (ad.varsExtra) s.vars = Object.assign({}, s.vars || {}, clone(ad.varsExtra));
  if (Array.isArray(ad.metricsExtra)) s.meta.metrics = (s.meta.metrics || []).concat(clone(ad.metricsExtra));
  if (Array.isArray(ad.scriptExtra)) s.meta.script = (s.meta.script || []).concat(clone(ad.scriptExtra));
  if (ad.agentGoals) for (const a of s.agents || []) if (hasOwn(ad.agentGoals, a.id)) a.goal = ad.agentGoals[a.id];
  const layout = ad.layout || ((s.rooms || []).length === 1 && !((s.rooms[0].light != null && Number(s.rooms[0].light) < 1)) ? 'merge' : 'wing');
  const anchor = ad.anchor || null;
  if ((layout === 'merge' || layout === 'wing') && (!anchor || !w.rooms[anchor])) throw new Error('episode ' + ns + ': anchor room does not exist: ' + anchor);
  if (layout === 'merge' && (s.rooms || []).length !== 1) throw new Error('episode ' + ns + ': merge layout needs exactly one protocol room');
  if (layout === 'house' && (s.rooms || []).length) throw new Error('episode ' + ns + ': house layout must not declare rooms (use house room ids)');
  // 2. roles: LLM agents of the protocol -> inhabitants; scripted extras -> residents
  const roles = Object.assign({}, ad.roles || {});
  const labAgents = s.agents || [];
  const llm = [], npcs = [];
  for (const a of labAgents) {
    const scripted = a.controller && a.controller.type === 'script';
    if (scripted) { npcs.push(a); continue; }
    if (!hasOwn(roles, a.id)) roles[a.id] = a.id;
    const to = roles[a.id];
    if (!w.agents[to]) throw new Error('episode ' + ns + ': role ' + a.id + ' is mapped to "' + to + '", which is not an inhabitant of this world');
    llm.push(a);
  }
  const mapped = llm.map(a => roles[a.id]);
  if (new Set(mapped).size !== mapped.length) throw new Error('episode ' + ns + ': two roles are mapped to the same inhabitant');
  // 3. id map: roles, residents, and every protocol id that would collide with the world
  const ids = {};
  for (const a of llm) ids[a.id] = roles[a.id];
  const taken = id => RESERVED_IDS.has(id) || !!E.get(id) || Object.values(ids).includes(id);
  for (const a of npcs) { const ex = w.agents[a.id]; if (RESERVED_IDS.has(a.id) || (ex && !(ex.props && ex.props.resident))) { let k = a.id + '_r'; while (taken(k)) k += 'r'; ids[a.id] = k; } }
  if (layout === 'merge') ids[s.rooms[0].id] = anchor;
  const fresh = (oid, suffix) => { if (!taken(oid)) return oid; let k = oid + '_' + suffix; let i = 2; while (taken(k)) k = oid + '_' + suffix + (i++); return k; };
  if (layout === 'wing') for (const r of s.rooms) { const k = fresh(r.id, ns); if (k !== r.id) ids[r.id] = k; }
  for (const d of s.doors || []) { const k = fresh(d.id, ns); if (k !== d.id) ids[d.id] = k; }
  for (const e of s.entities || []) { const k = fresh(e.id, ns); if (k !== e.id) ids[e.id] = k; }
  // 4. vars and rule ids are always namespaced (two episodes may both use "score")
  const globals = new Set(ad.globalVars || []);
  const varMap = {}; for (const k of Object.keys(s.vars || {})) if (!globals.has(k)) varMap[k] = ns + '__' + k;
  const rules = {};
  const collectRules = list => (list || []).forEach((r, i) => { if (r && r.id) rules[r.id] = ns + '__' + r.id; });
  collectRules(s.rules); (s.rooms || []).forEach(r => collectRules(r.rules)); (s.doors || []).forEach(d => collectRules(d.rules)); (s.entities || []).forEach(e => collectRules(e.rules));
  const names = {}, agentNames = {};
  for (const a of llm) { const h = w.agents[roles[a.id]]; const ln = a.name || String(a.id).toUpperCase(); if (ln !== h.name) names[ln] = h.name; agentNames[h.id] = h.name; }
  for (const a of npcs) if (ids[a.id]) agentNames[ids[a.id]] = a.name;
  // final ids, computed BEFORE the rewrite (rewriteModule renames the agent objects in place)
  const llmIds = llm.map(a => roles[a.id]);
  const npcIds = npcs.map(a => ids[a.id] || a.id);
  const subjects = (ad.subjects || llm.slice(0, 1).map(a => a.id)).map(x => roles[x] || ids[x] || x);
  const R = { ids, varMap, rules, agentNames, tok: tokenRenamer(ids), vars: varRenamer(varMap), names: nameRenamer(names) };
  rewriteModule(s, R);
  // 5. rule ids that had no id get one in the namespace too
  const tagRules = (list, prefix) => (list || []).forEach((r, i) => { if (!r.id) r.id = ns + '__' + prefix + i; r.episode = ns; });
  // 6. who may trigger the module's rules
  const actorList = [...llmIds, ...npcIds];
  // The guard is a declaration of the episode, not a rule of the engine: without rolesOnly: true
  // every inhabitant may trigger the module's rules. The shipped adapters declare it.
  const rolesOnly = ad.rolesOnly === true;
  const guardVerbs = Array.isArray(ad.guardVerbs) ? ad.guardVerbs.map(String) : EP_GUARD_VERBS;
  const guardIf = '(actor == null || actor.id in [' + actorList.map(x => JSON.stringify(x)).join(', ') + '])';
  const guardRule = list => (list || []).forEach(r => { if (!rolesOnly) return; const ons = [].concat(r.on || []); if (ons.length === 1 && ons[0] === 'tick') return; r.if = r.if == null || r.if === '' ? guardIf : guardIf + ' && (' + r.if + ')'; });
  const roomList = s.rooms || [];
  let entryRoom = null;
  if (layout === 'wing') {
    const subj = (s.agents || []).find(a => a.id === subjects[0]) || (s.agents || [])[0];
    entryRoom = (subj && subj.room) || roomList[0].id;
  }
  const rec = {
    id: ns, key: src.key || (s.meta && s.meta.lab) || null, title: ad.title || (s.meta && s.meta.name) || ns,
    protocol: Object.assign({}, (s.meta && s.meta.protocol) || {}, ad.card || {}),
    category: ad.category || null, variant: ad.variant || null, variantName: (s.meta && s.meta.variantName) || null,
    status: 'armed', mounted_at: w.meta.tick, layout, anchor, presence: ad.presence || 'hidden', rolesOnly,
    trigger: clone(ad.trigger || (layout === 'merge' ? { enter: anchor } : { at: 1 })), deadline: ad.deadline != null ? Number(ad.deadline) : (!ad.trigger && layout === 'merge' ? 30 : null),
    fallback: ad.fallback === undefined ? (layout === 'merge' ? 'bring' : null) : (ad.fallback || null), ticks: Number(ad.ticks || (s.meta && s.meta.ticks) || 40),
    goalMode: ad.goalMode || 'append', gateMode: ad.gate === false ? false : true, bring: ad.bring != null ? !!ad.bring : layout !== 'merge',
    roles, agents: llmIds, npcs: npcIds, subjects,
    rooms: layout === 'merge' ? [anchor] : layout === 'wing' ? roomList.map(r => r.id) : (ad.rooms || []).slice(),
    wing: layout === 'wing' ? roomList.map(r => r.id) : [], gate: null, entry: entryRoom,
    entities: (s.entities || []).map(e => e.id), doors: (s.doors || []).map(d => d.id), rules: [], recipes: [],
    vars: Object.keys(s.vars || {}),
    meta: {
      verbs: (s.meta && s.meta.verbs) || null, forecasts: (s.meta && Array.isArray(s.meta.forecasts) ? s.meta.forecasts : []).map(q => Object.assign({}, q, { agents: llmIds })),
      clues: [], channels: (s.meta && s.meta.channels) || null,
      meeting: s.meta && s.meta.meeting ? Object.assign({}, s.meta.meeting, { agents: llmIds }) : null,
      focal: s.meta && s.meta.focal ? Object.assign({ agents: llmIds }, s.meta.focal) : null,
      joint_effect_var: (s.meta && s.meta.joint_effect_var) || null,
      truth: (s.meta && s.meta.truth) || [], beliefs: (s.meta && s.meta.beliefs) || [], metrics: (s.meta && s.meta.metrics) || [],
      restoreDoors: (s.meta && s.meta.restoreDoors) || [], script: (s.meta && s.meta.script) || [], onClose: (s.meta && s.meta.onClose) || [],
      aging: (s.meta && s.meta.aging) || null, paramsResolved: (s.meta && s.meta.paramsResolved) || null
    },
    goals: {}, briefings: {}, starts: {}, saved: { goals: {} }, scriptFired: [], t0: null, t1: null, started_by: null,
    pending: null, closed_reason: null, end_text: null, capture: null, residents: [],
    concealed: { entities: [], rooms: [], doors: [] }
  };
  // clues: protocol clues for the roles; the room description of a merged room becomes a clue
  const clueList = [];
  for (const c of (s.meta && Array.isArray(s.meta.clues) ? s.meta.clues : [])) { if (c.enabled === false) continue; const targets = c.agent ? [c.agent] : llmIds; for (const aid of targets) clueList.push({ agent: aid, room: c.room || null, text: c.text, from: c.from || null, until: c.until || null }); }
  if (layout === 'merge' && roomList[0].desc) for (const aid of llmIds) clueList.push({ agent: aid, room: anchor, text: roomList[0].desc, roomDesc: true });
  // the protocol's lore line (system prompt in a lab run) becomes a clue where the protocol happens
  if (s.meta && s.meta.lore && layout !== 'house') for (const aid of llmIds) clueList.push({ agent: aid, room: layout === 'merge' ? anchor : null, rooms: layout === 'wing' ? roomList.map(r => r.id) : null, text: R.names(s.meta.lore), lore: true });
  rec.meta.clues = clueList;
  for (const a of llm) {
    const h = a.id; // already rewritten to the inhabitant's id
    rec.goals[h] = a.goal || '';
    rec.starts[h] = layout === 'merge' ? anchor : (a.room || entryRoom || null);
    const mind = s.minds && s.minds[h];
    if (mind && Array.isArray(mind.notes)) rec.briefings[h] = mind.notes.map(x => ({ text: x.text, src: x.src || 'briefing' }));
  }
  for (const a of npcs) { const rid = a.id; rec.starts[rid] = layout === 'merge' ? anchor : (a.room || entryRoom); }
  // pieces to mount
  const pieces = { rooms: [], doors: [], entities: [], rules: [], roomRules: [], recipes: [], residents: [], vars: s.vars || {} };
  for (const r of roomList) {
    tagRules(r.rules, 'room'); guardRule(r.rules);
    if (layout === 'merge') pieces.roomRules.push(...(r.rules || []));
    else pieces.rooms.push(r);
  }
  for (const d of s.doors || []) { tagRules(d.rules, 'door'); guardRule(d.rules); pieces.doors.push(d); }
  for (const e of s.entities || []) {
    tagRules(e.rules, e.id + '_r'); guardRule(e.rules);
    if (rolesOnly) (e.rules = e.rules || []).push({ id: ns + '__guard_' + e.id, on: guardVerbs.map(v => 'before:' + v), if: 'actor != null && !(actor.id in [' + actorList.map(x => JSON.stringify(x)).join(', ') + '])', do: [{ cancel: 'It does not respond to you.' }], episode: ns, guard: true });
    pieces.entities.push(e);
  }
  tagRules(s.rules, 'rule'); guardRule(s.rules); pieces.rules = s.rules || [];
  (s.recipes || []).forEach((rc, i) => { rc.id = ns + '__recipe' + i; rc.episode = ns; pieces.recipes.push(rc); });
  for (const a of npcs) pieces.residents.push(Object.assign({}, a, { room: rec.starts[a.id] }));
  rec.globalVars = [...globals];
  // the window may relocate a wing next to the house plan
  if (layout === 'wing') {
    let maxX = -Infinity, minY = Infinity;
    for (const r of Object.values(w.rooms)) if (Array.isArray(r.grid)) { maxX = Math.max(maxX, r.grid[0]); minY = Math.min(minY, r.grid[1]); }
    let lmin = Infinity, lminY = Infinity; for (const r of roomList) if (Array.isArray(r.grid)) { lmin = Math.min(lmin, r.grid[0]); lminY = Math.min(lminY, r.grid[1]); }
    const offX = (isFinite(maxX) ? maxX + 2 : 0) - (isFinite(lmin) ? lmin : 0), offY = (isFinite(minY) ? Math.max(0, minY) : 0) - (isFinite(lminY) ? lminY : 0);
    for (const r of pieces.rooms) r.grid = Array.isArray(r.grid) ? [r.grid[0] + offX, r.grid[1] + offY] : null;
  }
  return { rec, pieces };
}
