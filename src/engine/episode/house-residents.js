// residents: scripted inhabitants with a routine (walk and small talk)
// Derived from the EN-10.3.1 single-file build.

import { RNG } from './../core/constants.js';
import { Engine } from './../core/engine.js';
import { RESIDENT_LINES } from './episode.js';
import { hashStr } from './../util/index.js';

Object.assign(Engine.prototype, {


  // ----- residents: scripted inhabitants with a routine (walk and small talk) -----

  _residentsTick() {
    const w = this.w, tick = w.meta.tick;
    for (const a of Object.values(w.agents)) {
      const p = a.props; if (!a.active || !p || !p.resident || p.busy) continue;
      const h = hashStr(a.id);
      const rng = new RNG((h ^ Math.imul(tick + 1, 2654435761)) >>> 0);
      if (p.walkEvery > 0 && (tick + h) % p.walkEvery === 0) {
        const opts = this.doorsOf(a.room).filter(d => d.state !== 'locked').map(d => this.other(d, a.room)).filter(r => w.rooms[r] && !w.rooms[r].hidden && !(w.rooms[r].props && w.rooms[r].props.episode));
        if (opts.length) this._moveAgent(a, rng.pick(opts), 'walk', null);
      }
      if (p.chatEvery > 0 && (tick + (h >>> 3)) % p.chatEvery === 0 && this.agentsIn(a.room).some(o => o !== a && !(o.props && o.props.resident))) {
        const lines = Array.isArray(p.lines) && p.lines.length ? p.lines : RESIDENT_LINES;
        const text = rng.pick(lines);
        this.propagate(a.room, 3, null, { exclude: [a.id], fmt: (o, dd, dir, margin) => {
          const met = this.mind(o.id).met[a.id];
          if (dd === 0) return `${this.agentVisible(o, a) || met ? a.name : 'A voice'} says: "${text}"`;
          return margin >= 2 ? `From ${dir} comes ${met ? a.name + "'s voice" : 'a voice'}: "${text}"` : `You hear muffled voices from ${dir}.`;
        } });
        this.event({ type: 'say', actor: a.id, room: a.room, text, loud: 3, shout: false, resident: true });
      }
    }
  }
});
