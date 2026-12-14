// src/app/harness/commands-view.js
// The commands of the view: the view modes, the person views, the camera, the gestures on the
// canvas, the inspector, the options of the toolbar and of SETTINGS, the layout and the tabs.

import { App } from '../app.js';
import { $, $$, LS } from '../util/dom.js';
import { H } from './core.js';

const MODES = ['plan', 'iso', 'pov', 'third'];
const CAMS = ['left', 'right', 'up', 'down', 'in', 'out', 'reset'];
const KINDS = ['agent', 'entity', 'room', 'door'];

function viewState() {
  const v = App.view || {}, st = App.st, cs = getComputedStyle(document.documentElement);
  return {
    mode: v.mode || null, pov: v.pov || null, person: !!(v.personMode && v.personMode()), personMode: st.personMode || 'pov',
    selected: st.selected || null, labels: !!v.showLabels, secrets: !!v.showSecrets,
    crt: !$('#crt').classList.contains('off'), layout: st.layout || 'stack', compact: App.isCompact(),
    tab: st.tab || null, split: cs.getPropertyValue('--split').trim(), splitX: cs.getPropertyValue('--split-x').trim(),
    canvas: v.canvas ? { width: v.canvas.clientWidth, height: v.canvas.clientHeight } : null,
    participants: typeof App.personIds === 'function' ? App.personIds() : [],
  };
}

function needAgent(id) {
  const ids = typeof App.personIds === 'function' ? App.personIds() : [];
  if (ids.indexOf(id) < 0) throw H.fail('refused', 'the view follows none with id "' + id + '" (it draws: ' + (ids.join(', ') || 'nobody') + ')');
}

H.def('view.state', 'The view as it is: the mode, who is followed, the selection, the options, the layout, the tab, the size of the canvas.', {}, () => viewState(), { writes: false });

H.def('view.mode', 'The view mode: plan or iso (the free camera) or pov / third on an inhabitant (the toolbar and the modes over the view).', { mode: ['string', true, null, "'plan' | 'iso' | 'pov' | 'third'"], agent: ['string', false, null, 'the inhabitant to follow in a person view; the current one by default'] }, a => {
  if (MODES.indexOf(a.mode) < 0) throw H.fail('bad_args', 'unknown view mode: ' + a.mode + ' (plan, iso, pov, third)');
  if (a.mode === 'pov' || a.mode === 'third') {
    if (a.agent) needAgent(a.agent);
    if (!App.personView(a.mode, a.agent || undefined)) throw H.fail('refused', 'there is no participant to follow');
  } else App.setViewMode(a.mode);
  return viewState();
});

H.def('view.person', 'Follow an inhabitant in first or third person (the bar of the participant, SEE FROM HERE, the VIEW button of a card). Without an inhabitant, the one the bar shows.', { agent: ['string', false, null, 'inhabitant id'], mode: ['string', false, null, "'pov' | 'third'; the mode in use by default"] }, a => {
  if (a.mode && a.mode !== 'pov' && a.mode !== 'third') throw H.fail('bad_args', 'a person view is "pov" or "third"');
  if (a.agent) needAgent(a.agent);
  if (!App.personView(a.mode || App.st.personMode || 'pov', a.agent || undefined)) throw H.fail('refused', 'there is no participant to follow');
  return viewState();
});

H.def('view.person-step', 'Previous (d = -1) or next (d = 1) participant, in the person view in use (the arrows of the bar, the keys [ and ]).', { d: ['number', true, null, '-1 or 1'] }, a => {
  if (a.d !== -1 && a.d !== 1) throw H.fail('bad_args', 'd is -1 (previous) or 1 (next)');
  if (!App.personIds().length) throw H.fail('refused', 'there is no participant to follow');
  App.personStep(a.d);
  return viewState();
});

H.def('view.person-nth', 'Follow the n-th inhabitant of the world in the person view in use (the keys 1 to 9).', { n: ['number', true, null, '1 to 9'] }, a => {
  const ids = Object.keys(App.E.w.agents), id = ids[Math.floor(a.n) - 1];
  if (!id) throw H.fail('refused', 'there is no inhabitant number ' + a.n + ' (the world has ' + ids.length + ')');
  App.personView(App.st.personMode || 'pov', id);
  return viewState();
});

H.def('view.exit-person', 'Leave the person view and go back to the free view (BACK, the key Esc in a person view).', {}, () => { App.exitPov(); return viewState(); });
H.def('view.escape', 'What the key Esc does: leave the person view, or close the inspector.', {}, () => { if (App.view.personMode()) App.exitPov(); else App.closeInspector(); return viewState(); });

