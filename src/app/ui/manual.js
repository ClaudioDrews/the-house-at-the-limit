// manual control
// Derived from the EN-10.3.1 single-file build.

import { hashStr } from './../api.js';
import { $, esc } from '../util/dom.js';
import { App } from './../app.js';

Object.assign(App, {

  // ----- manual control -----

  manualTurn(a, obs, sys) {
    return new Promise(resolve => {
      this.st.manualQ.push({ agent: a, obs, sys, resolve });
      if (this.st.manualQ.length === 1) this.showManual();
    });
  },
  showManual() {
    const q = this.st.manualQ[0]; if (!q) { $('#modal').classList.remove('on'); return; }
    if (this.view.mode === 'pov' && this.view.pov !== q.agent.id) this.exitPov();
    $('#mTitle').textContent = '◆ ' + q.agent.name + ' — tick ' + q.obs.tick;
    $('#mSys').textContent = q.sys; $('#mObs').textContent = JSON.stringify(q.obs, null, 2);
    $('#mResp').value = '{"think":"","predict":"","confidence":0.5,"action":{"do":"look"}}'; $('#mErr').textContent = '';
    const chips = { look: { do: 'look' }, move: { do: 'move', to: (q.obs.exits[0] || {}).door || '' }, inspect: { do: 'inspect', target: (q.obs.see[0] || {}).id || '' }, take: { do: 'take', target: (q.obs.see[0] || {}).id || '' }, use: { do: 'use', target: (q.obs.see[0] || {}).id || '' }, say: { do: 'say', text: 'Hello?' }, wait: { do: 'wait' } };
    if (q.obs.meeting) for (const r of q.obs.meeting) chips['choose '+r.id]={do:'choose',to:r.id};
    if (q.obs.forecasts?.length) {
      const f = q.obs.forecasts[0];
      $('#mResp').value = JSON.stringify({forecast:{id:f.id,p:0.5},action:{do:f.verb,target:f.target}});
    }
    $('#mChips').innerHTML = Object.keys(chips).map(k => `<span class="chip" data-chip="${k}">${k}</span>`).join(' ');
    $('#mChips').onclick = e => { const k = e.target.dataset.chip; if (!k) return; let cur = {}; try { cur = JSON.parse($('#mResp').value); } catch (x) { } cur.action = chips[k]; $('#mResp').value = JSON.stringify(cur); };
    $('#modal').classList.add('on'); setTimeout(() => $('#mResp').focus(), 50);
  },
  finishManual(decision) {
    const q = this.st.manualQ.shift(); if (!q) return;
    const E = this.E; const sys = q.sys; const sh = hashStr(sys).toString(36); E.log.prompts[sh] = sys;
    const call = { id: E.log.llm.length + 1, tick: E.w.meta.tick, agent: q.agent.id, provider: 'manual', model: 'human', system_hash: sh, user: 'OBSERVATION:\n' + JSON.stringify(q.obs), history_turns: 0, response: JSON.stringify(decision), parse_ok: true, latency_ms: null, tokens_in: null, tokens_out: null, error: null };
    E.log.llm.push(call);
    q.resolve({ decision, meta: { llmCall: call.id } });
    this.showManual();
  },
  renderLabSettings() {
    const box = $('#labOptions'); box.replaceChildren(); $('#labSettings').hidden = true;
    let spec; try { spec = JSON.parse($('#worldText').value); } catch { return; }
    const m = spec.meta || {};
    const toggle = (label, value, setter) => {
      const item = document.createElement('label'), control = document.createElement('input');
      control.type = 'checkbox'; control.checked = value; item.append(control, ' '+label+'  '); box.append(item);
      control.onchange = () => {
        try { const fresh = JSON.parse($('#worldText').value); setter(fresh.meta,control.checked); $('#worldText').value=JSON.stringify(fresh,null,2); }
        catch { this.renderLabSettings(); }
      };
      $('#labSettings').hidden = false;
    };
    (m.clues || []).forEach((c,i)=>toggle(c.text,c.enabled!==false,(meta,v)=>meta.clues[i].enabled=v));
    if (m.channels) for (const channel of ['say','shout','whisper','write']) toggle(channel,m.channels[channel]!==false,(meta,v)=>meta.channels[channel]=v);
    const edit = setter => { try { const fresh = JSON.parse($('#worldText').value); fresh.meta = fresh.meta || {}; setter(fresh.meta); $('#worldText').value = JSON.stringify(fresh, null, 2); } catch { this.renderLabSettings(); } };
    if (Array.isArray(spec.variants) && spec.variants.length) {
      const item = document.createElement('label'), sel = document.createElement('select');
      sel.innerHTML = '<option value="">(base)</option>' + spec.variants.map(v => `<option value="${esc(v.id)}">${esc(v.name || v.id)}</option>`).join('');
      sel.value = m.variant || ''; item.append('variant ', sel, '  '); box.append(item);
      sel.onchange = () => edit(meta => { if (sel.value) meta.variant = sel.value; else delete meta.variant; });
      $('#labSettings').hidden = false;
    }
    if (m.params && typeof m.params === 'object') for (const k of Object.keys(m.params)) {
      const item = document.createElement('label'), inp = document.createElement('input'), def = m.params[k];
      const cur = m.paramValues && Object.prototype.hasOwnProperty.call(m.paramValues, k) ? m.paramValues[k] : def;
      inp.type = typeof def === 'number' ? 'number' : 'text'; inp.value = cur; inp.style.width = typeof def === 'number' ? '70px' : '120px';
      item.append(k + ' ', inp, '  '); box.append(item);
      inp.onchange = () => edit(meta => { const v = typeof def === 'number' ? Number(inp.value) : inp.value; meta.paramValues = Object.assign({}, meta.paramValues || {}); if (v === def) delete meta.paramValues[k]; else meta.paramValues[k] = v; if (!Object.keys(meta.paramValues).length) delete meta.paramValues; });
      $('#labSettings').hidden = false;
    }
    // EN-10.2.3 — memory, world history and the shape of the affordances (WORLD).
    const mem = (m.memory && typeof m.memory === 'object') ? m.memory : {};
    const selBox = (label, value, values, setter) => {
      const item = document.createElement('label'), sel = document.createElement('select');
      sel.innerHTML = values.map(v => `<option value="${esc(v[0])}"${v[0] === value ? ' selected' : ''}>${esc(v[1])}</option>`).join('');
      item.append(label + ' ', sel, '  '); box.append(item);
      sel.onchange = () => edit(setter);
      $('#labSettings').hidden = false;
    };
    selBox('history', m.history == null ? '' : String(m.history),
      [['', 'auto (full + deltas)'], ['full', 'full (base + deltas)'], ['summary', 'summary'], ['off', 'off']],
      (meta) => { if (!sel.value) delete meta.history; else meta.history = sel.value; });
    selBox('affordances', m.affordanceMode == null ? '' : String(m.affordanceMode),
      [['', 'minimal'], ['minimal', 'minimal'], ['declared_verbs', 'declared verbs'], ['full', 'full (EN-10.2)']],
      (meta) => { if (!sel.value) delete meta.affordanceMode; else meta.affordanceMode = sel.value; });
    const numBox = (label, value, setter) => {
      const item = document.createElement('label'), inp = document.createElement('input');
      inp.type = 'number'; inp.min = 0; inp.value = value; inp.style.width = '64px';
      item.append(label + ' ', inp, '  '); box.append(item);
      inp.onchange = () => edit(meta => setter(meta, Number(inp.value)));
      $('#labSettings').hidden = false;
    };
    numBox('recent turns', mem.recentTurns == null ? (m.recentTurns == null ? 6 : m.recentTurns) : mem.recentTurns,
      (meta, v) => { meta.memory = Object.assign({}, meta.memory || {}); if (!Number.isFinite(v)) delete meta.memory.recentTurns; else meta.memory.recentTurns = v; });
    numBox('max notes', mem.maxNotes == null ? (m.maxNotes == null ? 20 : m.maxNotes) : mem.maxNotes,
      (meta, v) => { meta.memory = Object.assign({}, meta.memory || {}); if (!Number.isFinite(v)) delete meta.memory.maxNotes; else meta.memory.maxNotes = v; });
    numBox('evidence memory', mem.evidenceMemory == null ? 0 : mem.evidenceMemory,
      (meta, v) => { meta.memory = Object.assign({}, meta.memory || {}); if (!Number.isFinite(v)) delete meta.memory.evidenceMemory; else meta.memory.evidenceMemory = v; });
    toggle('claims in observation', mem.claims !== false, (meta, v) => { meta.memory = Object.assign({}, meta.memory || {}); meta.memory.claims = v; });
  }
});
