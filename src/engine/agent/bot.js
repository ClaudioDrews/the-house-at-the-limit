// src/engine/agent/bot.js
// Derived from the EN-10.3.1 single-file build.

import { RNG } from './../core/constants.js';
import { clone, hashStr, trunc } from './../util/index.js';



// ---------------- bot agent (no LLM; uses only its observation) ----------------
export const BOT_SAY = ['Hello, {who}. Have you explored this part of the house?', 'Does anyone know where the closed doors lead?', '{who}, I found strange things around here.', 'I heard there are secret passages. Do you believe it?', 'I will keep exploring. If I find something, I will tell you.', 'What are you looking for, {who}?'];

export const BOT_WRITE = ['I was here. The house looks bigger on the inside.', 'Note for whoever comes next: examine everything twice.', 'No secret passage found so far.', 'Someone left an echo on the Archive shelves.', 'If you hear a bell, someone is calling.'];

export class Bot {
  // EN-10.2.4 (#6): the agent gets its own stream (isolated from the world and from the other agents)
  constructor(id, seed, rng) { this.rng = rng || new RNG((hashStr(id) ^ (seed >>> 0)) >>> 0); this.tried = new Set(); this.lastRead = ''; this.invSig = null; this.uses = {}; this.locked = {}; }
  state() { return { s: this.rng.s, tried: [...this.tried], lastRead: this.lastRead, invSig: this.invSig, uses: this.uses, locked: this.locked }; }
  restore(st) { if (!st) return this; this.rng.s = st.s >>> 0; this.tried = new Set(st.tried || []); this.lastRead = st.lastRead || ''; this.invSig = st.invSig == null ? null : st.invSig; this.uses = clone(st.uses) || {}; this.locked = clone(st.locked) || {}; return this; }
  decide(obs) {
    const d = this._decide(obs);
    // forecast questions (meta.forecasts): the bot states an uninformed 0.5 so its action is not blocked
    const a = d && d.action;
    if (a && !d.forecast && !d.forecasts && Array.isArray(obs.forecasts)) {
      const qs = obs.forecasts.filter(q => q.verb === a.do && q.target === a.target);
      if (qs.length) {
        d.forecast = { id: qs[0].id, p: 0.5 };
        const extra = qs.slice(1).filter(q => q.required !== false).map(q => ({ id: q.id, p: 0.5 }));
        if (extra.length) d.forecasts = extra;
      }
    }
    return d;
  }
  _decide(obs) {
    if (obs.meeting) {
      const options = [...obs.meeting].sort((a,b) => a.name.localeCompare(b.name));
      const pick = options.find(r => /common|central/i.test(r.name)) || options[0];
      return {think:'I will choose the most obvious shared landmark.', action:{do:'choose',to:pick.id}};
    }
    if (obs.forecasts?.some(q => q.id === 'ordinary') && obs.see.some(e=>e.id==='thermostat')) {
      const q = obs.forecasts[0], dial = obs.see.find(e => e.id === 'thermostat');
      if (dial && obs.tick % 3 === 2) return {think:'Change the dial and compare the next sample.', action:{do:'use',target:dial.id}};
      const lastRoll = obs.last_result?.text || '';
      const previous = /outcome (YES|NO)/.exec(lastRoll);
      const p = previous ? (previous[1]==='YES' ? 0.8 : 0.2) : 0.5;
      return {think:previous?'Repeat the measurement at the same setting.':'Test this setting.', forecast:{id:q.id,p}, action:{do:q.verb,target:q.target}};
    }
    const R = this.rng, inv = (obs.you && obs.you.holding) || [], see = obs.see || [], agents = obs.agents || [];
    const sig = inv.map(i => i.id).sort().join(',');
    if (sig !== this.invSig) { this.invSig = sig; for (const k of [...this.tried]) if (k.startsWith('usewith:')) this.tried.delete(k); }
    const lr = obs.last_result;
    if (lr && /locked|sealed/i.test(lr.text || '')) { const tg = String(lr.action || '').split(' ')[1]; if (tg) this.locked[tg] = true; }
    if (lr && lr.status === 'ok' && /^open /.test(lr.action || '')) { const tg = String(lr.action).split(' ')[1]; delete this.locked[tg]; }
    const canUse = e => { const u = this.uses[e.id]; if (!u) return true; return u.n < 3 && u.sig !== sig; };
    const markUse = e => { const u = this.uses[e.id] || { n: 0 }; u.n++; u.sig = sig; this.uses[e.id] = u; };
    if (lr && lr.status === 'ok' && /^read/.test(lr.action || '')) { const mm = String(lr.text).match(/"([^"]{3,160})"/); if (mm) this.lastRead = mm[1].split('\n').pop().replace(/^\[t\d+\][^:]*:\s*/, ''); }
    const conf = () => +(0.35 + R.next() * 0.55).toFixed(2);
    const D = (think, predict, action, note) => { const d = { think, predict, confidence: conf(), action }; if (note) d.note = note; return d; };
    const once = k => { if (this.tried.has(k)) return false; this.tried.add(k); return true; };
    let note = null;
    if (lr && lr.status === 'ok' && /passage|crack|key|seal/i.test(lr.text) && R.next() < 0.6) note = trunc(lr.text, 120);
    const heard = (obs.perceived || []).filter(p => /says:|shouts:|whispers to you/.test(p));
    if (heard.length && agents.length && R.next() < 0.45) return D('Someone spoke to me. I will answer.', 'Maybe the conversation will reveal something.', { do: 'say', text: R.pick(['I heard you. I am exploring too.', 'Interesting. What else have you seen?', 'Agreed. Let us see what happens.', 'I do not know yet. This house explains nothing.']) }, note);
    if (!obs.room.lit) {
      const light = inv.find(i => i.on === false);
      if (light && !(this.lastRead && R.next() < 0.5)) return D(`It is dark. I will switch on ${light.name}.`, 'The room will become visible.', { do: 'use', target: light.id }, note);
      if (this.lastRead && R.next() < 0.5) return D('In the dark I remember what I read. I will say it aloud.', 'Maybe something responds to the words.', { do: 'say', text: this.lastRead }, note);
    }
    for (const e of see) if (once('inspect:' + e.id)) return D(`I have not examined ${e.name} yet.`, `I will learn what ${e.name} is.`, { do: 'inspect', target: e.id }, note);
    for (const e of [...see, ...inv]) if (once('read:' + e.id) && R.next() < 0.75) return D(`Maybe something is written on ${e.name}.`, 'I will find a text, or nothing.', { do: 'read', target: e.id }, note);
    if (inv.length < 3) for (const e of see) if (once('take:' + e.id) && R.next() < 0.6) return D(`${e.name} may be useful later.`, `I will carry ${e.name}.`, { do: 'take', target: e.id }, note);
    for (const e of [...inv, ...see]) if (this.locked[e.id] && inv.length >= 1 && once('open:' + e.id + ':' + sig)) return D(`${e.name} was locked. Maybe something I carry will work.`, 'It may open, or not.', { do: 'open', target: e.id }, note);
    if (inv.length >= 2 && R.next() < 0.6) for (let i = 0; i < inv.length; i++) for (let j = i + 1; j < inv.length; j++) if (once('combine:' + inv[i].id + '+' + inv[j].id)) return D(`What if I combine ${inv[i].name} and ${inv[j].name}?`, 'Something new may appear.', { do: 'combine', target: inv[i].id, with: inv[j].id }, note);
    for (const e of [...see, ...inv]) if (canUse(e)) { markUse(e); return D(this.uses[e.id].n > 1 ? `I carry other things now. I will try ${e.name} again.` : `What happens if I use ${e.name}?`, `Maybe ${e.name} will react.`, { do: 'use', target: e.id }, note); }
    for (const h of inv) for (const e of see) if (once('usewith:' + h.id + '>' + e.id) && R.next() < 0.5) return D(`I will try ${h.name} on ${e.name}.`, 'Combinations sometimes work.', { do: 'use', target: e.id, with: h.id }, note);
    const writable = see.find(e => /book|board|notebook|ledger/i.test(e.name));
    if (writable && R.next() < 0.15) return D('I will leave a record for whoever comes next.', 'Others will be able to read it.', { do: 'write', target: writable.id, text: R.pick(BOT_WRITE) }, note);
    if (agents.length && R.next() < 0.25) { const who = R.pick(agents).name; return D(`${who} is here. I will start a conversation.`, 'Maybe they will answer.', { do: 'say', text: R.pick(BOT_SAY).replace('{who}', who) }, note); }
    if (inv.length >= 3 && R.next() < 0.3) { const x = R.pick(inv); return D(`I carry too much. I will leave ${x.name}.`, 'My hands will be free.', { do: 'drop', target: x.id }, note); }
    const exits = (obs.exits || []).filter(x => x.state !== 'locked');
    const unknown = exits.filter(x => x.to_name === '?');
    const ex = unknown.length && R.next() < 0.8 ? R.pick(unknown) : R.pick(exits);
    if (ex) return D(ex.to_name === '?' ? 'There is a passage I have not explored yet.' : `I will go to ${ex.to_name}.`, ex.to_name === '?' ? 'I will discover a new room.' : `I will arrive at ${ex.to_name}.`, { do: 'move', to: ex.door }, note);
    return D('There is nothing to do right now.', 'Nothing changes.', { do: 'wait' }, note);
  }
}
