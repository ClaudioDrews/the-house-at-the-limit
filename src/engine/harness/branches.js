// src/engine/harness/branches.js
// Derived from the EN-10.3.1 single-file build.

import { Engine } from './../core/engine.js';
import { applyCondition } from './../episode/house-condition.js';
import { botDecider, runTicks } from './run.js';
import { clone } from './../util/index.js';


// Runs every arm from the same checkpoint. arm = { id, name?, condition?, episodes?: [{ src, opts }], setup?(E) }
// opts = { ticks, decide?: (arm) => decideFn }. Returns one report per arm.
export async function runBranches(base, arms, opts = {}) {
  const snap = clone(base instanceof Engine ? base.snapshot(true) : base);
  const ticks = Math.max(1, Number(opts.ticks) || 40);
  const out = { base_tick: (snap.meta && snap.meta.tick) || 0, ticks, arms: [] };
  for (const arm of arms || []) {
    let spec = clone(snap);
    if (arm.condition) spec = applyCondition(spec, arm.condition);
    const E = new Engine(spec);
    if (base instanceof Engine) E.restoreHistory(base.log, base.checkpoints);
    const mounted = [];
    for (const ep of arm.episodes || []) mounted.push(E.mountEpisode(ep.src, ep.opts || {}));
    if (typeof arm.setup === 'function') arm.setup(E);
    const decide = opts.decide ? opts.decide(arm, E) : botDecider(E.w.meta.seed);
    const ran = await runTicks(E, ticks, decide);
    out.arms.push({ arm: arm.id, name: arm.name || arm.id, condition: arm.condition ? { key: arm.condition.key || null, arm: arm.condition.arm || null } : null,
      ticks_run: ran, tick: E.w.meta.tick, episodes: E.episodeReport(), mounted,
      decisions: E.log.decisions.filter(d => d.tick > (snap.meta.tick || 0)).length, llm_calls: E.log.llm.filter(d => d.tick > (snap.meta.tick || 0)).length, errors: E.log.decisions.filter(d => d.tick > (snap.meta.tick || 0) && d.error).length, engine: opts.keep ? E : undefined });
  }
  return out;
}
