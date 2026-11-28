// src/app/sim/simulation.js
// Derived from the EN-10.3.1 single-file build.

import { HL } from './../api.js';
import { store } from './../../world/catalog/registry.js';



// ---------------- simulation (orchestrates the ticks) ----------------
// EN-10.2.4 (#12): incremental persistence in IndexedDB. Stores: 'runs' (by
// run_id), 'ticks' (by run_id + tick) and 'packages' (.halrun.json packages).
export const HALDB = {
  db: null, failed: false,
  open() {
    return new Promise((res, rej) => {
      if (this.db) return res(this.db);
      if (this.failed) return rej(new Error('IndexedDB unavailable'));
      if (typeof indexedDB === 'undefined') { this.failed = true; return rej(new Error('IndexedDB unavailable')); }
      let rq;
      try { rq = indexedDB.open('house_at_the_limit', 1); } catch (e) { this.failed = true; return rej(e); }
      rq.onupgradeneeded = e => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains('runs')) db.createObjectStore('runs', { keyPath: 'run_id' });
        if (!db.objectStoreNames.contains('ticks')) {
          const s = db.createObjectStore('ticks', { keyPath: 'key' });
          s.createIndex('run', 'run_id', { unique: false });
          s.createIndex('tick', 'tick', { unique: false });
        }
        if (!db.objectStoreNames.contains('packages')) db.createObjectStore('packages', { keyPath: 'run_id' });
      };
      rq.onsuccess = e => { this.db = e.target.result; res(this.db); };
      rq.onerror = e => { this.failed = true; rej(e.target.error || new Error('IndexedDB error')); };
    });
  },
  tx(store, mode) { return this.db.transaction(store, mode).objectStore(store); },
  async put(store, value) {
    const db = await this.open();
    return new Promise((res, rej) => { const rq = db.transaction(store, 'readwrite').objectStore(store).put(value); rq.onsuccess = () => res(true); rq.onerror = e => rej(e.target.error); });
  },
  async get(store, key) {
    const db = await this.open();
    return new Promise((res, rej) => { const rq = db.transaction(store, 'readonly').objectStore(store).get(key); rq.onsuccess = () => res(rq.result || null); rq.onerror = e => rej(e.target.error); });
  },
  async all(store) {
    const db = await this.open();
    return new Promise((res, rej) => { const rq = db.transaction(store, 'readonly').objectStore(store).getAll(); rq.onsuccess = () => res(rq.result || []); rq.onerror = e => rej(e.target.error); });
  },
  async clearRun(run_id) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const tx = db.transaction('ticks', 'readwrite'), st = tx.objectStore('ticks');
      const req = st.openCursor();
      req.onsuccess = e => { const c = e.target.result; if (!c) return; if (c.value.run_id === run_id) c.delete(); c.continue(); };
      tx.oncomplete = () => res(true); tx.onerror = e => rej(e.target.error);
    });
  }
}
;

window.HALDB = HALDB;
   // EN-10.2.4 (#12): exposed for inspection and for the tests
// EN-10.2.4 (#15): the output schema demanded from the model, per agent.
export function outputSchemaOf(ctl) {
  const c = ctl || {};
  const mode = c.outputMode || (c.jsonMode ? 'json_object' : 'text_json');
  if (mode === 'json_object') return { mode, response_format: { type: 'json_object' } };
  if (mode === 'json_schema') return { mode, name: String(c.jsonSchemaName || 'hal_decision'),
    schema: (c.jsonSchema && typeof c.jsonSchema === 'object') ? c.jsonSchema
      : { type: 'object', properties: { think: { type: 'string' }, action: { type: 'object' } }, required: ['action'], additionalProperties: false } };
  if (mode === 'native_tools') return { mode, tools: 'native function calling (tool_choice: auto)' };
  return { mode, note: 'text with a JSON object; the engine parses it' };
}

