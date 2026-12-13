// layout and settings: phones and desktops (Phase 1e)
// Derived from the EN-10.3.1 single-file build.

import { App } from './../app.js';
import { $, $$, LS, clamp } from './../util/dom.js';

// A phone: 700 px of width or less, or 480 px of height or less. The view and the panels are tabs of one bar.
const COMPACT = '(max-width: 700px), (max-height: 480px)';

Object.assign(App, {

  // ----- layout: one bar on phones, stacked, side by side -----

  isCompact() { return document.body.classList.contains('compact'); },
  // Applied once, after the world is loaded: the stored sizes, the stored choices, the class of the body.
  initLayout() {
    const sp = LS.get('split', null); if (sp) document.documentElement.style.setProperty('--split', sp);
    const sx = LS.get('splitX', null); if (sx) document.documentElement.style.setProperty('--split-x', sx);
    this.applyUi();
    this.setCrt(LS.get('crt', true) !== false);
    this.st.layout = LS.get('layout', 'stack') === 'side' ? 'side' : 'stack';
    document.body.classList.toggle('side', this.st.layout === 'side');
    this.mql = window.matchMedia(COMPACT);
    if (this.mql.addEventListener) this.mql.addEventListener('change', () => this.applyLayout());
    this.applyLayout();
    this.showTab(this.isCompact() ? 'view' : 'log');
  },
  // The window crossed between a phone and a larger one.
  applyLayout() {
    const compact = this.mql.matches, changed = compact !== document.body.classList.contains('compact');
    document.body.classList.toggle('compact', compact);
    // on a larger window the view is always shown: a panel takes the place of the VIEW tab
    if (!compact && this.st.tab === 'view') this.showTab(this.st.lastPane || 'log');
    this.syncLayoutControls();
    this.refitView(changed);
  },
  // 'stack' (the view above the panels) or 'side' (the view on the left, the panels on the right).
  setLayout(mode) {
    const side = mode === 'side';
    this.st.layout = side ? 'side' : 'stack';
    document.body.classList.toggle('side', side);
    LS.set('layout', this.st.layout);
    this.syncLayoutControls();
    this.refitView();
  },
  syncLayoutControls() {
    const side = this.st.layout === 'side';
    const b = $('#vSide'); if (b) b.classList.toggle('on', side);
    const c = $('#setSide'); if (c) c.checked = side;
  },
  // The view changed shape (a phone, side by side, the VIEW tab again): frame the world again in the free
  // view. `force`: the phone boundary was crossed, the controls over the view are not the same.
  refitView(force) {
    const v = this.view; if (!v || !this.E) return;
    const el = v.canvas.parentElement; if (!el.clientWidth || !el.clientHeight) return;
    const before = v.aspect; v._resize();
    if ((force || Math.abs(v.aspect - before) > 0.01) && !v.personMode()) v.fit();
  },
  // The controls drawn over the view, as rectangles relative to the view (CSS px): the camera pad and,
  // on a phone, the view modes. The view frames the world clear of them.
  viewOverlays() {
    const top = $('#top'); if (!top) return [];
    const t = top.getBoundingClientRect(), out = [];
    for (const sel of ['#camPad', '#viewModes']) {
      const el = $(sel); if (!el) continue;
      const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
      const x = r.left - t.left, y = r.top - t.top;
      out.push({ id: sel, x, y, w: r.width, h: r.height, right: x + r.width / 2 > t.width / 2, bottom: y + r.height / 2 > t.height / 2 });
    }
    return out;
  },
  // The view modes: 'plan' | 'iso' | 'pov' | 'third' (the toolbar and the overlay on phones).
  setViewMode(kind) {
    if (kind === 'pov' || kind === 'third') { this.personView(kind); return; }
    this.exitPov(); this.view.setView(kind); this.onViewMode(kind);
  },
  bindLayout() {
    $$('#viewModes button').forEach(b => b.onclick = () => this.setViewMode(b.dataset.view));
    const side = $('#vSide'); if (side) side.onclick = () => this.setLayout(this.st.layout === 'side' ? 'stack' : 'side');
    const box = $('#pane-settings'); if (box) box.addEventListener('change', e => this.onSettingsChange(e));
    this.bindSplitter();
  },

  // ----- the splitter: the size of the view, stacked (height) or side by side (width) -----

  bindSplitter() {
    const spl = $('#splitter'); if (!spl) return;
    let drag = false;
    const move = e => {
      const r = $('#main').getBoundingClientRect();
      if (this.st.layout === 'side' && !this.isCompact()) {
        const pct = clamp((e.clientX - r.left) / Math.max(1, r.width) * 100, 20, 80);
        document.documentElement.style.setProperty('--split-x', pct.toFixed(1) + '%'); return 'splitX';
      }
      const top = $('#top').getBoundingClientRect().top;
      const pct = clamp((e.clientY - top) / Math.max(1, r.bottom - top) * 100, 15, 88);
      document.documentElement.style.setProperty('--split', pct.toFixed(1) + '%'); return 'split';
    };
    spl.addEventListener('pointerdown', e => { if (e.button) return; drag = true; try { spl.setPointerCapture(e.pointerId); } catch (x) { /* a synthetic pointer */ } });
    spl.addEventListener('pointermove', e => { if (drag) move(e); });
    const end = e => {
      if (!drag) return; drag = false;
      const k = move(e);
      LS.set(k, getComputedStyle(document.documentElement).getPropertyValue(k === 'splitX' ? '--split-x' : '--split').trim());
    };
    spl.addEventListener('pointerup', end); spl.addEventListener('pointercancel', end);
  },

  // ----- settings: one place for the options of the interface, kept in the browser -----

  uiSettings() { return Object.assign({ speed: 600, labels: true, secrets: false, prompts: false, rules: false, auto: true }, LS.get('ui', {})); },
  saveUi() {
    LS.set('ui', { speed: this.sim ? this.sim.delay : 600, labels: !!(this.view && this.view.showLabels), secrets: !!(this.view && this.view.showSecrets),
      prompts: !!this.st.showPrompts, rules: !!this.st.showRules, auto: !!this.st.auto });
  },
  applyUi() {
    const u = this.uiSettings();
    this.setSpeed(u.speed, true); this.setLabels(u.labels, true); this.setSecrets(u.secrets, true);
    this.setLogOpt('showPrompts', u.prompts, true); this.setLogOpt('showRules', u.rules, true); this.setLogOpt('auto', u.auto, true);
  },
  // Each setter applies the choice everywhere it shows (toolbar, log bar, SETTINGS) and keeps it.
  setSpeed(ms, silent) {
    const sel = $('#selSpeed'); let v = Number(ms);
    if (sel && !Array.from(sel.options).some(o => Number(o.value) === v)) v = 600;
    if (sel) sel.value = String(v);
    if (this.sim) this.sim.delay = v;
    this.syncSettings();
    if (!silent) this.saveUi();
  },
  setLabels(v, silent) { if (this.view) { this.view.showLabels = !!v; this.view.applyVisibility(); } const b = $('#vLabels'); if (b) b.classList.toggle('on', !!v); this.syncSettings(); if (!silent) this.saveUi(); },
  setSecrets(v, silent) { if (this.view) { this.view.showSecrets = !!v; this.view.refresh(true); } const b = $('#vSecrets'); if (b) b.classList.toggle('on', !!v); this.syncSettings(); if (!silent) this.saveUi(); },
  setCrt(v) { const on = !!v; $('#crt').classList.toggle('off', !on); const b = $('#vCrt'); if (b) b.classList.toggle('on', on); LS.set('crt', on); this.syncSettings(); },
  setLogOpt(key, v, silent) {
    const on = !!v; this.st[key] = on;
    const el = $({ showPrompts: '#optPrompts', showRules: '#optRules', auto: '#optAuto' }[key]); if (el) el.checked = on;
    this.syncSettings();
    if (!silent) this.saveUi();
  },
  // The controls of SETTINGS show the current choice, also while the pane is open and a shortcut is used.
  syncSettings() {
    const set = (id, v) => { const el = $(id); if (el) { if (el.type === 'checkbox') el.checked = !!v; else el.value = String(v); } };
    set('#setSpeed', this.sim ? this.sim.delay : 600); set('#setLabels', this.view && this.view.showLabels); set('#setSecrets', this.view && this.view.showSecrets);
    set('#setCrt', !$('#crt').classList.contains('off')); set('#setPrompts', this.st.showPrompts); set('#setRules', this.st.showRules); set('#setAuto', this.st.auto);
  },
  renderSettings() {
    const box = $('#pane-settings'); if (!box) return;
    const v = this.view || {}, st = this.st;
    const chk = (id, title, text, on, cls) => '<label class="set' + (cls ? ' ' + cls : '') + '"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '><span><b>' + title + '</b><span class="muted">' + text + '</span></span></label>';
    const speed = this.sim ? this.sim.delay : 600;
    box.innerHTML = '<h3>RUN</h3>'
      + '<label class="set"><span><b>Speed</b><span class="muted">The shortest interval between two ticks.</span></span><select id="setSpeed">'
      + [150, 600, 1500, 4000].map(x => '<option value="' + x + '"' + (Number(speed) === x ? ' selected' : '') + '>' + (x / 1000) + ' s</option>').join('') + '</select></label>'
      + '<h3>VIEW</h3>'
      + chk('setLabels', 'Labels', 'The names of the objects in the view.', v.showLabels)
      + chk('setSecrets', 'Secret passages', 'Show the hidden passages (only the observer sees them).', v.showSecrets)
      + chk('setCrt', 'CRT effect', 'Scanlines and vignette over the whole page.', !$('#crt').classList.contains('off'))
      + '<h3>LOG</h3>'
      + chk('setPrompts', 'Expand prompts', 'Open the prompt and the response under every decision.', st.showPrompts)
      + chk('setRules', 'Rules', 'Show the rules that fired.', st.showRules)
      + chk('setAuto', 'Autoscroll', 'Follow the last line of the log.', st.auto)
      + '<h3 class="set-layout">LAYOUT</h3>'
      + chk('setSide', 'Side by side', 'The view on the left and the panels on the right, instead of the view above the panels.', st.layout === 'side', 'set-layout');
  },
  onSettingsChange(e) {
    const t = e.target, id = t.id;
    if (id === 'setSpeed') this.setSpeed(t.value);
    else if (id === 'setLabels') this.setLabels(t.checked);
    else if (id === 'setSecrets') this.setSecrets(t.checked);
    else if (id === 'setCrt') this.setCrt(t.checked);
    else if (id === 'setPrompts') this.setLogOpt('showPrompts', t.checked);
    else if (id === 'setRules') this.setLogOpt('showRules', t.checked);
    else if (id === 'setAuto') this.setLogOpt('auto', t.checked);
    else if (id === 'setSide') this.setLayout(t.checked ? 'side' : 'stack');
  }
});
