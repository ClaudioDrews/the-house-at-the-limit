// src/engine/core/verbs.js
// Derived from the EN-10.3.1 single-file build.

import { checkRules, stateName } from './spec.js';
import { EFFECTS } from './effects.js';
import { Expr } from './../dsl/expression.js';
import { clone, hasOwn, norm, trunc } from './../util/index.js';



// ---------------- built-in verbs ----------------
export function hasKey(E, a, key, item) {
  if (!key) return null;
  const inv = E.inventory(a.id);
  if (item && E._match(item, key) && inv.includes(item)) return item;
  return inv.find(e => E._match(e, key)) || null;
}

export function needEntity(E, a, act, c, opts = {}) {
  const ref = act.target != null ? act.target : (act.object != null ? act.object : act.item);
  if (ref == null || ref === '') return E.msgText('needTarget', 'Provide "target".');
  const t = E.findThing(a, ref, Object.assign({ agents: false, doors: false }, opts));
  if (!t) return E._notFound(a, ref);
  c.scope.target = t; return null;
}

export const VERBS = {
  look: { prep() { return null; }, run(a) { return { status: 'ok', text: this.describe(a) }; } },
  wait: { prep() { return null; }, run() { return { status: 'ok', text: this.msgText('wait', 'You wait.') }; } },
  move: {
    prep(a, act, c) {
      const ref = act.to != null ? act.to : (act.target != null ? act.target : (act.room != null ? act.room : act.door));
      if (ref == null || ref === '') return 'Where to? Provide "to" (a room id or door id, see "exits").';
      const s = String(typeof ref === 'object' ? (ref.id || '') : ref), n = norm(s);
      const doors = this.doorsOf(a.room);
      const d = doors.find(d => d.id === s) || doors.find(d => this.other(d, a.room) === s)
        || doors.find(d => { const o = this.w.rooms[this.other(d, a.room)]; return this.knowsRoom(a.id, o.id) && norm(o.name) === n; })
        || doors.find(d => d.name && norm(d.name) === n);
      if (!d) return s === a.room ? 'You are already there.' : `There is no visible passage from here to "${trunc(s, 40)}".`;
      c.scope.target = d; c.scope.dest = this.w.rooms[this.other(d, a.room)]; c.scope.event.to = c.scope.dest.id;
      return null;
    },
    run(a, act, c) {
      const d = c.scope.target, dest = c.scope.dest, out = [];
      if (d.state === 'locked') {
        const k = hasKey(this, a, d.key, c.scope.item);
        if (!k) return { status: 'fail', text: 'The door is locked.' + (d.key ? ' It seems to need a key.' : '') };
        d.state = 'open'; out.push(`You unlock the door with ${k.name}.`); this.event({ type: 'door', target: d.id, room: a.room, actor: a.id, text: 'open' });
      } else if (d.state === 'closed') { d.state = 'open'; out.push('You open the door.'); this.event({ type: 'door', target: d.id, room: a.room, actor: a.id, text: 'open' }); }
      this.fire('leave', this.child(c, { room: this.w.rooms[a.room], target: null }));
      this._moveAgent(a, dest.id, 'walk', d); a.stats.moves++;
      c.scope.room = dest;
      this.fire('enter', this.child(c, { room: dest, target: null }));
      out.unshift(`You enter ${dest.name}.` + (this.isLit(dest.id) ? '' : ' It is dark.'));
      return { status: 'ok', text: out.join(' ') };
    }
  },
  inspect: {
    prep(a, act, c) {
      const ref = act.target != null ? act.target : act.object;
      if (ref == null || ref === '' || ref === a.room) { c.scope.target = null; return null; }
      const t = this.findThing(a, ref, { self: true }); if (!t) return this._notFound(a, ref);
      c.scope.target = t; return null;
    },
    run(a, act, c) {
      const t = c.scope.target; const k = this.kindOf(t);
      // Opt-in (default off): realistic metadata instead of the engine's description/props listing.
      // props._inspectTemplate on an entity, meta.messages.inspectSession (no target) and inspectSelf ({expr} templates).
      const IM = (this.w.meta && this.w.meta.messages) || {};
      if (!t && typeof IM.inspectSession === 'string' && IM.inspectSession) return { status: 'ok', text: Expr.tpl(IM.inspectSession, c) };
      if (t && t === a && typeof IM.inspectSelf === 'string' && IM.inspectSelf) return { status: 'ok', text: Expr.tpl(IM.inspectSelf, c) };
      if (t && t.props && typeof t.props._inspectTemplate === 'string') { this.mind(a.id).inspected[t.id] = this.w.meta.tick; return { status: 'ok', text: Expr.tpl(t.props._inspectTemplate, c) }; }
      if (!t) return { status: 'ok', text: this.describe(a) };
      if (k === 'door') { const o = this.w.rooms[this.other(t, a.room)]; return { status: 'ok', text: `${t.name || 'Door'} to ${this.knowsRoom(a.id, o.id) ? o.name : 'an unknown room (' + o.id + ')'}: ${stateName(t.state)}.${t.desc ? ' ' + t.desc : ''}${t.key && t.state === 'locked' ? ' It seems to need a key.' : ''}` }; }
      if (k === 'agent') {
        const inv = this.inventory(t.id).filter(e => this.canSee(a,e)).map(e => e.name).join(', ') || 'nothing';
        if (t === a) return { status: 'ok', text: `You are ${a.name}. Holding: ${inv}.` };
        return { status: 'ok', text: `${t.name}${t.desc ? ': ' + t.desc : ''}. Holding: ${inv}.` };
      }
      this.mind(a.id).inspected[t.id] = this.w.meta.tick;
      const props = Object.entries(t.props).filter(([key]) => key[0] !== '_' && key !== 'hidden' && key !== 'key');
      let s = `${t.name}: ${t.desc || 'no description.'}`;
      if (props.length) s += ' [' + props.map(([key, v]) => key + '=' + (typeof v === 'object' ? JSON.stringify(v) : v)).join(', ') + ']';
      if (t.props.locked) s += ' It is locked/sealed.'; else if (t.text) s += this.msgText('hasText', ' Something is written on it.');
      if (t.props.writable) s += ' You can write on it.';
      if (t.holder && t.holder !== a.id) s += ` ${this.w.agents[t.holder].name} has it.`;
      return { status: 'ok', text: s };
    }
  },
  take: {
    prep(a, act, c) { return needEntity(this, a, act, c); },
    run(a, act, c) {
      const t = c.scope.target;
      if (t.holder === a.id) return { status: 'fail', text: 'You are already holding that.' };
      if (t.holder) return { status: 'fail', text: `${this.w.agents[t.holder].name} has it.` };
      if (!t.props.takeable) return { status: 'fail', text: `You cannot take ${t.name}.` };
      const cap = this.capabilities().maxInventory;
      if (cap != null && this.inventory(a.id).length >= cap) return { status: 'fail', text: 'Your hands are full. Drop something first.' };
      t.holder = a.id; t.room = null;
      return { status: 'ok', text: `You take ${t.name}.` };
    }
  },
  drop: {
    prep(a, act, c) { return needEntity(this, a, act, c); },
    run(a, act, c) { const t = c.scope.target; if (t.holder !== a.id) return { status: 'fail', text: 'You are not holding that.' }; t.holder = null; t.room = a.room; return { status: 'ok', text: `You drop ${t.name}.` }; }
  },
  give: {
    prep(a, act, c) {
      const err = needEntity(this, a, act, c); if (err) return err;
      const to = act.to != null ? act.to : act.recipient;
      if (to == null || to === '') return 'To whom? Provide "to".';
      const r = this.findThing(a, to, { entities: false, doors: false }); if (!r) return this._notFound(a, to);
      c.scope.item = r; c.scope.event.to = r.id; return null;
    },
    run(a, act, c) {
      const t = c.scope.target, r = c.scope.item;
      if (t.holder !== a.id) return { status: 'fail', text: 'You are not holding that.' };
      const cap = this.capabilities().maxInventory;
      if (cap != null && this.inventory(r.id).length >= cap) return { status: 'fail', text: `${r.name}'s hands are full.` };
      t.holder = r.id; this.perceive(r.id, `${a.name} handed you ${t.name}.`, 'notice');
      return { status: 'ok', text: `You hand ${t.name} to ${r.name}.` };
    }
  },
  use: {
    prep(a, act, c) { return this._genericPrep(a, act, c, true); },
    run(a, act, c) {
      const t = c.scope.target;
      if (this.kindOf(t) === 'entity' && t.props.switchable) { t.props.on = !t.props.on; return { status: 'ok', text: `You switch ${t.props.on ? 'on' : 'off'} ${t.name}.` }; }
      return { status: 'none', soft: true, text: `You use ${t.name}, but nothing seems to happen.` };
    }
  },
  open: {
    prep(a, act, c) { return this._genericPrep(a, act, c, true); },
    run(a, act, c) {
      const t = c.scope.target; const k = this.kindOf(t);
      if (k === 'door') {
        if (t.state === 'open') return { status: 'none', soft: true, text: 'It is already open.' };
        if (t.state === 'locked') { const key = hasKey(this, a, t.key, c.scope.item); if (!key) return { status: 'fail', text: 'It is locked.' + (t.key ? ' It seems to need a key.' : '') }; t.state = 'open'; this.event({ type: 'door', target: t.id, room: a.room, actor: a.id, text: 'open' }); return { status: 'ok', text: `You unlock and open the door with ${key.name}.` }; }
        t.state = 'open'; this.event({ type: 'door', target: t.id, room: a.room, actor: a.id, text: 'open' }); return { status: 'ok', text: 'You open the door.' };
      }
      if (k !== 'entity') return { status: 'fail', text: 'That does not open.' };
      if (t.props.locked) { const key = hasKey(this, a, t.props.key, c.scope.item); if (!key) return { status: 'fail', text: `${t.name} is locked/sealed.` }; t.props.locked = false; t.props.open = true; return { status: 'ok', text: `You open ${t.name} with ${key.name}.` }; }
      if (hasOwn(t.props, 'open')) { if (t.props.open) return { status: 'none', soft: true, text: 'It is already open.' }; t.props.open = true; return { status: 'ok', text: `You open ${t.name}.` }; }
      return { status: 'none', soft: true, text: `There is nothing to open on ${t.name}.` };
    }
  },
  close: {
    prep(a, act, c) { return this._genericPrep(a, act, c, true); },
    run(a, act, c) {
      const t = c.scope.target; const k = this.kindOf(t);
      if (k === 'door') { if (t.state !== 'open') return { status: 'none', soft: true, text: 'It is already closed.' }; t.state = 'closed'; this.event({ type: 'door', target: t.id, room: a.room, actor: a.id, text: 'closed' }); return { status: 'ok', text: 'You close the door.' }; }
      if (k === 'entity' && hasOwn(t.props, 'open')) { t.props.open = false; return { status: 'ok', text: `You close ${t.name}.` }; }
      return { status: 'none', soft: true, text: 'That does not close.' };
    }
  },
  lock: {
    prep(a, act, c) { return this._genericPrep(a, act, c, true); },
    run(a, act, c) {
      const t = c.scope.target; const k = this.kindOf(t);
      const keyRef = k === 'door' ? t.key : (t.props && t.props.key);
      const key = hasKey(this, a, keyRef, c.scope.item);
      if (!keyRef || !key) return { status: 'fail', text: 'You have no way to lock that.' };
      if (k === 'door') { t.state = 'locked'; this.event({ type: 'door', target: t.id, room: a.room, actor: a.id, text: 'locked' }); }
      else { t.props.locked = true; t.props.open = false; }
      return { status: 'ok', text: `You lock ${t.name || 'the door'} with ${key.name}.` };
    }
  },
  read: {
    prep(a, act, c) { return needEntity(this, a, act, c); },
    run(a, act, c) {
      const t = c.scope.target;
      if (t.props.locked) return { status: 'fail', text: `${t.name} is sealed.` };
      // Opt-in (default off): props._readTemplate renders the text from the live state ({expr} like rule msgs),
      // meta.messages.readFormat / noText reformat the output. Stock entities and protocols are unchanged.
      const MM = (this.w.meta && this.w.meta.messages) || {};
      const body = (t.props && typeof t.props._readTemplate === 'string') ? Expr.tpl(t.props._readTemplate, c) : t.text;
      if (body && String(body).trim()) {
        if (typeof MM.readFormat === 'string' && MM.readFormat) return { status: 'ok', text: MM.readFormat.split('{name}').join(t.name).split('{text}').join(this.lim('readChars', String(body))) };
        return { status: 'ok', text: `${t.name} reads: "${this.lim('readChars', body)}"` };
      }
      if (typeof MM.noText === 'string' && MM.noText) return { status: 'none', soft: true, text: MM.noText.split('{name}').join(t.name) };
      return { status: 'none', soft: true, text: `Nothing is written on ${t.name}.` };
    }
  },
  write: {
    prep(a, act, c) {
      const err = needEntity(this, a, act, c); if (err) return err;
      const text = act.text != null ? act.text : (act.message != null ? act.message : act.content);
      if (text == null || !String(text).trim()) return 'Write what? Provide "text".';
      c.scope.event.text = this.lim('writeChars', text); return null;
    },
    run(a, act, c) {
      const t = c.scope.target;
      if (!t.props.writable) return { status: 'fail', text: `You cannot write on ${t.name}.` };
      let cur = t.text ? String(t.text) : '';
      cur = (cur ? cur + '\n' : '') + `[t${this.w.meta.tick}] ${a.name}: ${c.scope.event.text}`;
      const wcap = this.limits().writeBufferChars;
      if (wcap != null && cur.length > wcap) cur = cur.slice(cur.length - wcap);
      t.text = cur;
      return { status: 'ok', text: `You write on ${t.name}.` };
    }
  },
  say: {
    prep(a, act, c) { const t = act.text != null ? act.text : (act.message != null ? act.message : (act.content != null ? act.content : act.say)); if (t == null || !String(t).trim()) return 'Say what? Provide "text".'; c.scope.event.text = this.lim('speechChars', t); return null; },
    run(a, act, c) { return speak.call(this, a, c, false); }
  },
  shout: {
    prep(a, act, c) { return VERBS.say.prep.call(this, a, act, c); },
    run(a, act, c) { return speak.call(this, a, c, true); }
  },
  whisper: {
    prep(a, act, c) {
      const to = act.to != null ? act.to : (act.target != null ? act.target : act.recipient);
      if (to == null || to === '') return 'Whisper to whom? Provide "to".';
      const r = this.findThing(a, to, { entities: false, doors: false }); if (!r) return `There is no one called "${trunc(to, 30)}" close enough.`;
      const t = act.text != null ? act.text : (act.message != null ? act.message : act.content);
      if (t == null || !String(t).trim()) return 'Whisper what? Provide "text".';
      c.scope.target = r; c.scope.event.text = this.lim('speechChars', t); c.scope.event.to = r.id; return null;
    },
    run(a, act, c) {
      const r = c.scope.target, text = c.scope.event.text;
      this.perceive(r.id, `${a.name} whispers to you: "${text}"`, 'whisper');
      for (const o of this.agentsIn(a.room)) if (o !== a && o !== r && this.agentVisible(o, a)) this.perceive(o.id, `${a.name} whispers something to ${r.name}.`, 'notice');
      this.event({ type: 'whisper', actor: a.id, target: r.id, room: a.room, text, private: true });
      return { status: 'ok', text: `You whisper to ${r.name}: "${text}"` };
    }
  },
  combine: {
    prep(a, act, c) {
      const err = needEntity(this, a, act, c); if (err) return err;
      const w = act.with != null ? act.with : (act.item != null && act.item !== act.target ? act.item : act.other);
      if (w == null || w === '') return 'Combine with what? Provide "with".';
      const it = this.findThing(a, w, { agents: false, doors: false }); if (!it) return this._notFound(a, w);
      if (it === c.scope.target) return 'You cannot combine something with itself.';
      c.scope.item = it; return null;
    },
    run(a, act, c) {
      const t = c.scope.target, it = c.scope.item;
      const m = (e, ref) => typeof ref === 'string' && ref.startsWith('cap:')
        ? Object.prototype.hasOwnProperty.call(e.props || {}, ref.slice(4)) && e.props[ref.slice(4)] === true
        : e.id === ref || (e.tags || []).includes(ref);
      if ((t.holder && t.holder !== a.id) || (it.holder && it.holder !== a.id)) return { status: 'fail', text: 'You cannot combine something another inhabitant is holding.' };
      const rec = this.w.recipes.find(r => (!r.episode || this.w.episodes[r.episode]?.status === 'active') && ((m(t, r.a) && m(it, r.b)) || (m(t, r.b) && m(it, r.a))));
      if (!rec) return { status: 'none', soft: true, text: `Combining ${t.name} and ${it.name} produces nothing.` };
      if (rec.if && !Expr.truthy(Expr.evaluate(rec.if, c))) return { status: 'fail', text: Expr.tpl(rec.fail || 'Something is missing for that.', c) };
      if (rec.consume !== false) { delete this.w.entities[t.id]; delete this.w.entities[it.id]; this.event({ type: 'destroy', target: t.id, room: a.room, text: t.name }); this.event({ type: 'destroy', target: it.id, room: a.room, text: it.name }); }
      EFFECTS.spawn.call(this, { spawn: rec.result, to: 'actor' }, c);
      if (rec.do) this.runEffects(rec.do, c, 0);
      const sp = c.scope.spawned;
      return { status: 'ok', text: Expr.tpl(rec.msg || `You combine ${t.name} and ${it.name} and get ${sp ? sp.name : 'something new'}.`, c) + (sp ? ` (${sp.name} is now with you.)` : '') };
    }
  },
  // What an agent may create is the world's declaration (capabilities() and limits()),
  // never the engine's: who may create, where, with which props, with or without rules,
  // and how long the fields may be.
  create: {
    prep(a, act, c) {
      const caps = this.capabilities();
      if (caps.allowCreate === false || (caps.allowCreate === 'author' && !a.canAuthor)) return 'Creating objects is not allowed in this world.';
      const name = act.name != null ? act.name : (act.target != null ? act.target : act.object);
      if (name == null || !String(name).trim()) return 'Create what? Provide "name" (and optionally desc, text, shape, props).';
      const mode = caps.allowAgentRules;
      if (act.rules && !(mode === 'all' || (mode === 'author' && a.canAuthor))) return mode === 'author' ? 'Only author agents can create objects with rules.' : 'Creating objects with rules is not allowed in this world.';
      if (act.rules) { const errs = []; checkRules(act.rules, 'rules', errs); if (errs.length) return 'Invalid rules: ' + errs.join('; '); }
      c.scope.event.text = this.lim('createNameChars', name); return null;
    },
    run(a, act, c) {
      const caps = this.capabilities(), L = this.limits();
      const props = {};
      if (act.props && typeof act.props === 'object' && !Array.isArray(act.props)) {
        const entries = Object.entries(act.props);
        const keyRe = L.createPropKeyChars == null ? /^[A-Za-z_]\w*$/ : new RegExp('^[A-Za-z_]\\w{0,' + Math.max(0, L.createPropKeyChars - 1) + '}$');
        for (const [k, v] of (L.createMaxProps == null ? entries : entries.slice(0, L.createMaxProps))) {
          const scalar = v == null || ['string', 'number', 'boolean'].includes(typeof v);
          const structured = caps.createStructuredProps && v && typeof v === 'object';
          if (!keyRe.test(k) || (!scalar && !structured)) continue;
          props[k] = typeof v === 'string' ? this.lim('createPropValueChars', v) : (structured ? clone(v) : v);
        }
      }
      if (props.takeable == null) props.takeable = true;
      const mode = caps.allowAgentRules;
      const mayRule = mode === 'all' || (mode === 'author' && a.canAuthor);
      const spec = { name: this.lim('createNameChars', act.name || act.target || act.object), desc: this.lim('createDescChars', act.desc || act.description || ''), text: act.text != null ? this.lim('createTextChars', act.text) : null, shape: act.shape ? this.lim('createShapeChars', String(act.shape)) : 'box', props, author: a.id, rules: mayRule ? act.rules : undefined };
      const where = (caps.createAnywhere && act.room && this.w.rooms[act.room]) ? act.room : 'room';
      EFFECTS.spawn.call(this, { spawn: spec, in: where }, c);
      const e = c.scope.spawned; c.scope.target = e;
      this.event({ type: 'create', actor: a.id, target: e.id, room: a.room, text: e.name });
      return { status: 'ok', text: `You create ${e.name} (id: ${e.id}).` };
    }
  },
  define_rule: {
    prep(a, act, c) {
      const mode = this.capabilities().allowAgentRules;
      if (!(mode === 'all' || (mode === 'author' && a.canAuthor))) return 'You are not allowed to create rules in this world.';
      if (!act.rule || typeof act.rule !== 'object') return 'Provide "rule" (an object with on, if, do).';
      const errs = []; checkRules([act.rule], 'rule', errs); if (errs.length) return 'Invalid rule: ' + errs.join('; ');
      if (act.scope && !this.get(act.scope)) return 'Scope does not exist: ' + act.scope;
      return null;
    },
    run(a, act) { const id = this.addRule(act.rule, act.scope || null, a.id); return { status: 'ok', text: `Rule "${id}" created.` }; }
  }
}
;

export function speak(a, c, shout) {
  const text = c.scope.event.text; const loud = shout ? 7 : 3;
  const intelligible = [];
  const heard = this.propagate(a.room, loud, null, {
    exclude: [a.id], communication: true,
    fmt: (o, dd, dir, margin) => {
      if (dd === 0 || margin >= 2) intelligible.push(o.id);
      const met = this.mind(o.id).met[a.id];
      if (dd === 0) return `${this.agentVisible(o, a) || met ? a.name : 'A voice'} ${shout ? 'shouts' : 'says'}: "${text}"`;
      const who = met ? a.name + "'s voice" : 'a voice';
      return margin >= 2 ? `From ${dir} comes ${who}: "${text}"` : `You hear ${shout ? 'muffled shouting' : 'muffled voices'} from ${dir}.`;
    }
  }, c);
  c.scope.event.intelligible = intelligible;
  a.stats.says++;
  this.event({ type: 'say', actor: a.id, room: a.room, text, loud, shout: !!shout, heard, intelligible });
  return { status: 'ok', text: `You ${shout ? 'shout' : 'say'}: "${text}"` };
}