// EN-10.2.4 (#15): unified LLM call log. decideLLM and
// decideArchitecture produce exactly the same row format in E.log.llm,
// so that the export (JSON/SQLite) does not depend on the path taken.
export function newLlmCall(E, ctl, o) {
  o = o || {};
  const temp = (ctl.temperature === '' || ctl.temperature == null || ctl.temperature === undefined) ? null : Number(ctl.temperature);
  const rmode = (!ctl.reasoningMode || ctl.reasoningMode === 'default') ? 'native' : ctl.reasoningMode;
  return {
    id: E.log.llm.length + 1, tick: E.w.meta.tick, agent: o.agent || null,
    provider: ctl.provider || 'openrouter', model: ctl.model || '', requested_model: ctl.model || '',
    system_hash: o.systemHash || null, user: o.user || null, history_turns: o.historyTurns || 0,
    response: null, parse_ok: false, latency_ms: null, tokens_in: null, tokens_out: null, error: null,
    requested_max_tokens: (Number.isSafeInteger(Number(ctl.maxTokens)) && Number(ctl.maxTokens) > 0) ? Number(ctl.maxTokens) : null,
    native_sampling: temp === null, requested_temperature: temp,
    native_reasoning: rmode === 'native',
    requested_reasoning: rmode === 'effort' ? { effort: ctl.reasoningEffort || null }
      : (rmode === 'max_tokens' ? { max_tokens: Number(ctl.reasoningMaxTokens) || null }
        : (rmode === 'disabled' ? { enabled: false } : null)),
    chat_mode: o.chatMode || 'stateless',
    architecture: o.architecture || null, role: o.role || 'decision',
    cost: null, effective_model: null, reasoning_trace: null,
    requested_provider_sort: ctl.providerSort || 'default',
    requested_api_seed: (ctl.apiSeed == null || ctl.apiSeed === '') ? null : Number(ctl.apiSeed),
    finish_reason: null, effective_provider: null, response_truncated: false, absent: false
  };
}

// EN-10.3: inside the tape, "@<expression>" (the whole string) and "@{expression}"
// (inside a text) are resolved against the world state at the moment of the
// decision (e.g. "@vars.true_switch", "@{vars.core_phase - 1}"). That is what makes the
// calibration tape independent of the protocol's seed.
export function resolveTapeDecision(E, dec) {
  if (!dec || typeof dec !== 'object') return dec;
  let c = null;
  const ev = src => {
    try {
      if (!c) c = E.ctx({});
      const r = HL.Expr.evaluate(src, c);
      if (r == null) return '';
      return (typeof r === 'object') ? (r.id || JSON.stringify(r)) : String(r);
    } catch (e) { return null; }
  };
  const walk = v => {
    if (typeof v === 'string') {
      if (v.charAt(0) === '@' && v.length > 1) {
        const whole = ev(v.slice(1));
        if (whole !== null) return whole;
      }
      // forma embutida: @{expressao}
      return v.replace(/@\{([^{}]+)\}/g, (mm, src) => {
        const r = ev(src);
        return r === null ? mm : r;
      });
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') { const o = {}; for (const k in v) o[k] = walk(v[k]); return o; }
    return v;
  };
  return walk(dec);
}

// EN-10.3: the tape decider for runs outside the simulation (the fork branches).
export function tapeDecider(tape) {
  return (E, id, obs) => {
    const tick = Number(obs && obs.tick) || 0;
    const rec = (tape || []).find(r => Number(r.tick) === tick && String(r.agent) === String(id));
    if (!rec) return { decision: null, meta: { absent: true, decisionStatus: 'absent', error: 'no tape entry for tick ' + tick + ' / ' + id } };
    if (rec.fault) return { decision: null, meta: { absent: true, decisionStatus: String(rec.fault), error: 'mock tape fault: ' + rec.fault } };
    return { decision: resolveTapeDecision(E, rec.decision), meta: { decisionStatus: 'executed', mock: 'tape' } };
  };
}
