// The engine core
// Derived from the EN-10.3.1 single-file build.

import { RNG } from './constants.js';
import { normAgent, normDoor, normEntity, normMind, normRoom, normRule, validateSpec } from './spec.js';
import { TOL, materialize } from './../experiment/params.js';
import { bareMaps, canonicalSerialize, clone, deepFreeze, engineBundleHash, hashStr, hasOwn, sha256 } from './../util/index.js';
import { CODE_HASH, INSTRUMENT_VERSION } from '../../version.js';
import { archLimits, archModeOf, archUndeclared } from './../architecture/limits.js';

export class Engine {
  constructor(spec) { this.listeners = new Set(); this.load(spec || { rooms: [{ id: 'void', name: 'Void' }] }); }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  _notify(kind, data) { for (const fn of this.listeners) { try { fn(kind, data); } catch (e) { console.error(e); } } }
  load(spec) {
    const source = spec;
    spec = materialize(spec);
    const errs = validateSpec(spec);
    if (errs.length) { const e = new Error('Invalid world:\n- ' + errs.join('\n- ')); e.errors = errs; throw e; }
    const s = clone(spec);
    // The engine materializes no policy: a world that declares no capability, limit or
    // memory channel is unrestricted (see capabilities(), limits() and memCfg()).
    const meta = Object.assign({
      name: 'Untitled world', lore: '', language: 'English', seed: 1234, tick: 0, spawn: null, verbs: {}, ended: null
    }, s.meta || {});
    meta.seed = (Number(meta.seed) >>> 0) || 1;
    // the declared verbs are a dictionary: without a prototype, a name such as "constructor" is a verb like any other
    if (meta.verbs && typeof meta.verbs === 'object' && !Array.isArray(meta.verbs)) meta.verbs = Object.assign(Object.create(null), meta.verbs);
    // EN-10.2.3: tolerancia configuravel da soma da distribuicao (meta.tolerances).
    // It belongs to this engine: two worlds loaded at the same time never share it.
    this.tol = { distributionSum: TOL.distributionSum };
    if (meta.tolerances && typeof meta.tolerances === 'object' && Number.isFinite(Number(meta.tolerances.distributionSum))) this.tol.distributionSum = Number(meta.tolerances.distributionSum);
    const w = bareMaps({ meta, rooms: {}, doors: {}, entities: {}, agents: {}, rules: [], recipes: [], vars: s.vars || {}, scheduled: s.scheduled || [], minds: {}, episodes: clone(s.episodes) || {} });
    for (const r of s.rooms) w.rooms[r.id] = normRoom(r);
    if (!meta.spawn || !w.rooms[meta.spawn]) meta.spawn = s.rooms[0].id;
    for (const d of s.doors || []) w.doors[d.id] = normDoor(d);
    // An entity that declares neither a room nor a holder starts in the spawn room.
    for (const e of s.entities || []) { const ne = normEntity(e); if (!ne.room && !ne.holder) ne.room = meta.spawn; w.entities[e.id] = ne; }
    for (const a of s.agents || []) w.agents[a.id] = normAgent(a, meta, w.rooms);
    w.rules = (s.rules || []).map((r, i) => normRule(r, 'rule' + i));
    w.recipes = (s.recipes || []).map((r, i) => Object.assign({ id: 'recipe' + i }, r));
    for (const id in w.agents) w.minds[id] = normMind(hasOwn(s.minds, id) ? s.minds[id] : undefined);
    this.w = w;
    // EN-10.2.3 (Part II.10): the world's stream is rngStream; rng(domain, ...)
    // exposes the deterministic per-domain sub-PRNGs.
    this.rngStream = new RNG(meta.rngState || meta.seed);
    delete meta.rngState;
    this.seq = 0; this.effectBudget = 0; this.checkpoints = [];
    // EN-10.2.3: the world history. The complete base every N ticks + deltas on the
    // intermediate ticks; the closing copy of each episode lives here exactly once.
    this.episodeCaptures = Object.create(null); this._lastSnap = null;
    this.sealed = new Map(); this.log = { personal: [], forecasts: [], rounds: [], events: [], decisions: [], observations: [], llm: [], prompts: {}, memory: [], knowledge: [], hashes: [], invariants: [],
      // EN-10.2.4 (#2): the causal record — intent -> validation -> execution -> state_deltas -> outcome
      causal: [], behaviour_hashes: [] };
    this.initialSpec = clone(source);
    this.startRooms = Object.fromEntries(Object.values(w.agents).map(a => [a.id, a.room]));
    this.startedAt = new Date().toISOString();
    this.runId = 'run_' + this.startedAt.replace(/[-:.TZ]/g, '').slice(0, 14) + '_' + (hashStr(JSON.stringify(spec) + Math.random()) % 100000);
    // EN-10.2.4 (#5): the run manifest (created before tick 0, immutable).
    this.runManifest = null; this.manifestHash = null; this.manifestNegotiated = {};
    // the behaviour hash an experiment switched on (setBehaviourHash); null = what the world declares
    this._behaviourHash = null;
    this._buildBaseFns();
    this.recordCheckpoint();
    this._notify('load', null);
  }
  // Everything that is known before tick 0 goes here; the SHA-256 hash (manifest_hash)
  // e calculado sobre a versao congelada.
  buildRunManifest(extra) {
    const m = this.w.meta || {};
    const ex = extra || {};
    const agents = Object.values(this.w.agents).map(a => {
      const c = a.controller || {};
      const num = v => (v == null || v === '' ? null : Number(v));
      // The resolved ceilings of the controller architecture, when the agent runs one.
      const mode = archModeOf(c, m), arch = mode ? { architecture_limits: archLimits(c), undeclared: archUndeclared(c, m).keys } : {};
      return {
        id: a.id, name: a.name, goal: a.goal || null, persona: a.persona || null, can_author: !!a.canAuthor,
        controller: Object.assign({
          type: c.type || 'bot', provider: c.provider || null, model: c.model || null,
          output_mode: c.outputMode || (c.jsonMode ? 'json_object' : 'text_json'),
          reasoning_mode: c.reasoningMode || 'default', reasoning_effort: c.reasoningEffort || null,
          reasoning_max_tokens: num(c.reasoningMaxTokens), max_tokens: num(c.maxTokens),
          stream: c.stream !== false && c.stream !== 'off', stream_idle_timeout_s: num(c.streamIdleTimeout),
          temperature: num(c.temperature), provider_sort: c.providerSort || 'default',
          provider_routing: c.providerRouting || null,
          api_seed: num(c.apiSeed), ctx_turns: Math.max(0, Math.floor(Number(c.ctxTurns) || 0)),
          chat_mode: c.chatMode || null, timeout_s: Number(c.timeout) || 300,
          architecture: c.architecture || null
        }, arch),
        // literal templates + the output schema demanded per agent
        system_prompt: (ex.prompts && ex.prompts[a.id]) || null,
        system_prompt_hash: (ex.prompts && ex.prompts[a.id]) ? sha256(ex.prompts[a.id]) : null,
        output_schema: c.jsonSchema || null
      };
    });
    const PC = (m.prompt && typeof m.prompt === 'object') ? m.prompt : {};
    return {
      format: 'house-at-the-limit/manifest@1',
      instrument_version: INSTRUMENT_VERSION,
      engine_version: INSTRUMENT_VERSION,
      engine_hash: engineBundleHash(),
      code_hash: CODE_HASH,
      run_id: this.runId, started_at: this.startedAt,
      scenario: {
        name: m.name || null, protocol: m.protocol || null, variant: m.variant || null,
        variant_name: m.variantName || null, params: m.paramsResolved || null, seed: m.seed
      },
      meta: {
        turnMode: this.turnMode(), history: m.history == null ? null : m.history,
        historyEvery: this.historyEvery(), memory: this.memCfg(), limits: this.limits(),
        limitsPreset: m.limitsPreset || null, capabilities: this.capabilities(),
        prompt: { fields: this.activeFields(), templates: PC.templates || null, schemaFields: PC.schemaFields || null },
        onProviderError: m.onProviderError || null, rngMode: this.rngMode(),
        maxConcurrentEpisodes: m.maxConcurrentEpisodes == null ? null : Number(m.maxConcurrentEpisodes),
        conflictPolicy: m.conflictPolicy || null, strictComparability: !!m.strictComparability,
        architectureMode: m.architectureMode || null, integrity: m.integrity !== false
      },
      agents,
      behaviour_hash: this.behaviourHashConfig(),
      controller_preflight: this.preflight(),
      comparability_warnings: (ex.comparability_warnings || []).map(w => ({ code: w.code || null, agent: w.agent || null, text: w.text || String(w) })),
      integrity: { algorithm: 'sha256', serialization: 'canonical (chaves ordenadas)' }
    };
  }
  freezeRunManifest(extra) {
    const man = this.buildRunManifest(extra);
    this.runManifest = deepFreeze(man);
    this.manifestHash = sha256(canonicalSerialize(man));
    return this.runManifest;
  }
  // does NOT go into the manifest_hash, which covers only the immutable initial state of the run).
  recordNegotiated(aid, info) {
    if (!aid || !info) return;
    const cur = this.manifestNegotiated[aid] || {};
    this.manifestNegotiated[aid] = Object.assign({}, cur, info, { first_seen_tick: cur.first_seen_tick == null ? this.w.meta.tick : cur.first_seen_tick });
  }
  // the configuration before tick 0 invalidates the previous one.
  resetManifest() { this.runManifest = null; this.manifestHash = null; this.manifestNegotiated = {}; }
}