H.def('view.camera', 'One step of the camera (the pad of the view, the arrow keys, + and -, 0).', { action: ['string', true, null, "'left' | 'right' | 'up' | 'down' | 'in' | 'out' | 'reset'"] }, a => {
  if (CAMS.indexOf(a.action) < 0) throw H.fail('bad_args', 'unknown camera step: ' + a.action + ' (left, right, up, down, in, out, reset)');
  App.camNudge(a.action);
  return viewState();
});

// A gesture on the canvas, in CSS pixels from its top-left corner. The events go through the
// handlers of the view itself; they are not trusted events, so the page does not take them for the user.
H.def('view.canvas', 'A gesture on the view, in CSS pixels from its top-left corner. click {x, y}: picks what is under the point (an inhabitant, an object, a room, a door), as a click does. drag {x, y, dx, dy}: pans the free camera, rotates it with rotate:true, and looks around in a person view. zoom {delta}: one wheel notch, positive zooms out (negative zooms in).', {
  action: ['string', true, null, "'click' | 'drag' | 'zoom'"],
  x: ['number', false, null, 'where the gesture starts (the centre of the view by default)'],
  y: ['number', false, null, 'where the gesture starts (the centre of the view by default)'],
  dx: ['number', false, 0, 'how far a drag goes, horizontally'],
  dy: ['number', false, 0, 'how far a drag goes, vertically'],
  rotate: ['boolean', false, false, 'a drag rotates instead of panning (shift or right button)'],
  delta: ['number', false, 0, 'the wheel delta of a zoom (100 is one notch out, -100 one notch in)'],
}, a => {
  const el = $('#gl');
  if (!el) throw H.fail('refused', 'the view has no canvas');
  const r = el.getBoundingClientRect();
  const px = a.x == null ? r.width / 2 : a.x, py = a.y == null ? r.height / 2 : a.y;
  if (!(px >= 0 && py >= 0 && px <= r.width && py <= r.height)) throw H.fail('bad_args', 'the point (' + px + ', ' + py + ') is outside the view (' + Math.round(r.width) + ' x ' + Math.round(r.height) + ')');
  const fire = (type, x, y) => el.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, composed: true, pointerId: 91, pointerType: 'mouse', isPrimary: true,
    clientX: r.left + x, clientY: r.top + y, button: 0, buttons: type === 'pointerup' ? 0 : 1, shiftKey: !!a.rotate,
  }));
  if (a.action === 'click') { fire('pointerdown', px, py); fire('pointerup', px, py); }
  else if (a.action === 'drag') {
    const steps = Math.max(2, Math.min(24, Math.ceil(Math.hypot(a.dx, a.dy) / 12)));
    fire('pointerdown', px, py);
    for (let i = 1; i <= steps; i++) fire('pointermove', px + a.dx * i / steps, py + a.dy * i / steps);
    fire('pointerup', px + a.dx, py + a.dy);
  } else if (a.action === 'zoom') {
    el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: r.left + px, clientY: r.top + py, deltaY: a.delta }));
  } else throw H.fail('bad_args', 'unknown gesture: ' + a.action + ' (click, drag, zoom)');
  return viewState();
});

function inspectorData() {
  const title = $('#iTitle').textContent, text = $('#iBody').textContent;
  let data = null;
  try { data = JSON.parse(text); } catch (e) { data = null; }
  return { title, data: data === null ? text : data };
}

H.def('view.inspect', 'Open the inspector on an inhabitant, an object, a room or a door: its true state, as clicking it in the view does.', { kind: ['string', true, null, "'agent' | 'entity' | 'room' | 'door'"], id: ['string', true, null, 'the id'] }, a => {
  if (KINDS.indexOf(a.kind) < 0) throw H.fail('bad_args', 'the inspector shows an agent, an entity, a room or a door');
  const E = App.E, map = { agent: E.w.agents, entity: E.w.entities, room: E.w.rooms, door: E.w.doors };
  if (!map[a.kind][a.id]) throw H.fail('refused', 'there is no ' + a.kind + ' with id "' + a.id + '"');
  App.inspect(a.kind, a.id);
  return Object.assign({ kind: a.kind, id: a.id }, inspectorData());
});

H.def('view.inspect-followed', 'Open the inspector on the participant the view follows (the name in the bar of the participant).', {}, () => {
  const id = App.view.pov;
  if (!id) throw H.fail('refused', 'the view follows nobody');
  App.inspect('agent', id);
  return Object.assign({ kind: 'agent', id }, inspectorData());
});

