// The application object
// Derived from the EN-10.3.1 single-file build.

import { DEFAULT_WORLD, Engine, HL, clone, trunc } from './api.js';
import { $, LS, esc } from './util/dom.js';
import { Sim } from './sim/sim.js';
import { PALETTE } from './viz/palette.js';
import { View } from './viz/view.js';

export const App = {
  E: null,
 sim: null,
 view: null,
  st: { hide: new Set(), showPrompts: false, showRules: false, auto: true, lastTick: -1, actBuf: null, colors: {}, selected: null, tab: 'log', manualQ: [], lastLine: null, personMode: 'pov', lastPerson: null, layout: 'stack', lastPane: 'log', autosave: true, autosavePending: null, modelCatalog: null, preflight: [] },
  init() {
    this.view = new View($('#gl'), this);
    this.sim = new Sim(this);
    this.bindUI();
    const saved = LS.get('world', null);
    let ok = false;
    if (saved) { try { this.loadWorld(saved, true); ok = true; } catch (e) { console.warn('invalid saved world', e); } }
    if (!ok) this.loadWorld(clone(DEFAULT_WORLD), true);
    this.renderHelp();
    this.checkResume();
    this.initLayout();
    setInterval(() => { this.updateStatus(); if (typeof this.expLive === 'function') this.expLive(false); }, 250);
    if (typeof this.initHarness === 'function') this.initHarness();
  },
  // The dialogs of the interface. A harness answers them with declared arguments (Phase 1g) instead of a native dialog.
  askText(msg, def) { try { return window.prompt(msg, def); } catch (e) { return null; } },
  askYes(msg) { try { return window.confirm(msg); } catch (e) { return false; } },
  // Replaced by the harness module when it is loaded.
  harnessHeld() { return false; },
  harnessAttached() { return false; },
  harnessInput(e) { return false; },
  harnessHold(reason) { },
  harnessRelease() { },
  colorOf(id) { if (!this.st.colors[id]) { const a = this.E && this.E.w.agents[id]; this.st.colors[id] = (a && a.color) || PALETTE[Object.keys(this.st.colors).length % PALETTE.length]; } return this.st.colors[id]; },
  nameOf(id) { const a = this.E.w.agents[id]; return a ? a.name : id; },
  loadWorld(spec, silent, botStates) {
    const bundle = spec?.format === "house-at-the-limit/run@2" ? spec : null;
    if (bundle) { spec = bundle.final_state; botStates = bundle.bot_states; }
    const E = new Engine(spec);
    if (bundle) E.restoreBundle(bundle);
    if (this.E) this.sim.stop();
    // A world that is replaced while a reply is pending: the old turn is dropped (the tick of the old world is over).
    for (const q of this.st.manualQ) q.resolve({ decision: { think: '(the world was replaced before the reply)', action: { do: 'wait' } }, meta: { cancelled: true } });
    this.st.manualQ = [];
    if (typeof this.showManual === 'function') this.showManual();
    if (this.unsub) this.unsub();
    this.E = E; this.st.labCmp = ''; this.st.labCmpData = null; this.st.colors = {}; this.st.lastTick = -1; this.st.actBuf = null; this.st.selected = null;
    // EN-10.2.4 (#7): a new world invalidates the timeline of the previous run
    this.replay = null; this.st.rpTick = null; this.st.rp3d = false;
    if (this.st.rpTimer) { clearInterval(this.st.rpTimer); this.st.rpTimer = null; }
    Object.values(E.w.agents).forEach(a => this.colorOf(a.id));
    this.unsub = E.on((k, d) => this.onEngine(k, d));
    this.sim.setEngine(E, botStates);
    this.view.setEngine(E); this.view.selected = null;
    $('#log').innerHTML = '';
    this.logLine(`<div class="ev legend">■ ${esc(E.w.meta.name)} — ${esc(trunc(E.w.meta.lore || '', 240))}</div>`, null);
    this.logLine(`<div class="ev">◇ ${Object.keys(E.w.rooms).length} rooms · ${Object.keys(E.w.entities).length} objects · ${this.E.allRules().length} rules · ${Object.keys(E.w.agents).length} agents · seed ${E.w.meta.seed} · ${E.runId}</div>`, null);
    $('#worldName').textContent = E.w.meta.name;
    $('#worldText').value = JSON.stringify(spec, null, 2); this.renderLabSettings();
    this.closeInspector(); this.exitPov();
    this.renderFilters(); this.renderAgents(); this.renderData(); this.updateTick();
    this.saveSetup();
    if (!silent) this.toast('World loaded.');
  },
  restartSpec() {
    const E = this.E; const s = clone(E.initialSpec); const variant = (s.variants || []).find(v => v.id === s.meta?.variant);
    const init = variant ? HL.materialize(s).agents || [] : s.agents || []; const out = [];
    for (const a of Object.values(E.w.agents)) {
      const base = init.find(x => x.id === a.id) || { id: a.id, room: a.room };   // an inhabitant added at runtime restarts in its room
      out.push(Object.assign({}, base, { name: a.name, shape: a.shape, color: a.color, goal: a.goal, persona: a.persona, canAuthor: a.canAuthor, active: a.active, controller: clone(a.controller) }));
    }
    if (variant) {
      variant.agents = out;
      const removed = init.filter(a => !E.w.agents[a.id]).map(a => a.id);
      variant.remove = [...new Set([...(variant.remove || []), ...removed])].filter(id => !E.w.agents[id]);
    } else s.agents = out;
    const ids = new Set(out.map(a => a.id));
    if (s.minds) for (const k of Object.keys(s.minds)) if (!ids.has(k)) delete s.minds[k];
    for (const e of s.entities || []) if (e.holder && !ids.has(e.holder)) { e.room = (s.meta && s.meta.spawn) || s.rooms[0].id; delete e.holder; }
    return s;
  },
  saveSetup() { if (this.E) LS.set('world', this.restartSpec()); }
};
