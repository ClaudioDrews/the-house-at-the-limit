// src/app/harness/panel.js
// The strip of the harness: what the user sees when a harness drives the house, and the controls the
// user has over it — ALLOW MODELS, STOP & HOLD / RELEASE, TAKE OVER, SPAWN ME, GIVE BACK, REMOVE ME.
// It is hidden while no harness is attached and the user has no character.

import { App } from '../app.js';
import { $, esc } from '../util/dom.js';
import { H } from './core.js';
import { human } from './human.js';

let sig = '';
let lastTop = -1;
// The manual dialog starts below the strip: its height is told to the page as --hb-h.
function setTop(px) {
  if (px === lastTop) return;
  lastTop = px;
  document.documentElement.style.setProperty('--hb-h', px + 'px');
}

function build() {
  const bar = $('#harnessBar');
  if (!bar || bar.dataset.built) return;
  bar.innerHTML = '<span id="hbWho"></span><span id="hbLast" class="muted"></span>'
    + '<button id="hbModels" title="let the harness call models at a remote provider (that costs)">ALLOW MODELS: OFF</button>'
    + '<button id="hbHold" title="stop the simulation: the harness may only read until you release it">STOP &amp; HOLD</button>'
    + '<select id="hbTake" title="answer in the place of this inhabitant from the next tick"></select>'
    + '<button id="hbSpawn" title="enter the house as a character of your own">SPAWN ME</button>'
    + '<span id="hbMine"></span>';
  bar.dataset.built = '1';
  const complain = err => App.toast(err && err.message ? err.message : String(err));
  bar.addEventListener('click', e => {
    const b = e.target.closest ? e.target.closest('button') : null;
    if (!b || !bar.contains(b)) return;
    try {
      if (b.id === 'hbModels') { H.state.allowPaid = !H.state.allowPaid; H.emit('allowPaid', H.state.allowPaid); }
      else if (b.id === 'hbHold') { if (H.state.held) H.release(); else H.hold('the user stopped the simulation'); }
      else if (b.id === 'hbSpawn') human.spawn({});
      else if (b.dataset.hb === 'back') human.giveBack(b.dataset.id);
      else if (b.dataset.hb === 'remove') human.remove(b.dataset.id);
    } catch (err) { complain(err); }
    render();
  });
  bar.addEventListener('change', e => {
    if (e.target.id !== 'hbTake' || !e.target.value) return;
    try { human.takeover(e.target.value); } catch (err) { complain(err); }
    e.target.value = '';
    render();
  });
}

function render() {
  build();
  const bar = $('#harnessBar');
  if (!bar) return;
  const attached = H.isAttached(), held = H.state.held, mine = human.live(), E = App.E;
  const show = attached || held || mine.length > 0;
  if (bar.hidden === show) bar.hidden = !show;
  if (!show) { sig = ''; setTop(0); return; }
  const last = H.activity(1)[0];
  const ids = E ? Object.keys(E.w.agents).filter(id => !mine.some(m => m.id === id)) : [];
  const mineSig = mine.map(m => m.id + '|' + m.name + '|' + m.spawned + '|' + m.waiting).join(';');
  const takeSig = ids.join(',');
  const who = attached ? H.state.attached.who + '|' + H.state.attached.via : '';
  const next = [attached, held, H.state.allowPaid, who, held ? H.state.heldReason : '', last ? last.seq : 0, mineSig, takeSig].join('#');
  if (next === sig) return;
  sig = next;
  setTop(bar.offsetHeight);
  $('#hbWho').textContent = (attached ? '◆ HARNESS · ' + H.state.attached.who + ' · ' + H.state.attached.via : '◆ YOU') + (held ? ' · HELD (' + H.state.heldReason + ')' : '');
  $('#hbLast').textContent = last ? last.name + (last.ok ? ' ✓' : ' ✗ ' + (last.error || '')) + ' · ' + last.ms + ' ms' : '';
  const models = $('#hbModels');
  models.hidden = !attached;
  models.textContent = 'ALLOW MODELS: ' + (H.state.allowPaid ? 'ON' : 'OFF');
  models.classList.toggle('on', H.state.allowPaid);
  const hold = $('#hbHold');
  hold.hidden = !attached && !held;
  hold.textContent = held ? 'RELEASE' : 'STOP & HOLD';
  hold.classList.toggle('on', held);
  const take = $('#hbTake');
  take.hidden = !ids.length;
  if (take.dataset.sig !== takeSig) {
    take.dataset.sig = takeSig;
    take.innerHTML = '<option value="">TAKE OVER…</option>' + ids.map(id => '<option value="' + esc(id) + '">' + esc(App.nameOf(id)) + '</option>').join('');
  }
  $('#hbSpawn').hidden = mine.some(m => m.spawned);
  renderMine(mine);
}

// The characters of the user. The buttons are rebuilt only when the characters themselves change. A redraw
// for anything else (a command of the harness, a turn that ends) leaves them where they are: the strip is
// drawn again while a click is on its way (the page tells the harness what the user did first), and a button
// that is replaced on the way loses the click, and the keyboard focus with it.
function renderMine(mine) {
  const box = $('#hbMine');
  const shape = mine.map(m => m.id + '|' + m.spawned).join(';');
  if (box.dataset.sig !== shape) {
    box.dataset.sig = shape;
    box.innerHTML = mine.map(m => '<span class="hbYou"><span data-hb-you="' + esc(m.id) + '"></span>'
      + ' <button data-hb="back" data-id="' + esc(m.id) + '" title="give it back to the controller it had">GIVE BACK</button>'
      + (m.spawned ? ' <button data-hb="remove" data-id="' + esc(m.id) + '" title="remove your character from the house">REMOVE ME</button>' : '') + '</span>').join('');
  }
  for (const el of box.querySelectorAll('[data-hb-you]')) {
    const m = mine.find(x => x.id === el.dataset.hbYou);
    const text = m ? 'YOU: ' + m.name + (m.waiting ? ' · your turn' : '') : '';
    if (el.textContent !== text) el.textContent = text;
  }
}

// The strip is part of the interface: its controls are the commands the harness has for them.
H.cover('harness', [
  ['#hbModels', 'harness.allow-paid'], ['#hbHold', 'harness.hold', 'RELEASE is harness.release'], ['#hbTake', 'human.takeover'],
  ['#hbSpawn', 'human.spawn'], ['#harnessBar [data-hb="back"]', 'human.give-back'], ['#harnessBar [data-hb="remove"]', 'human.remove'],
]);

H.onReady(() => {
  build(); render();
  H.on(() => render());
  setInterval(render, 600);
});
