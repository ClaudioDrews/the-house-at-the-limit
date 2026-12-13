// engine events
// Derived from the EN-10.3.1 single-file build.

import { clone, stateName } from '../api.js';
import { $, LS, esc, pad } from '../util/dom.js';
import { App } from './../app.js';
import { HALDB } from './../sim/simulation.js';
import { GLYPH } from './../viz/palette.js';

Object.assign(App, {

  // ----- engine events -----

  onEngine(kind, d) {
    if (kind === 'personal') { if (d.agent === this.view.pov) this.renderJournal(); return; }
    if (kind === 'event') {
      if (d.type === 'say') this.view.say(d.actor, d.text, d.shout ? 'shout' : 'say');
      if (d.type === 'whisper') this.view.say(d.actor, d.text, 'whisper');
      if (this.st.actBuf) this.st.actBuf.push(d); else this.logEvent(d);
    } else if (kind === 'decision') {
      this.logDecision(d, this.st.actBuf || []); this.st.actBuf = [];
      this.view.refresh();
    } else if (kind === 'tick_end') { this.view.refresh(); }
  },
  beginAct() { this.st.actBuf = []; },
  endAct() { const b = this.st.actBuf; this.st.actBuf = null; if (b && b.length) b.forEach(ev => this.logEvent(ev)); },
  afterTick() {
    this.view.refresh(); this.updateTick(); this.updateHud(); this.refreshInspector(); this.updateAgentStats();
    if (this.st.tab === 'data') this.renderData();
    if (this.st.tab === 'lab') this.renderLab();
    if (typeof this.expAfterTick === 'function') this.expAfterTick();
    if (this.E.w.meta.ended) { this.sim.stop(); this.toast('Simulation ended: ' + this.E.w.meta.ended); }
    if (this.E.w.meta.tick % 10 === 0) this.saveSetup();
    this.autosave();
  }
});
Object.assign(App, {

  // ----- EN-10.2.3 I.8: auto-save on every tick + resume on boot -----

  autosave() {
    if (!this.E || this.st.autosave === false) return;
    try {
      const E = this.E;
      const bots = {};
      for (const k in (this.sim.bots || {})) { const b = this.sim.bots[k]; if (b && b.state) bots[k] = b.state(); }
      const payload = { v: 1, saved_at: new Date().toISOString(), run_id: E.runId, tick: E.w.meta.tick,
        world: E.snapshot(true), log: clone(E.log), checkpoints: clone(E.checkpoints),
        initial_spec: clone(E.initialSpec), bot_states: bots };
      localStorage.setItem('hal_en.autosave', JSON.stringify(payload));
      this.st.autosaveError = null;
    } catch (e) { this.st.autosaveError = String((e && e.message) || e); }
    // EN-10.2.4 (#12): incremental persistence in IndexedDB (the 'runs' store by
    // run_id and the 'ticks' store by run_id+tick). The localStorage stays as
    // a compatibility mirror (the RESUME bar and the autosave bar have existed
    // since 10.2.3 and cannot break).
    try {
      const E = this.E, tick = E.w.meta.tick;
      const savedAt = new Date().toISOString();
      HALDB.put('runs', { run_id: E.runId, world_name: E.w.meta.name, seed: E.w.meta.seed,
        tick, saved_at: savedAt, manifest_hash: E.manifestHash || null,
        state_hash: (E.log.hashes || []).filter(h => h.tick === tick).map(h => h.hash)[0] || null })
        .then(() => HALDB.put('ticks', { key: E.runId + ':' + tick, run_id: E.runId, tick,
          snapshot: E.snapshot(true), log: clone(E.log), manifest_hash: E.manifestHash || null }))
        .then(() => { this.st.idbError = null; })
        .catch(err => { this.st.idbError = String((err && err.message) || err); });
    } catch (e) { this.st.idbError = String((e && e.message) || e); }
  },
  checkResume() {
    const bar = $('#resumeBar'); if (!bar) return;
    const s = LS.get('autosave', null);
    if (!s || !s.world || !s.tick) { bar.hidden = true; this.st.autosavePending = null; return; }
    this.st.autosavePending = s;
    const el = $('#resumeMsg');
    if (el) el.textContent = 'Interrupted run: ' + ((s.world.meta && s.world.meta.name) || 'world') + ' \u00b7 tick ' + s.tick + ' \u00b7 saved ' + (s.saved_at || '?');
    bar.hidden = false;
  },
  resume() {
    const s = this.st.autosavePending || LS.get('autosave', null);
    if (!s || !s.world) return;
    try {
      this.loadWorld(s.world, true, s.bot_states);
      if (s.log) this.E.restoreHistory(s.log, s.checkpoints);
      if (s.run_id) this.E.runId = s.run_id;
      if (s.initial_spec) this.E.initialSpec = clone(s.initial_spec);
      this.st.autosavePending = null;
      const bar = $('#resumeBar'); if (bar) bar.hidden = true;
      this.renderData(); this.updateTick(); this.view.refresh();
      this.toast('Run resumed at tick ' + s.tick + '.');
    } catch (e) { this.toast('Resume failed: ' + e.message); }
  },
  discardResume() {
    try { localStorage.removeItem('hal_en.autosave'); } catch (e) { }
    this.st.autosavePending = null;
    const bar = $('#resumeBar'); if (bar) bar.hidden = true;
  }
});
Object.assign(App, {

  // ----- log -----

  logLine(html, agent, el) {
    const log = $('#log');
    if (!el) { const tmp = document.createElement('div'); tmp.innerHTML = html; el = tmp.firstElementChild; }
    if (agent) el.dataset.agent = agent;
    el.style.display = this.lineHidden(el) ? 'none' : '';
    const nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    log.appendChild(el);
    while (log.childElementCount > 900) log.removeChild(log.firstElementChild);
    if (this.st.auto && (nearBottom || true)) log.scrollTop = log.scrollHeight;
    return el;
  },
  lineHidden(el) { const a = el.dataset.agent; if (!a) return this.st.hide.has('__world') && el.classList.contains('ev'); return this.st.hide.has(a); },
  tickSep(tick) { if (tick !== this.st.lastTick) { this.st.lastTick = tick; this.logLine(`<div class="tk">── tick ${tick} ──</div>`, null); } },
  eventView(ev) {
    const N = id => esc(this.nameOf(id)); const RN = id => esc(this.E.w.rooms[id] ? this.E.w.rooms[id].name : id);
    switch (ev.type) {
      case 'log': return { icon: /★/.test(ev.text) ? '★' : '◇', cls: /★/.test(ev.text) ? 'legend' : '', text: esc(String(ev.text).replace(/^★\s*/, '')) };
      case 'sound': return { icon: '♪', cls: '', text: esc(ev.text) + (ev.heard && ev.heard.length ? ' · heard by ' + ev.heard.map(N).join(', ') : ' · nobody heard') };
      case 'door': return { icon: '▯', cls: '', text: `door ${esc(ev.target)}: ${esc(stateName(String(ev.text).split(' ')[0]))}${/hidden/.test(ev.text) ? ' (hidden)' : ''}` };
      case 'reveal': return { icon: '★', cls: 'legend', text: 'revealed: ' + esc(ev.text) };
      case 'hide': return { icon: '◌', cls: '', text: 'hidden: ' + esc(ev.text) };
      case 'spawn': return { icon: '+', cls: '', text: esc(ev.text) + ' appears' + (ev.actor ? ' (held by ' + N(ev.actor) + ')' : ev.room ? ' in ' + RN(ev.room) : '') };
      case 'destroy': return { icon: '−', cls: '', text: esc(ev.text) + ' vanishes' };
      case 'create': return { icon: '✦', cls: 'legend', text: N(ev.actor) + ' created ' + esc(ev.text) };
      case 'rule': return this.st.showRules ? { icon: '⚙', cls: 'rule', text: 'rule ' + esc(ev.rule) + ' (' + esc(ev.on) + ')' + (ev.owner ? ' on ' + esc(ev.owner) : '') } : null;
      case 'emit': return this.st.showRules ? { icon: '⚙', cls: 'rule', text: 'event ' + esc(ev.text) } : null;
      case 'rule_added': return { icon: '⚙', cls: 'legend', text: 'new rule ' + esc(ev.rule) + (ev.actor ? ' by ' + N(ev.actor) : '') };
      case 'error': return { icon: '⚠', cls: 'err', text: esc(ev.text) };
      case 'patch': return { icon: '⇢', cls: '', text: 'patch: ' + esc(ev.text) };
      case 'join': return { icon: '→', cls: '', text: esc(ev.text) + ' joined the world' };
      case 'quit': return { icon: '←', cls: '', text: esc(ev.text) + ' left the world' };
      case 'end': return { icon: '■', cls: 'legend', text: 'END: ' + esc(ev.text) };
      case 'room_added': return { icon: '+', cls: '', text: 'new room ' + esc(ev.text) };
      case 'door_added': return { icon: '+', cls: '', text: 'new door ' + esc(ev.target) };
      default: return null;
    }
  },
  logEvent(ev) {
    const v = this.eventView(ev); if (!v) return;
    this.tickSep(ev.tick);
    this.logLine(`<div class="ev ${v.cls}"><span class="t">t${pad(ev.tick)}</span> ${v.icon} ${v.text}</div>`, null);
  },
  logDecision(d, subs) {
    this.tickSep(d.tick);
    const a = this.E.w.agents[d.agent]; const color = this.colorOf(d.agent); const glyph = GLYPH[a && a.shape] || '◆';
    const ctl = d.controller === 'llm' ? d.model : d.controller;
    const badge = { ok: '✓', none: '·', fail: '✗', blocked: '⊘', error: '⚠' }[d.status] || '?';
    let h = `<div class="ln"><div><span class="t">t${pad(d.tick)}</span> <span class="who" style="color:${color}">${glyph} ${esc(d.name)}</span> <span class="ctl">‹${esc(ctl)}›</span>${d.latency_ms != null ? ` <span class="lat">${(d.latency_ms / 1000).toFixed(1)}s</span>` : ''}</div>`;
    if (d.think) h += `<div class="th">» ${esc(d.think)}</div>`;
    if (d.predict) h += `<div class="pr">» predicts${d.confidence != null ? ' (' + Number(d.confidence).toFixed(2) + ')' : ''}: ${esc(d.predict)}</div>`;
    if (d.note) h += `<div class="nt">✎ note: ${esc(d.note)}</div>`;
    h += `<div class="ac">› <code>${esc(JSON.stringify(d.action))}</code></div>`;
    h += `<div class="rs ${d.status}">${badge} ${esc(d.result)}</div>`;
    if (d.error) h += `<div class="er">⚠ ${esc(d.error)}</div>`;
    for (const ev of subs) { const v = this.eventView(ev); if (v) h += `<div class="sub ${v.cls}">↳ ${v.icon} ${v.text}</div>`; }
    h += `<details><summary>${d.controller === 'llm' ? 'prompt → response' : 'observation → decision'}</summary><pre></pre></details></div>`;
    const el = this.logLine(h, d.agent);
    const det = el.querySelector('details');
    const fill = () => { const pre = det.querySelector('pre'); if (!pre.textContent) pre.textContent = this.promptDetail(d); };
    det.addEventListener('toggle', () => { if (det.open) fill(); });
    if (this.st.showPrompts) { det.open = true; fill(); }
  },
  findObs(tick, agent) { const L = this.E.log.observations; for (let i = L.length - 1; i >= 0; i--) { const o = L[i]; if (o.tick === tick && o.agent === agent) return o.obs; if (o.tick < tick) break; } return null; },
  promptDetail(d) {
    const E = this.E;
    if (d.llm_call) {
      const c = E.log.llm[d.llm_call - 1]; if (!c) return '(call not found)';
      const sys = E.log.prompts[c.system_hash] || '';
      return `── SYSTEM (${c.system_hash}) ──\n${sys}\n\n── USER${c.history_turns ? ' (+' + c.history_turns + ' history turns)' : ''} ──\n${c.user}\n\n── RESPONSE ${c.model} · ${c.latency_ms}ms · in ${c.tokens_in == null ? '?' : c.tokens_in} / out ${c.tokens_out == null ? '?' : c.tokens_out} tokens${c.error ? ' · ERROR: ' + c.error : ''} ──\n${c.response == null ? '(no response)' : c.response}`;
    }
    const obs = this.findObs(d.tick, d.agent);
    const dec = { think: d.think, predict: d.predict, confidence: d.confidence, note: d.note || undefined, action: d.action };
    return `── OBSERVATION (what the agent received) ──\n${obs ? JSON.stringify(obs, null, 2) : '(not found)'}\n\n── DECISION EMITTED ──\n${JSON.stringify(dec, null, 2)}`;
  },
  renderFilters() {
    const box = $('#logFilters');
    const chips = Object.values(this.E.w.agents).map(a => `<span class="chip${this.st.hide.has(a.id) ? ' off' : ''}" data-f="${esc(a.id)}" style="color:${this.colorOf(a.id)}">${esc(a.name)}</span>`);
    chips.push(`<span class="chip${this.st.hide.has('__world') ? ' off' : ''}" data-f="__world">world</span>`);
    box.innerHTML = 'show: ' + chips.join(' ');
  },
  applyFilters() { for (const el of $('#log').children) el.style.display = this.lineHidden(el) ? 'none' : ''; }
});
