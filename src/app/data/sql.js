// src/app/data/sql.js
// Derived from the EN-10.3.1 single-file build.

import { HL } from './../api.js';


// EN-10.2.4 (#15): a line-by-line diff between two blocks (agents or turns).
export function diffLines(a, b) {
  const A = String(a == null ? '' : a).split('\n'), B = String(b == null ? '' : b).split('\n');
  const out = []; const n = Math.max(A.length, B.length);
  for (let i = 0; i < n; i++) out.push({ t: A[i] === B[i] ? 'same' : 'diff', a: A[i] == null ? '' : A[i], b: B[i] == null ? '' : B[i] });
  return out;
}


export function buildSQL(E, app) {
  const q = v => { if (v == null) return 'NULL'; if (typeof v === 'number') return isFinite(v) ? String(v) : 'NULL'; if (typeof v === 'boolean') return v ? '1' : '0'; if (typeof v === 'object') v = JSON.stringify(v); return "'" + String(v).replace(/'/g, "''") + "'"; };
  const out = ['-- THE HOUSE AT THE LIMIT — SQLite export (' + E.runId + ')', 'BEGIN TRANSACTION;'];
  const ins = (t, cols, rows) => { for (const r of rows) out.push(`INSERT INTO ${t} (${cols.join(',')}) VALUES (${cols.map(c => q(r[c])).join(',')});`); };
  out.push('CREATE TABLE run (run_id TEXT PRIMARY KEY, world_name TEXT, seed INTEGER, started_at TEXT, exported_at TEXT, final_tick INTEGER, initial_spec TEXT, final_state TEXT, manifest_hash TEXT, run_manifest TEXT);');
  out.push('CREATE TABLE agents (id TEXT PRIMARY KEY, name TEXT, controller TEXT, provider TEXT, model TEXT, goal TEXT, persona TEXT, can_author INTEGER, actions INTEGER, moves INTEGER, says INTEGER, errors INTEGER, notes_final TEXT, rooms_known TEXT);');
  out.push('CREATE TABLE events (seq INTEGER PRIMARY KEY, tick INTEGER, type TEXT, actor TEXT, target TEXT, room TEXT, verb TEXT, status TEXT, rule TEXT, text TEXT, data_json TEXT);');
  out.push('CREATE TABLE decisions (id INTEGER PRIMARY KEY, tick INTEGER, agent TEXT, controller TEXT, model TEXT, turn_order INTEGER, room TEXT, verb TEXT, status TEXT, confidence REAL, think TEXT, predict TEXT, plan TEXT, note TEXT, action_json TEXT, raw_action_json TEXT, normalized_action_json TEXT, resolved_target TEXT, result TEXT, joint INTEGER, error TEXT, latency_ms INTEGER, llm_call INTEGER);');
  out.push('CREATE TABLE observations (tick INTEGER, agent TEXT, room TEXT, lit INTEGER, obs_json TEXT);');
  out.push('CREATE TABLE llm_calls (id INTEGER PRIMARY KEY, tick INTEGER, agent TEXT, provider TEXT, model TEXT, system_hash TEXT, user_prompt TEXT, history_turns INTEGER, response TEXT, parse_ok INTEGER, latency_ms INTEGER, tokens_in INTEGER, tokens_out INTEGER, error TEXT, requested_model TEXT, requested_max_tokens INTEGER, requested_reasoning TEXT, requested_provider_sort TEXT, requested_api_seed INTEGER, finish_reason TEXT, effective_provider TEXT, response_truncated INTEGER, cost REAL, reasoning_trace TEXT, architecture TEXT, role TEXT, effective_model TEXT);');
  out.push('CREATE TABLE prompts (hash TEXT PRIMARY KEY, text TEXT);');
  out.push('CREATE TABLE memory_ops (tick INTEGER, agent TEXT, op TEXT, src TEXT, text TEXT);');
  ins('run', ['run_id', 'world_name', 'seed', 'started_at', 'exported_at', 'final_tick', 'initial_spec', 'final_state', 'manifest_hash', 'run_manifest'], [{ run_id: E.runId, world_name: E.w.meta.name, seed: E.w.meta.seed, started_at: E.startedAt, exported_at: new Date().toISOString(), final_tick: E.w.meta.tick, initial_spec: E.initialSpec, final_state: E.snapshot(true), manifest_hash: E.manifestHash || null, run_manifest: E.runManifest ? JSON.stringify(E.runManifest) : null }]);
  ins('agents', ['id', 'name', 'controller', 'provider', 'model', 'goal', 'persona', 'can_author', 'actions', 'moves', 'says', 'errors', 'notes_final', 'rooms_known'], Object.values(E.w.agents).map(a => ({ id: a.id, name: a.name, controller: a.controller.type, provider: a.controller.provider || null, model: a.model, goal: a.goal, persona: a.persona, can_author: a.canAuthor, actions: a.stats.actions, moves: a.stats.moves, says: a.stats.says, errors: a.stats.errors, notes_final: E.mind(a.id).notes, rooms_known: Object.keys(E.mind(a.id).visited) })));
  const core = new Set(['seq', 'tick', 'type', 'actor', 'target', 'room', 'verb', 'status', 'rule', 'text']);
  ins('events', ['seq', 'tick', 'type', 'actor', 'target', 'room', 'verb', 'status', 'rule', 'text', 'data_json'], E.log.events.map(e => { const extra = {}; for (const k in e) if (!core.has(k)) extra[k] = e[k]; return Object.assign({}, e, { data_json: Object.keys(extra).length ? extra : null }); }));
  ins('decisions', ['id', 'tick', 'agent', 'controller', 'model', 'turn_order', 'room', 'verb', 'status', 'confidence', 'think', 'predict', 'plan', 'note', 'action_json', 'raw_action_json', 'normalized_action_json', 'resolved_target', 'result', 'joint', 'error', 'latency_ms', 'llm_call'], E.log.decisions.map(d => Object.assign({}, d, { turn_order: d.order, action_json: d.action, raw_action_json: d.raw_action, normalized_action_json: d.normalized_action, joint: d.joint ? 1 : 0 })));
  ins('observations', ['tick', 'agent', 'room', 'lit', 'obs_json'], E.log.observations.map(o => ({ tick: o.tick, agent: o.agent, room: o.obs.room.id, lit: o.obs.room.lit, obs_json: o.obs })));
  ins('llm_calls', ['id', 'tick', 'agent', 'provider', 'model', 'system_hash', 'user_prompt', 'history_turns', 'response', 'parse_ok', 'latency_ms', 'tokens_in', 'tokens_out', 'error', 'requested_model', 'requested_max_tokens', 'requested_reasoning', 'requested_provider_sort', 'requested_api_seed', 'finish_reason', 'effective_provider', 'response_truncated', 'cost', 'reasoning_trace', 'architecture', 'role', 'effective_model'], E.log.llm.map(c => Object.assign({}, c, { user_prompt: c.user, requested_reasoning: c.requested_reasoning ? JSON.stringify(c.requested_reasoning) : null, response_truncated: c.response_truncated ? 1 : 0, reasoning_trace: c.reasoning_trace ? JSON.stringify(c.reasoning_trace) : null, cost: c.cost == null ? null : c.cost })));
  ins('prompts', ['hash', 'text'], Object.entries(E.log.prompts).map(([hash, text]) => ({ hash, text })));
  ins('memory_ops', ['tick', 'agent', 'op', 'src', 'text'], E.log.memory);
  out.push('CREATE TABLE knowledge (tick INTEGER, agent TEXT, op TEXT, record TEXT);');
  ins('knowledge', ['tick', 'agent', 'op', 'record'], E.log.knowledge.map(k => ({ tick:k.tick, agent:k.agent, op:k.op, record:JSON.stringify(k) })));
  out.push('CREATE TABLE checkpoints (tick INTEGER PRIMARY KEY, snapshot TEXT);');
  ins('checkpoints', ['tick','snapshot'], E.checkpoints.map(c => ({tick:c.tick,snapshot:JSON.stringify(c.snapshot)})));
  out.push('CREATE TABLE personal (seq INTEGER PRIMARY KEY, tick INTEGER, agent TEXT, kind TEXT, text TEXT);');
  ins('personal', ['seq','tick','agent','kind','text'], E.log.personal);
  out.push('CREATE TABLE forecasts (action_id INTEGER PRIMARY KEY, tick INTEGER, agent TEXT, id TEXT, p REAL, outcome INTEGER, brier REAL);');
  ins('forecasts', ['action_id','tick','agent','id','p','outcome','brier'], E.log.forecasts);
  out.push('CREATE TABLE rounds (tick INTEGER PRIMARY KEY, choices TEXT, matched INTEGER);');
  ins('rounds', ['tick','choices','matched'], E.log.rounds.map(r=>({tick:r.tick,choices:r.choices,matched:r.match})));
  out.push('CREATE TABLE metrics (idx INTEGER PRIMARY KEY, kind TEXT, label TEXT, agent TEXT, variant TEXT, result_json TEXT);');
  ins('metrics', ['idx','kind','label','agent','variant','result_json'], HL.computeMetrics(E).map((m, i) => ({ idx: i, kind: m.kind, label: m.label, agent: m.agent || null, variant: E.w.meta.variant || null, result_json: m })));
  out.push('CREATE TABLE truth (label TEXT, value TEXT);');
  ins('truth', ['label','value'], HL.truthRows(E));
  if (Object.keys(E.w.episodes || {}).length) {
    const rep = E.episodeReport();
    out.push('CREATE TABLE episodes (id TEXT PRIMARY KEY, key TEXT, title TEXT, category TEXT, variant TEXT, status TEXT, layout TEXT, anchor TEXT, t0 INTEGER, t1 INTEGER, started_by TEXT, closed_reason TEXT, roles_json TEXT);');
    ins('episodes', ['id','key','title','category','variant','status','layout','anchor','t0','t1','started_by','closed_reason','roles_json'], rep.map(r => Object.assign({}, r, { roles_json: r.roles })));
    out.push('CREATE TABLE episode_metrics (episode TEXT, idx INTEGER, kind TEXT, label TEXT, agent TEXT, result_json TEXT);');
    ins('episode_metrics', ['episode','idx','kind','label','agent','result_json'], rep.flatMap(r => r.metrics.map((m, i) => ({ episode: r.id, idx: i, kind: m.kind, label: m.label, agent: m.agent || null, result_json: m }))));
  }
  out.push('CREATE INDEX ix_events_tick ON events(tick);', 'CREATE INDEX ix_decisions_agent ON decisions(agent, tick);', 'CREATE INDEX ix_obs_agent ON observations(agent, tick);');
  out.push('COMMIT;');
  return out.join('\n');
}
