// src/app/harness/human.js
// The user's own place in the house: taking over an inhabitant, spawning one's own character,
// giving it back or removing it. A character of the user is answered by the user alone, and the
// harness does not change it.

import { App } from '../app.js';
import { clone } from '../api.js';
import { H } from './core.js';

const taken = new Map();   // id -> { previous, spawned, world, seed, at }

// The characters of the user survive a reload of the page (the run is resumed from the resume bar):
// the registry is kept in the session storage of the tab. An entry that no longer holds is dropped
// by live(), so a stale one never protects an inhabitant that is not the user's any more.
const STORE = 'hal_en.human';
function load() {
  try {
    const list = JSON.parse(sessionStorage.getItem(STORE) || '[]');
    if (!Array.isArray(list)) return;
    for (const t of list) {
      if (t && typeof t.id === 'string' && t.previous && typeof t.previous === 'object' && !Array.isArray(t.previous)) {
        taken.set(t.id, { previous: t.previous, spawned: !!t.spawned, world: t.world, seed: t.seed, at: t.at });
      }
    }
  } catch (e) { /* no storage, or a damaged entry: this session starts without characters of the user */ }
}
function save() {
  try { sessionStorage.setItem(STORE, JSON.stringify([...taken].map(([id, t]) => Object.assign({ id }, t)))); }
  catch (e) { /* private mode or quota: the page keeps working, the registry is not kept across a reload */ }
}
load();

// The characters of the user in the world that is loaded now. An entry that no longer holds (the
// world was replaced by another one, or the controller is not manual any more) is dropped. A
// restart keeps them: the same world, the same inhabitants, the same controllers.
function live() {
  const E = App.E, out = [];
  if (!E) return out;
  let dropped = false;
  for (const [id, t] of [...taken]) {
    const a = E.w.agents[id];
    if (!a || (a.controller || {}).type !== 'manual' || E.w.meta.name !== t.world || E.w.meta.seed !== t.seed) { taken.delete(id); dropped = true; continue; }
    out.push({ id, name: a.name, room: a.room, roomName: (E.w.rooms[a.room] || {}).name || null, spawned: !!t.spawned, previous: clone(t.previous), since: t.at,
      waiting: (App.st.manualQ || []).some(q => q.agent.id === id) });
  }
  if (dropped) save();
  return out;
}
function info(id) { return live().find(x => x.id === id) || null; }
function after() {
  App.renderAgents(); App.renderFilters(); App.view.refresh(); App.saveSetup();
  if (typeof App.expState === 'function') { App.expState().peopleSig = ''; if (App.st.tab === 'experiment') App.renderExpPeople(); }
  save();
  H.emit('human', live());
}
function refuse(err) { return H.fail('failed', err && err.message ? err.message : String(err)); }

// Answer in the place of an inhabitant from the next tick: its controller becomes "manual" and the
// one it had is remembered.
function takeover(id) {
  const E = App.E, a = E.w.agents[id];
  if (!a) throw H.fail('refused', 'there is no inhabitant with id "' + id + '" (the inhabitants: ' + Object.keys(E.w.agents).join(', ') + ')');
  if (live().some(x => x.id === id)) throw H.fail('refused', a.name + ' is already the character of the user');
  const previous = clone(a.controller || { type: 'bot' });
  taken.set(id, { previous, spawned: false, world: E.w.meta.name, seed: E.w.meta.seed, at: new Date().toISOString() });
  E.setController(id, { type: 'manual' });
  after();
  return info(id);
}

function giveBack(id) {
  const E = App.E;
  live();
  const t = taken.get(id), a = E.w.agents[id];
  if (!t || !a) throw H.fail('refused', id + ' is not a character of the user');
  E.setController(id, clone(t.previous));
  taken.delete(id);
  after();
  return { id, name: a.name, controller: clone(E.w.agents[id].controller) };
}

// Enter the house as a character of one's own. It is applied at once, also while a tick is in progress
// (the character acts from the next tick).
function spawn(o) {
  o = o || {};
  const E = App.E;
  let i = 1;
  while (E.get(i === 1 ? 'you' : 'you_' + i)) i++;
  const id = i === 1 ? 'you' : 'you_' + i;
  const spec = { id, name: o.name || 'YOU', shape: o.shape || 'sphere', controller: { type: 'manual' } };
  if (o.room) spec.room = o.room;
  for (const k of ['goal', 'persona']) if (o[k] != null) spec[k] = o[k];
  try { E.addAgent(spec); } catch (e) { throw refuse(e); }
  App.colorOf(id);
  taken.set(id, { previous: { type: 'bot' }, spawned: true, world: E.w.meta.name, seed: E.w.meta.seed, at: new Date().toISOString() });
  after();
  return info(id);
}

// Remove the character the user spawned (one taken over is given back, not removed).
function remove(id) {
  const E = App.E;
  live();
  const t = taken.get(id), a = E.w.agents[id];
  if (!t || !a) throw H.fail('refused', id + ' is not a character of the user');
  if (!t.spawned) throw H.fail('refused', a.name + ' was taken over, not spawned: give it back (human.give-back)');
  // a turn that waits for its reply is dropped with it
  for (const q of [...(App.st.manualQ || [])]) {
    if (q.agent.id !== id) continue;
    App.st.manualQ.splice(App.st.manualQ.indexOf(q), 1);
    q.resolve({ decision: { think: '(the character was removed before the reply)', action: { do: 'wait' } }, meta: { cancelled: true } });
  }
  E.removeAgent(id); delete App.sim.bots[id];
  taken.delete(id);
  if (typeof App.showManual === 'function') App.showManual();
  after();
  return { removed: id, name: a.name };
}

function observe(id) {
  const E = App.E, mine = live();
  const who = id || (mine[0] && mine[0].id);
  if (!who || !E.w.agents[who]) throw H.fail('refused', 'the user has no character with id "' + (id || '(any)') + '" in this world');
  const obs = E.preview(who);
  return { id: who, name: E.w.agents[who].name, tick: E.w.meta.tick, observation: obs, as_sent: E.agentView(obs) };
}

const human = { live, takeover, giveBack, spawn, remove, observe };
H.setHumanIds(() => live().map(x => x.id));

H.def('human.list', 'The characters of the user in the world that is loaded: the ones taken over (with the controller they had) and the ones spawned.', {}, () => live(), { writes: false });
H.def('human.takeover', 'TAKE OVER: the user answers in the place of an inhabitant from the next tick. The harness does not answer for it and does not change it.', { id: ['string', true, null, 'the inhabitant id'] }, a => human.takeover(a.id));
H.def('human.give-back', 'GIVE BACK: the inhabitant the user took over goes back to the controller it had.', { id: ['string', true, null, 'the inhabitant id'] }, a => human.giveBack(a.id));
H.def('human.spawn', 'SPAWN ME: the user enters the house as a character of their own, at once (also while a tick is in progress). The harness does not answer for it and does not change it.', {
  name: ['string', false, 'YOU', 'the name of the character'], room: ['string', false, null, 'the room it enters (the spawn room by default)'],
  shape: ['string', false, 'sphere', 'its shape'], goal: ['string', false, null, 'its goal'], persona: ['string', false, null, 'its persona'],
}, a => human.spawn(a));
H.def('human.remove', 'REMOVE ME: the character the user spawned leaves the house.', { id: ['string', true, null, 'the inhabitant id'] }, a => human.remove(a.id));
H.def('human.observe', 'What the character of the user perceives now (the first one by default): its observation, and the same as a model would receive it.', { id: ['string', false, null, 'the inhabitant id'] }, a => human.observe(a.id), { writes: false });

export { human };
