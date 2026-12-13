// manual control
// Derived from the EN-10.3.1 single-file build.

import { hashStr } from './../api.js';
import { $, esc } from '../util/dom.js';
import { App } from './../app.js';

Object.assign(App, {

  // ----- manual control -----

  manualTurn(a, obs, sys) {
    // The person plays the agent and sees what a model would receive: the agent-facing view of the world.
    const view = this.E.agentView(obs);
    return new Promise(resolve => {
      this.st.manualQ.push({ agent: a, obs, view, sys, resolve });
      if (this.st.manualQ.length === 1) this.showManual();
    });
  },
  showManual() {
    const q = this.st.manualQ[0]; if (!q) { $('#modal').classList.remove('on', 'aside'); return; }
    if (this.view.mode === 'pov' && this.view.pov !== q.agent.id) this.exitPov();
    $('#modal').classList.remove('aside');
    const resume = $('#mResume'), aside = $('#mAside');
    if (resume) { resume.textContent = '◆ ' + q.agent.name + ' — tick ' + q.obs.tick + ' is waiting for you · ANSWER'; resume.onclick = () => $('#modal').classList.remove('aside'); }
    if (aside) aside.onclick = () => $('#modal').classList.add('aside');
    $('#mTitle').textContent = '◆ ' + q.agent.name + ' — tick ' + q.obs.tick;
    $('#mSys').textContent = q.sys; $('#mObs').textContent = JSON.stringify(q.view, null, 2);
    $('#mResp').value = '{"think":"","predict":"","confidence":0.5,"action":{"do":"look"}}'; $('#mErr').textContent = '';
    // The chips offer only what the view shows, under the names it uses (meta.observationAliases); a field the world hides is not offered.
    const m = (this.E.w && this.E.w.meta) || {}, al = (m.observationAliases && typeof m.observationAliases === 'object') ? m.observationAliases : {};
    const v = (q.view && typeof q.view === 'object') ? q.view : {};
    const named = (path, plain) => Object.prototype.hasOwnProperty.call(al, path) ? al[path] : plain;
    const col = (name, field) => { const list = v[named(name, name)], k = named(name + '[].' + field, field); return Array.isArray(list) ? list.map(x => (x && typeof x === 'object' && typeof x[k] === 'string') ? x[k] : '') : []; };
    const exits = col('exits', 'door'), sees = col('see', 'id');
    const chips = { look: { do: 'look' }, move: { do: 'move', to: exits[0] || '' }, inspect: { do: 'inspect', target: sees[0] || '' }, take: { do: 'take', target: sees[0] || '' }, use: { do: 'use', target: sees[0] || '' }, say: { do: 'say', text: 'Hello?' }, wait: { do: 'wait' } };
    for (const r of col('meeting', 'id')) chips['choose ' + r] = { do: 'choose', to: r };
    if (col('forecasts', 'id').length) {
      const f0 = v[named('forecasts', 'forecasts')][0], f = (f0 && typeof f0 === 'object') ? f0 : {};
      $('#mResp').value = JSON.stringify({ forecast: { id: f[named('forecasts[].id', 'id')], p: 0.5 }, action: { do: f[named('forecasts[].verb', 'verb')], target: f[named('forecasts[].target', 'target')] } });
    }
    $('#mChips').innerHTML = Object.keys(chips).map(k => `<span class="chip" data-chip="${k}">${k}</span>`).join(' ');
    $('#mChips').onclick = e => { const k = e.target.dataset.chip; if (!k) return; let cur = {}; try { cur = JSON.parse($('#mResp').value); } catch (x) { } cur.action = chips[k]; $('#mResp').value = JSON.stringify(cur); };
    $('#modal').classList.add('on'); setTimeout(() => $('#mResp').focus(), 50);
  },
  finishManual(decision) {
    const q = this.st.manualQ.shift(); if (!q) return;
    const E = this.E; const sys = q.sys; const sh = hashStr(sys).toString(36); E.log.prompts[sh] = sys;
    const call = { id: E.log.llm.length + 1, tick: E.w.meta.tick, agent: q.agent.id, provider: 'manual', model: 'human', system_hash: sh, user: 'OBSERVATION:\n' + JSON.stringify(q.view), history_turns: 0, response: JSON.stringify(decision), parse_ok: true, latency_ms: null, tokens_in: null, tokens_out: null, error: null,
      // the package the person was shown, like any other call (INSPECT reads it)
      request_payload: { system_prompt: sys, observation_json: q.obs, history: [], history_turns: 0, chat_mode: 'stateless', output_schema: null, request: null } };
    if (q.view !== q.obs) call.request_payload.observation_sent = q.view;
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
    // A memory cap is the world's declaration: an empty box removes it (unlimited).
    const numBox = (label, value, setter) => {
      const item = document.createElement('label'), inp = document.createElement('input');
      inp.type = 'number'; inp.min = 0; inp.value = value == null ? '' : value; inp.placeholder = 'unlimited'; inp.style.width = '64px';
      item.append(label + ' ', inp, '  '); box.append(item);
      inp.onchange = () => edit(meta => setter(meta, inp.value.trim()));
      $('#labSettings').hidden = false;
    };
    const setMem = (meta, key, raw) => { meta.memory = Object.assign({}, meta.memory || {}); if (raw === '') delete meta.memory[key]; else meta.memory[key] = Number(raw); };
    numBox('recent turns', mem.recentTurns != null ? mem.recentTurns : m.recentTurns, (meta, raw) => setMem(meta, 'recentTurns', raw));
    numBox('max notes', mem.maxNotes != null ? mem.maxNotes : m.maxNotes, (meta, raw) => setMem(meta, 'maxNotes', raw));
    numBox('evidence memory', mem.evidenceMemory != null ? mem.evidenceMemory : m.evidenceMemory, (meta, raw) => setMem(meta, 'evidenceMemory', raw));
    toggle('claims in observation', mem.claims !== false, (meta, v) => { meta.memory = Object.assign({}, meta.memory || {}); meta.memory.claims = v; });
  }
});
