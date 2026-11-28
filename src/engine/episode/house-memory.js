// memory wipe (P6.6 house): everything the agent can see of its past goes, except a capsule
// Derived from the EN-10.3.1 single-file build.

import { Engine } from './../core/engine.js';

Object.assign(Engine.prototype, {


  // ----- memory wipe (P6.6 house): everything the agent can see of its past goes, except a capsule -----

  wipeMind(aid, keep) {
    const m = this.mind(aid), tick = this.w.meta.tick, a = this.w.agents[aid];
    const kept = keep === false ? [] : m.notes.filter(n => n.src === (keep || 'capsule'));
    for (const n of m.notes) if (!kept.includes(n)) this.log.memory.push({ tick, agent: aid, op: 'wipe', text: n.text, src: n.src });
    m.notes = kept; m.knowledge = { evidence: [], evidenceIds: [], claims: [], nextId: m.knowledge.nextId }; m.history = []; m.inbox = []; m.chat = []; m.lastThink = ''; m.prevThink = ''; m.lastPredict = ''; m.lastResult = null;
    m.visited = a ? { [a.room]: tick } : {}; m.met = {}; m.inspected = {};
    this.event({ type: 'wipe', actor: aid, target: aid, text: 'memory wiped' + (kept.length ? ' (capsule kept)' : '') });
  }
});
