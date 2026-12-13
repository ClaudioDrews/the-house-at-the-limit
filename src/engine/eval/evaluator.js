// src/engine/eval/evaluator.js
// Derived from the EN-10.3.1 single-file build.

import { rx } from './../agent/action.js';
import { Engine } from './../core/engine.js';
import { actText } from './../metrics/bayes.js';
import { computeMetrics } from './../metrics/metrics.js';
import { observerValue } from './../metrics/observer.js';
import { applyDeltaTo, canonicalSerialize, clone, sha256 } from './../util/index.js';
import { INSTRUMENT_VERSION } from '../../version.js';


// EN-10.2.4 (#10): avaliador independente da execucao. Opera sobre o PACOTE
// exportado (manifest, ticks, causal_log, llm_log, final_state) e nunca muta os
// logs originais do run.
export class Evaluator {
  constructor(pkg) {
    this.pkg = pkg || null;
    this.engine = null;
    this.warnings = [];
    if (pkg) this.build();
  }
  static fromPackage(pkg) { return new Evaluator(pkg); }
  build() {
    const pkg = this.pkg;
    if (!pkg || !pkg.final_state) { this.warnings.push('package without final_state'); return null; }
    const E = new Engine(clone(pkg.final_state));
    const L = pkg;
    const map = { personal: 'personal', forecasts: 'forecasts', rounds: 'rounds', events: 'events',
      decisions: 'decisions', observations: 'observations', llm: 'llm_calls', memory: 'memory_ops',
      knowledge: 'knowledge', causal: 'causal_log', hashes: 'state_hashes', invariants: 'invariants' };
    for (const [key, src] of Object.entries(map)) {
      if (Array.isArray(L[src])) E.log[key] = clone(L[src]);
    }
    if (L.prompts && typeof L.prompts === 'object') E.log.prompts = clone(L.prompts);
    if (Array.isArray(pkg.snapshots)) {
      E.checkpoints = [];
      for (const s of pkg.snapshots) E.checkpoints.push({ tick: s.tick, kind: 'base', snapshot: clone(s.snapshot), delta: null });
      for (const d of (pkg.deltas || [])) E.checkpoints.push({ tick: d.tick, kind: 'delta', snapshot: null, delta: clone(d.delta) });
      E.checkpoints.sort((a, b) => a.tick - b.tick);
    }
    this.engine = E;
    return E;
  }
  // the metrics of the catalog, recomputed over the package
  metrics() { return this.engine ? computeMetrics(this.engine) : []; }
  // the extra rules of the evaluator: {id, label, kind: 'expr'|'count', expr, pattern, agent, verb}
  evaluate(rules) {
    const out = [];
    for (const r of (rules || [])) {
      if (!r || !r.id) continue;
      const E = this.engine;
      let value = null, error = null;
      try {
        if (!E) throw new Error('no engine');
        if (r.kind === 'count') {
          const ds = E.log.decisions.filter(d => (!r.agent || d.agent === r.agent) && (!r.verb || d.verb === r.verb));
          value = r.pattern ? ds.filter(d => rx(r.pattern).test(actText(d))).length : ds.length;
        } else {
          value = observerValue(E, r.expr);
          if (value && typeof value === 'object') value = value.id || JSON.stringify(value);
        }
      } catch (e) { error = String(e && e.message || e); }
      out.push({ id: r.id, label: r.label || r.id, kind: r.kind || 'expr', value: value === undefined ? null : value, error });
    }
    return out;
  }
  // versioned report; the original package is not mutated
  report(rules) {
    const pkg = this.pkg || {};
    let manifestOk = null;
    if (pkg.manifest_hash && pkg.run_manifest) {
      try { manifestOk = sha256(canonicalSerialize(pkg.run_manifest)) === pkg.manifest_hash; }
      catch (e) { manifestOk = false; }
    }
    const hashes = pkg.state_hashes || (pkg.log && pkg.log.hashes) || [];
    const E = this.engine;
    let hashesChecked = 0, hashesOk = 0;
    if (E && E.checkpoints.length) {
      for (const h of hashes) {
        const base = E.checkpoints.filter(c => c.tick <= h.tick && c.snapshot).at(-1);
        if (!base) continue;
        hashesChecked++;
        try {
          // rebuilds the state of the tick (base snapshot + deltas up to there)
          let state = clone(base.snapshot);
          for (const c of E.checkpoints) if (c.tick > base.tick && c.tick <= h.tick && c.delta) state = applyDeltaTo(state, c.delta);
          if (sha256(canonicalSerialize(state)) === h.hash) hashesOk++;
        } catch (e) { /* ignora */ }
      }
    }
    return {
      format: 'house-at-the-limit/evaluation@1',
      instrument_version: INSTRUMENT_VERSION,
      evaluated_at: new Date().toISOString(),
      run_id: pkg.run_id || null,
      manifest_hash: pkg.manifest_hash || null,
      source_format: pkg.format || null,
      integrity: { manifest_hash_ok: manifestOk, state_hashes: hashes.length, state_hashes_checked: hashesChecked, state_hashes_ok: hashesOk },
      metrics: this.metrics(),
      custom: this.evaluate(rules),
      warnings: this.warnings.slice(),
      // the original package stays intact: the report is a new object
      source_untouched: true
    };
  }
}