H.def('view.close-inspector', 'Close the inspector (the x of the inspector).', {}, () => { App.closeInspector(); return viewState(); });

H.def('view.journal', 'The personal journal of the first-person view: what the participant followed has perceived so far.', {}, () => ({ pov: App.view.pov || null, text: $('#journal').textContent }), { writes: false });

const option = (name, title, fn) => H.def(name, title, { on: ['boolean', true, null, 'true to turn it on, false to turn it off'] }, a => { fn(a.on); return viewState(); });
option('view.labels', 'The names of the objects in the view (LABELS, SETTINGS).', on => App.setLabels(on));
option('view.secrets', 'Show the hidden passages, for the observer only (SECRETS, SETTINGS).', on => App.setSecrets(on));
option('view.crt', 'The CRT effect over the page (CRT, SETTINGS).', on => App.setCrt(on));

H.def('view.layout', 'The layout: "stack" (the view above the panels) or "side" (the view on the left, the panels on the right) (SIDE, SETTINGS).', { mode: ['string', true, null, "'stack' | 'side'"] }, a => {
  if (a.mode !== 'stack' && a.mode !== 'side') throw H.fail('bad_args', 'the layout is "stack" or "side"');
  App.setLayout(a.mode);
  return viewState();
});

H.def('view.split', 'The size of the view in percent of the main area (the bar between the view and the panels): 15 to 88 stacked, 20 to 80 side by side.', { percent: ['number', true, null, 'the percentage'] }, a => {
  const side = App.st.layout === 'side' && !App.isCompact();
  const pct = Math.max(side ? 20 : 15, Math.min(side ? 80 : 88, a.percent));
  const key = side ? 'splitX' : 'split', value = pct.toFixed(1) + '%';
  document.documentElement.style.setProperty(side ? '--split-x' : '--split', value);
  LS.set(key, value);
  if (typeof App.refitView === 'function') App.refitView();
  return viewState();
});

H.def('view.tab', 'Show a tab of the panels (on a phone the view is a tab too).', { tab: ['string', true, null, 'view, log, agents, world, data, lab, experiment, inspect, replay, help or settings'] }, a => {
  const tabs = $$('#tabs button').map(b => b.dataset.tab);
  if (tabs.indexOf(a.tab) < 0) throw H.fail('bad_args', 'unknown tab: ' + a.tab + ' (the tabs: ' + tabs.join(', ') + ')');
  App.showTab(a.tab);
  return viewState();
});

H.cover('view', [
  ['#vPlan', 'view.mode'], ['#v3d', 'view.mode'], ['#vPov', 'view.mode'], ['#vThird', 'view.mode'],
  ['#viewModes [data-view]', 'view.mode'],
  ['#vSecrets', 'view.secrets'], ['#vLabels', 'view.labels'], ['#vCrt', 'view.crt'], ['#vSide', 'view.layout'],
  ['#pvPrev', 'view.person-step'], ['#pvState', 'view.inspect-followed'], ['#pvNext', 'view.person-step'],
  ['#pvFirst', 'view.person'], ['#pvThird', 'view.person'], ['#povBtn', 'view.exit-person'],
  ['#camPad [data-cam]', 'view.camera'], ['#iPov', 'view.person'], ['#iClose', 'view.close-inspector'],
  ['#splitter', 'view.split'], ['#gl', 'view.canvas', 'a click picks what is under the point; view.inspect opens the inspector on a known inhabitant, object, room or door'], ['#tabs [data-tab]', 'view.tab'],
]);
// SETTINGS lists the options of the interface in one place: each one is the command of the shortcut it stands for.
H.cover('settings', [
  ['#setSpeed', 'run.speed'], ['#setLabels', 'view.labels'], ['#setSecrets', 'view.secrets'], ['#setCrt', 'view.crt'],
  ['#setPrompts', 'log.prompts'], ['#setRules', 'log.rules'], ['#setAuto', 'log.auto'], ['#setSide', 'view.layout'],
]);
// The keys of the keyboard do what the controls do.
H.cover('keys', [
  ['key:Escape', 'view.escape'], ['key:Space', 'run.toggle'], ['key:n', 'run.step'], ['key:1-9', 'view.person-nth'],
  ['key:[', 'view.person-step'], ['key:]', 'view.person-step'],
  ['key:ArrowLeft', 'view.camera'], ['key:ArrowRight', 'view.camera'], ['key:ArrowUp', 'view.camera'], ['key:ArrowDown', 'view.camera'],
  ['key:+', 'view.camera'], ['key:-', 'view.camera'], ['key:0', 'view.camera'],
]);
