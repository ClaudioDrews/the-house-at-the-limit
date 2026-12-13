// selection / first-person view / inspector
// Derived from the EN-10.3.1 single-file build.

import { App } from './../app.js';
import { $, esc, pad } from '../util/dom.js';
import { trunc } from '../api.js';
import { GLYPH } from './../viz/palette.js';

Object.assign(App, {

  // ----- selection / first-person view / inspector -----

  onPick(u) {
    if (!u) { if (!this.view.personMode()) this.closeInspector(); return; }
    if (u.kind === 'agent') {
      // third person: a click on a participant follows it and stays in third person; the one already
      // followed opens its record. Anywhere else a click on an agent sees through its eyes.
      if (this.view.mode === 'third') { if (u.id === this.view.pov) this.inspect('agent', u.id); else this.personView('third', u.id); return; }
      this.closeInspector(); this.view.selected = u.id; this.enterPov(u.id);
    } else this.inspect(u.kind, u.id);
  },
  renderJournal() {
    if (this.view.mode !== 'pov') return;
    const id = this.view.pov;
    if (!id) return;
    const personal = this.E.log.personal.filter(row=>row.agent===id);
    const el = $('#journal');
    el.textContent = personal.slice(-300).map(row=>'T '+pad(row.tick)+'  '+row.kind.toUpperCase()+'  '+row.text).join('\n') || 'Waiting for the first perception.';
    el.scrollTop = el.scrollHeight;
  },
  // First person: the private perception of the participant (the journal replaces the log).
  enterPov(id) {
    if (!this.view.agents.has(id)) return;
    this.closeInspector(); this.view.enterPov(id); this.showTab(this.isCompact() ? 'view' : 'log');
    document.body.classList.add('private-view'); this.renderJournal(); $('#hint').style.display = 'none';
    this.onViewMode('pov'); this.renderPersonBar(); this.updateHud();
  },
  // Third person: the participant in the world, seen from behind and above; the log stays.
  enterThird(id) {
    if (!this.view.agents.has(id)) return;
    this.closeInspector(); this.view.enterThird(id); if (this.isCompact()) this.showTab('view');
    document.body.classList.remove('private-view'); $('#hint').style.display = 'none';
    this.onViewMode('third'); this.renderPersonBar(); this.updateHud();
  },
  exitPov() {
    document.body.classList.remove('private-view'); this.closeInspector();
    if (this.view.personMode()) this.view.exitPov();
    $('#hud').classList.remove('on'); $('#hint').style.display = '';
    this.onViewMode(this.view.mode); this.renderPersonBar();
    this.view.selected = this.st.selected && this.st.selected.kind === 'agent' ? this.st.selected.id : null;
  },
  inspect(kind, id) { this.st.selected = { kind, id }; this.view.selected = kind === 'agent' ? id : null; this.view.applyVisibility(); $('#inspector').classList.add('on'); $('#iPov').style.display = kind === 'agent' ? '' : 'none'; this.refreshInspector(); },
  closeInspector() { this.st.selected = null; if (this.view) { this.view.selected = null; this.view.applyVisibility && this.E && this.view.applyVisibility(); } $('#inspector').classList.remove('on'); },
  refreshInspector() {
    const s = this.st.selected; if (!s) return; const E = this.E; let title = '', body = '';
    if (this.view.mode === 'pov') {
      const id = this.view.pov, list = E.log.observations;
      const obs = list.slice().reverse().find(row=>row.agent===id)?.obs;
      const current = E.preview(id);
      const info = s.kind === 'agent' ? (obs || current) : current.see.find(e=>e.id===s.id);
      $('#iTitle').textContent = s.kind==='agent' ? 'Last observation · '+this.nameOf(id) : 'Perceived object';
      $('#iBody').textContent = JSON.stringify(info || {},null,2); $('#iPov').style.display='none'; return;
    }
    if (s.kind === 'agent') {
      const a = E.w.agents[s.id]; if (!a) return this.closeInspector(); const m = E.mind(a.id);
      title = (GLYPH[a.shape] || '◆') + ' ' + a.name + ' — ' + (E.w.rooms[a.room] || {}).name;
      body = JSON.stringify({
        TRUTH: { id: a.id, room: a.room, controller: Object.assign({}, a.controller), goal: a.goal, persona: a.persona || undefined, canAuthor: a.canAuthor, holding: E.inventory(a.id).map(e => e.id), stats: a.stats },
        MIND: { lastThink: m.lastThink, lastPredict: m.lastPredict, lastResult: m.lastResult, notes: m.notes.map(n => (n.src === 'world' ? '[implanted] ' : '') + n.text), known_rooms: Object.keys(m.visited), met: Object.keys(m.met), unread_perceptions: m.inbox.length, chat_turns: m.chat.length / 2 }
      }, null, 2);
    } else if (s.kind === 'entity') {
      const e = E.w.entities[s.id]; if (!e) return this.closeInspector(); title = '▣ ' + e.name; body = JSON.stringify(e, null, 2);
    } else if (s.kind === 'room') {
      const r = E.w.rooms[s.id]; if (!r) return this.closeInspector(); title = '▢ ' + r.name + (E.isLit(r.id) ? '' : ' (dark)');
      body = JSON.stringify(Object.assign({}, r, { lit: E.isLit(r.id), entities: E.entitiesIn(r.id, false).map(e => e.id), agents: E.agentsIn(r.id).map(a => a.id), doors: E.doorsOf(r.id, true).map(d => d.id + ':' + d.state + (d.hidden ? ':hidden' : '')) }), null, 2);
    } else if (s.kind === 'door') {
      const d = E.w.doors[s.id]; if (!d) return this.closeInspector(); title = '▯ door ' + d.id; body = JSON.stringify(d, null, 2);
    }
    $('#iTitle').textContent = title; $('#iBody').textContent = body;
  },
  updateHud() {
    const hud = $('#hud'); if (this.view.mode !== 'pov' || !this.view.pov) { hud.classList.remove('on'); return; }
    const E = this.E, a = E.w.agents[this.view.pov]; if (!a) { this.exitPov(); return; }
    const m = E.mind(a.id); const lit = E.isLit(a.room);
    const lr = m.lastResult;
    hud.innerHTML = `<div class="h" style="color:${this.colorOf(a.id)}">◉ VIEW OF ${esc(a.name)} <span class="d">· ${esc(a.model)}</span></div>
      <div>${esc((E.w.rooms[a.room] || {}).name)} · ${lit ? 'lit' : '<span class="amber">dark</span>'} · holding: ${esc(E.inventory(a.id).map(e => e.name).join(', ') || 'nothing')}</div>
      ${m.lastThink ? `<div>» ${esc(trunc(m.lastThink, 220))}</div>` : ''}
      ${m.lastPredict ? `<div class="d">» predicts: ${esc(trunc(m.lastPredict, 160))}</div>` : ''}
      ${lr ? `<div class="d">› ${esc(lr.action)} → ${esc(lr.status)}: ${esc(trunc(lr.text, 160))}</div>` : ''}
      <div class="d">only what ${esc(a.name)} can perceive is shown · drag to look around</div>`;
    hud.classList.add('on');
  }
});
