// camera: the on-screen pad, the participant bar, the person views
// Derived from the EN-10.3.1 single-file build.

import { App } from './../app.js';
import { $, $$ } from './../util/dom.js';

Object.assign(App, {

  // ----- camera: the on-screen pad, the participant bar -----

  // The participants a person view can follow: those the view has drawn.
  personIds() { return Object.keys(this.E.w.agents).filter(id => this.view.agents.has(id)); },
  // Which participant to follow when none is given: the selected one, else the one already
  // followed, else the last one followed, else the first.
  personTarget() {
    const ids = this.personIds(); if (!ids.length) return null;
    for (const id of [this.view.selected, this.view.pov, this.st.lastPerson]) if (id && ids.includes(id)) return id;
    return ids[0];
  },
  // First person ('pov') or third person ('third') on a participant. Asking for the view that is
  // already shown keeps it as it is (the camera is not reset).
  personView(mode, id) {
    const v = this.view; if (!this.E || !v) return false;
    const ids = this.personIds();
    if (!ids.length) { this.toast('No participant to follow.'); return false; }
    const target = id && ids.includes(id) ? id : this.personTarget();
    if (!target) return false;
    const want = mode === 'third' ? 'third' : 'pov';
    this.st.personMode = want; this.st.lastPerson = target;
    if (v.mode === want && v.pov === target) { this.renderPersonBar(); return true; }
    if (want === 'third') this.enterThird(target); else this.enterPov(target);
    return true;
  },
  // Previous (d = -1) or next (d = 1) participant, in the person view in use.
  personStep(d) {
    const ids = this.personIds(); if (!ids.length) return;
    const mode = this.view.personMode() ? this.view.mode : (this.st.personMode || 'pov');
    const cur = this.view.personMode() ? this.view.pov : this.personTarget();
    const i = Math.max(0, ids.indexOf(cur));
    this.personView(mode, ids[(i + d + ids.length) % ids.length]);
  },
  renderPersonBar() {
    const bar = $('#povBar'); if (!bar) return;
    const v = this.view, ids = this.personIds(), on = v.personMode() && !!v.pov;
    bar.classList.toggle('on', on);
    // the view modes leave the corner to the participant bar (a person view has its own switch)
    const vm = $('#viewModes'); if (vm) vm.style.display = on ? 'none' : '';
    const st = $('#pvState');
    if (st) st.textContent = on ? (v.mode === 'pov' ? '\u25c9 ' : '\u25ce ') + this.nameOf(v.pov) + ' \u00b7 ' + (ids.indexOf(v.pov) + 1) + '/' + ids.length : '';
    const pf = $('#pvFirst'), pt = $('#pvThird');
    if (pf) pf.classList.toggle('on', v.mode === 'pov');
    if (pt) pt.classList.toggle('on', v.mode === 'third');
  },
  // One step of the camera: 'left' | 'right' | 'up' | 'down' | 'in' | 'out' | 'reset'.
  camNudge(action) { if (this.view && this.E) this.view.nudge(action); },
  // The pad: a press moves the camera one step and keeps moving while it is held.
  bindCamera() {
    const pad = $('#camPad'); if (!pad) return;
    let timer = null;
    const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
    $$('button[data-cam]', pad).forEach(b => {
      const act = b.dataset.cam;
      b.addEventListener('pointerdown', e => {
        if (e.button) return;
        e.preventDefault(); stop();
        this.camNudge(act);
        if (act !== 'reset') timer = setInterval(() => this.camNudge(act), 90);
      });
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, stop);
      // the keyboard (Enter or Space on a focused button) fires click without a pointer
      b.addEventListener('click', e => { if (e.detail === 0) this.camNudge(act); });
    });
  }
});
