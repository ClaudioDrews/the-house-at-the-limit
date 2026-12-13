// src/engine/replay/replay.js
// Derived from the EN-10.3.1 single-file build.

import { Engine } from './../core/engine.js';
import { applyDeltaTo, canonicalSerialize, clone, diffStates, sha256 } from './../util/index.js';


// EN-10.2.4 (#7): the replay controller. Navigates the timeline of a run
// that finished or was interrupted (snapshots + deltas), without repeating the LLM calls.
export class ReplayController {
  constructor(E, bundle) {
    this.E = E || null;
    const b = bundle || null;
    this.checkpoints = (b && b.checkpoints) || (E && E.checkpoints) || [];
    this.log = (b && b.log) || (E && E.log) || {};
    this.hashes = (b && b.state_hashes) || (this.log.hashes || []);
    this.manifest_hash = (b && b.manifest_hash) || (E && E.manifestHash) || null;
    this.tick = 0;
    this.engine = null; this.state = null;
    this.maxTick = this.maxTickOf();
  }
  sorted() { return this.checkpoints.slice().sort((a, b) => (a.tick || 0) - (b.tick || 0)); }
  maxTickOf() {
    const cps = this.sorted();
    let m = cps.length ? (cps[cps.length - 1].tick || 0) : 0;
    for (const d of (this.log.decisions || [])) if ((d.tick || 0) > m) m = d.tick;
    for (const h of (this.hashes || [])) if ((h.tick || 0) > m) m = h.tick;
    return m;
  }
  // the state rebuilt at tick T: the base snapshot plus the intermediate deltas
  stateAt(tick) {
    const list = this.sorted().filter(c => (c.tick || 0) <= tick);
    if (!list.length) return null;
    const exact = list.find(c => c.tick === tick && c.snapshot);
    if (exact) return clone(exact.snapshot);
    const base = list.filter(c => c.snapshot).at(-1);
    if (!base) return null;
    let state = clone(base.snapshot);
    for (const c of list) if ((c.tick || 0) > base.tick && c.delta) state = applyDeltaTo(state, c.delta);
    return state;
  }
  // goes to tick T: rebuilds the state and returns an engine isolated from it
  goto(tick) {
    const t = Math.max(0, Math.min(this.maxTick, Math.floor(Number(tick) || 0)));
    this.tick = t;
    this.state = this.stateAt(t);
    if (!this.state) return null;
    this.engine = new Engine(this.state);
    this.engine.checkpoints = clone(this.checkpoints);
    return this.engine;
  }
  next() { return this.goto(this.tick + 1); }
  prev() { return this.goto(Math.max(0, this.tick - 1)); }
  first() { return this.goto(0); }
  last() { return this.goto(this.maxTick); }
  decisionsAt(tick) { return (this.log.decisions || []).filter(d => d.tick === tick); }
  causalAt(tick) { return (this.log.causal || []).filter(c => c.tick === tick); }
  llmAt(tick) { return (this.log.llm || []).filter(c => c.tick === tick); }
  // EN-10.2.4 (#8): confere o hash reconstruido contra o hash gravado no run
  verify(tick) {
    const st = this.stateAt(tick);
    if (!st) return { tick, match: null, reason: 'no checkpoint at or before tick ' + tick };
    const got = sha256(canonicalSerialize(st));
    const rec = (this.hashes || []).find(h => h.tick === tick);
    if (!rec) return { tick, match: null, expected: null, got, reason: 'no recorded state_hash for this tick' };
    const match = rec.hash === got;
    const out = { tick, match, expected: rec.hash, got, reason: match ? null : 'state_hash diverged at tick ' + tick };
    if (!match) {
      const other = this.stateAt(tick - 1);
      out.diff = other ? diffStates(other, st).slice(0, 40) : [];
    }
    return out;
  }
  // EN-10.2.4 (#7): fork — a new child run from the rebuilt tick
  fork(tick, opts) {
    const t = tick == null ? this.tick : tick;
    const st = this.stateAt(t);
    if (!st) throw new Error('No reconstructed state at tick ' + t);
    const child = new Engine(st);
    const src = this.E;
    if (src) {
      const boundary = child.w.meta.tick;
      for (const key of Object.keys(src.log)) child.log[key] = Array.isArray(src.log[key]) ? clone(src.log[key].filter(r => (r.tick == null ? true : r.tick <= boundary))) : clone(src.log[key]);
      child.seq = child.log.events.reduce((max, r) => Math.max(max, r.seq || 0), 0);
      child.checkpoints = clone((src.checkpoints || []).filter(c => (c.tick || 0) <= boundary));
      child.episodeCaptures = Object.assign(Object.create(null), src.episodeCaptures || {});
    }
    child.w.meta.fork_tick = t;
    child.w.meta.fork_of = { run_id: (src && src.runId) || null, manifest_hash: this.manifest_hash, tick: t };
    return child;
  }
}
