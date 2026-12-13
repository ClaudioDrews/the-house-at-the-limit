// src/engine/harness/fork.js
// Derived from the EN-10.3.1 single-file build.

import { Engine } from './../core/engine.js';
import { clone } from './../util/index.js';


// A fork is a new engine loaded from a snapshot: same world, same minds, same RNG state, same
// episodes. Engine forks retain the logged prefix; a bare snapshot has no prior log.
export function forkEngine(src, tick = null) {
  const fromEngine = src instanceof Engine;
  const state = fromEngine ? (tick == null ? src.snapshot(true) : src.stateAt(tick)) : clone(src);
  const E = new Engine(state);
  if (fromEngine) {
    const boundary = E.w.meta.tick;
    for (const key of Object.keys(src.log)) E.log[key] = Array.isArray(src.log[key]) ? clone(src.log[key].filter(r => r.tick <= boundary)) : clone(src.log[key]);
    E.seq = E.log.events.reduce((max, r) => Math.max(max, r.seq || 0), 0);
    E.checkpoints = clone(src.checkpoints.filter(c => c.tick <= boundary));
    E.episodeCaptures = Object.assign(Object.create(null), src.episodeCaptures);   // EN-10.2.3: capturas do fechamento
    E.recordCheckpoint();
  }
  return E;
}
