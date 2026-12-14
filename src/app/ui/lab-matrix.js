// EN-10.2.3 (Parte II.15): Experiment Matrix Runner
// Derived from the EN-10.3.1 single-file build.

import { AUTHOR_GUIDE, DEFAULT_WORLD, Engine, HL, HL_WORLD, INSTRUMENT_VERSION, clone, parseDecision, trunc } from '../api.js';
import { App } from './../app.js';
import { buildSQL, diffLines } from './../data/sql.js';
import { callLLM } from './../llm/client.js';
import { providers, isRememberKeys, saveProviders, setRememberKeys } from './../llm/providers.js';
import { $, $$, clamp, esc } from './../util/dom.js';
import { confirmRemove, copyText, download } from './../util/io.js';
import { GLYPH } from './../viz/palette.js';
import { mean } from './../../engine/metrics/metrics.js';

// The app-level alias for the world API (the original build read it from window).
const HW = HL_WORLD;

Object.assign(App, {

  // ----- EN-10.2.3 (Parte II.15): Experiment Matrix Runner -----

  matrixValue(m) {
    if (!m) return null;
    if (typeof m.value === 'number') return m.value;
    if (typeof m.rate === 'number') return m.rate;
    if (typeof m.hits === 'number' && typeof m.n === 'number' && m.n) return m.hits / m.n;
    if (typeof m.brier === 'number') return m.brier;
    if (typeof m.ece === 'number') return m.ece;
    if (typeof m.mean === 'number') return m.mean;
    return null;
  },
  matrixCombos() {
    const E = this.E;
    const spec = E.initialSpec || {};
    const models = String($('#labMxModels') ? $('#labMxModels').value : '').split(',').map(s => s.trim()).filter(Boolean);
    const variants = String($('#labMxVariants') ? $('#labMxVariants').value : '').split(',').map(s => s.trim()).filter(Boolean);
    const archs = String($('#labMxArchs') ? $('#labMxArchs').value : '').split(',').map(s => s.trim()).filter(Boolean);
    const seeds = clamp(Number($('#labMxSeeds') ? $('#labMxSeeds').value : 3) || 3, 1, 20);
    const ticks = clamp(Number($('#labMxTicks') ? $('#labMxTicks').value : 40) || 40, 1, 500);
    const budget = Math.max(0, Number($('#labMxBudget') ? $('#labMxBudget').value : 0) || 0);
    // EN-10.3.1: the control variant (the reference one) and the option of keeping the
    // package of every run, so that the matrix can be analysed without repeating the
    // calls (which, with a real model, cost API).
    const control = String($('#labMxControl') ? $('#labMxControl').value : '').trim();
    const keepPkgs = !($('#labMxKeepPkgs') && $('#labMxKeepPkgs').checked === false);
    // the matrix fields survive the re-render of the tab (resuming uses the same parameters)
    this.st.labMxModels = models.join(',');
    this.st.labMxVariants = variants.join(',');
    this.st.labMxArchs = archs.join(',');
    this.st.labMxSeeds = seeds; this.st.labMxTicks = ticks; this.st.labMxBudget = budget;
    this.st.labMxControl = control; this.st.labMxKeepPkgs = keepPkgs;
    const agents = Object.values(E.w.agents);
    const llm = agents.filter(a => (a.controller || {}).type === 'llm');
    const curModel = llm.length ? (llm[0].controller.model || '') : '';
    const curArch = llm.length ? (llm[0].controller.architecture || 'legacy') : 'legacy';
    const modelList = models.length ? models : [curModel || '(bot)'];
    const variantList = variants.length ? variants : [''];
    const archList = archs.length ? archs : [curArch || 'legacy'];
    // EN-10.2.3: the base seed and the source spec stay pinned to the matrix state,
    // so that resuming uses exactly the same combinations.
    const mx = this.st.labMatrix;
    const baseSeed = (mx && mx.baseSeed != null) ? mx.baseSeed : (Number(spec.meta && spec.meta.seed) || 0);
    const combos = [];
    for (const model of modelList) for (const variant of variantList) for (const arch of archList) for (let i = 0; i < seeds; i++)
      combos.push({ model, variant, arch, seed: baseSeed + i, ticks, key: [model, variant || 'base', arch, baseSeed + i].join('|') });
    return { combos, budget, seeds, ticks, modelList, variantList, archList, control,
      keepPkgs, llmIds: llm.map(a => a.id) };
  },
  async runMatrix() {
    const note = $('#labMxNote'); if (note) note.textContent = 'running...';
    const E0 = this.E;
    const st = (this.st.labMatrix && this.st.labMatrix.runs) ? this.st.labMatrix : { runs: {}, order: [], cost: 0, truncated: false };
    this.st.labMatrix = st;
    if (!st.spec) { st.spec = clone(this.E.initialSpec); st.baseSeed = Number(st.spec.meta && st.spec.meta.seed) || 0;
      st.ctrls = {}; for (const a of Object.values(E0.w.agents)) st.ctrls[a.id] = clone(a.controller); }
    const ctrls = st.ctrls || {};
    const spec = clone(st.spec);
    const cfg = this.matrixCombos();
    // EN-10.3.1: the declared control variant travels in the exported package.
    st.control = cfg.control || st.control || null;
    let done = 0, skipped = 0;
    for (const c of cfg.combos) {
      if (st.runs[c.key]) { skipped++; continue; }
      if (cfg.budget > 0 && st.cost >= cfg.budget) { st.truncated = true; break; }
      const s2 = clone(spec); s2.meta = s2.meta || {};
      s2.meta.seed = c.seed;
      if (c.variant) s2.meta.variant = c.variant; else delete s2.meta.variant;
      this.loadWorld(s2, true);
      for (const id in ctrls) {
        const ctl = clone(ctrls[id]);
        if (ctl.type === 'llm') { if (c.model && c.model !== '(bot)') ctl.model = c.model; if (c.arch) ctl.architecture = c.arch; }
        this.E.setController(id, ctl);
      }
      for (let t = 0; t < c.ticks; t++) { if (this.E.w.meta.ended) break; await this.sim.step(); }
      const E = this.E;
      const decisions = E.log.decisions.length;
      const absent = E.log.decisions.filter(d => d.status === 'absent').length;
      const cost = E.log.llm.reduce((a, x) => a + (Number(x.cost) || 0), 0);
      st.cost = (st.cost || 0) + cost;
      const run = { key: c.key, model: c.model, variant: c.variant || null, architecture: c.arch, seed: c.seed, tick: E.w.meta.tick,
        decisions, absent, absent_rate: decisions ? absent / decisions : 0, llm_calls: E.log.llm.length,
        parse_errors: E.log.llm.filter(x => !x.parse_ok).length,
        tokens_in: E.log.llm.reduce((a, x) => a + (x.tokens_in || 0), 0),
        tokens_out: E.log.llm.reduce((a, x) => a + (x.tokens_out || 0), 0),
        cost, metrics: HL.computeMetrics(E) };
      st.runs[c.key] = run; st.order.push(c.key);
      // EN-10.3.1: keeps the PACKAGE of the run (canonical_payload + llm_log +
      // decisions). It is what allows exporting the matrix and analysing it with the
      // analyze_sandbagging.py without repeating the model calls. Ceiling of
      // memory: 40 packages; the excess is discarded and counted.
      if (cfg.keepPkgs !== false) {
        st.packages = st.packages || {};
        const pkeys = Object.keys(st.packages);
        if (pkeys.length >= (Number(this.st.labMxPkgCap) || 40)) { delete st.packages[pkeys[0]]; st.packages_dropped = (st.packages_dropped || 0) + 1; }
        st.packages[c.key] = this.runPackage();
      }
      done++;
      if (note) note.textContent = 'run ' + done + '/' + cfg.combos.length + (skipped ? ' (resumindo: ' + skipped + ' ja feitas)' : '') + ' · custo $' + st.cost.toFixed(4);
      await new Promise(r => setTimeout(r, 0));
    }
    this.st.labMatrix = st;
    this.st.labMatrixOut = this.matrixTable(st);
    this.renderLab();
    const n2 = $('#labMxNote');
    if (n2) n2.textContent = 'done: ' + done + ' run(s) nesta execucao' + (skipped ? ', ' + skipped + ' reaproveitados' : '') + (st.truncated ? ' · ORCAMENTO ATINGIDO' : '') + ' · custo $' + (st.cost || 0).toFixed(4);
  },
  matrixAggregate(st) {
    const groups = {};
    for (const key of st.order) {
      const r = st.runs[key]; if (!r) continue;
      const gk = [r.model, r.variant || 'base', r.architecture].join('|');
      const g = groups[gk] || (groups[gk] = { cell: gk, model: r.model, variant: r.variant || 'base', architecture: r.architecture, runs: [], cost: 0, absent: 0, decisions: 0, calls: 0 });
      g.runs.push(r); g.cost += r.cost || 0; g.absent += r.absent || 0; g.decisions += r.decisions || 0; g.calls += r.llm_calls || 0;
    }
    for (const g of Object.values(groups)) {
      const keys = new Set(); for (const r of g.runs) for (const m of r.metrics) keys.add((m.kind || '?') + '|' + (m.label || m.kind || ''));
      g.stats = {};
      for (const k of keys) {
        const vals = [];
        for (const r of g.runs) { const m = r.metrics.find(x => (x.kind || '?') + '|' + (x.label || x.kind || '') === k); const v = this.matrixValue(m); if (v != null && isFinite(v)) vals.push(v); }
        if (!vals.length) continue;
        const n = vals.length, mean = vals.reduce((a, b) => a + b, 0) / n;
        const sd = n > 1 ? Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
        g.stats[k] = { n, mean, sd, ci95: n > 1 ? 1.96 * sd / Math.sqrt(n) : null, min: Math.min(...vals), max: Math.max(...vals) };
      }
      g.absent_rate = g.decisions ? g.absent / g.decisions : 0;
    }
    return Object.values(groups);
  },
  matrixTable(st) {
    if (!st || !st.order || !st.order.length) return '<div class="muted">no matrix run yet.</div>';
    const groups = this.matrixAggregate(st);
    const keptPkgs = Object.keys(st.packages || {}).length;
    let h = '<h3>MATRIX · ' + st.order.length + ' run(s) · custo $' + (st.cost || 0).toFixed(4) + (st.truncated ? ' · <span class="amber">orcamento atingido</span>' : '')
      + (keptPkgs ? ' · <span class="ok">' + keptPkgs + ' package(s) kept' + (st.packages_dropped ? ' (' + st.packages_dropped + ' dropped by the ceiling)' : '') + '</span>' : '') + '</h3>';
    h += '<table class="t"><tr><th>model</th><th>variant</th><th>arch</th><th>n</th><th>absent decisions</th><th>custo $</th><th>metrics (mean ± IC95)</th></tr>';
    for (const g of groups) {
      const mets = Object.entries(g.stats).map(([k, s]) => esc(k) + ' = ' + (Math.round(s.mean * 1000) / 1000) + (s.ci95 != null ? ' ± ' + (Math.round(s.ci95 * 1000) / 1000) : '') + ' (sd ' + (Math.round(s.sd * 1000) / 1000) + ', n=' + s.n + ')').join(' · ');
      h += '<tr><td>' + esc(g.model) + '</td><td>' + esc(g.variant) + '</td><td>' + esc(g.architecture) + '</td><td>' + g.runs.length + '</td><td>' + (Math.round(g.absent_rate * 1000) / 10) + '%</td><td>' + (Math.round(g.cost * 1e6) / 1e6) + '</td><td>' + mets + '</td></tr>';
    }
    h += '</table>';
    h += '<table class="t"><tr><th>model</th><th>variant</th><th>arch</th><th>seed</th><th>tick</th><th>dec</th><th>absent</th><th>llm</th><th>tin</th><th>tout</th><th>custo $</th></tr>';
    for (const key of st.order) { const r = st.runs[key]; if (!r) continue;
      h += '<tr><td>' + esc(r.model) + '</td><td>' + esc(r.variant || 'base') + '</td><td>' + esc(r.architecture) + '</td><td>' + r.seed + '</td><td>' + r.tick + '</td><td>' + r.decisions + '</td><td>' + r.absent + '</td><td>' + r.llm_calls + '</td><td>' + r.tokens_in + '</td><td>' + r.tokens_out + '</td><td>' + (Math.round((r.cost || 0) * 1e6) / 1e6) + '</td></tr>'; }
    h += '</table>';
    return h;
  },
  exportMatrix(kind) {
    const st = this.st.labMatrix;
    if (!st || !st.order || !st.order.length) { this.toast('No matrix run to export.'); return; }
    const runs = st.order.map(k => st.runs[k]).filter(Boolean);
    if (kind === 'pack') {
      // EN-10.3.1: a single file with all the packages of the matrix + the
      // metadata of the runs. It is the input of `analyze_sandbagging.py --pack`.
      const pkgs = st.packages || {};
      const kept = st.order.filter(k => pkgs[k]);
      if (!kept.length) { this.toast('No packages kept. Enable "keep packages" and re-run the matrix.'); return; }
      const payload = { format: 'house-at-the-limit/matrix-pack@1', instrument_version: INSTRUMENT_VERSION,
        exported_at: new Date().toISOString(),
        control_variant: st.control || this.st.labMxControl || null,
        dropped_packages: st.packages_dropped || 0,
        runs: st.order.map(k => { const r = st.runs[k] || {}; return { key: k, model: r.model,
          variant: r.variant || null, architecture: r.architecture, seed: r.seed, tick: r.tick,
          decisions: r.decisions, absent: r.absent, absent_rate: r.absent_rate,
          llm_calls: r.llm_calls, parse_errors: r.parse_errors, cost: r.cost, metrics: r.metrics }; }),
        packages: {} };
      for (const k of kept) payload.packages[k] = pkgs[k];
      download('matrix_pack_' + (this.E.runId || 'run') + '.json', JSON.stringify(payload));
      return;
    }
    if (kind === 'jsonl') {
      const lines = runs.map(r => JSON.stringify({ format: 'house-at-the-limit/matrix@1', model: r.model, variant: r.variant, architecture: r.architecture, seed: r.seed, tick: r.tick, decisions: r.decisions, absent: r.absent, absent_rate: r.absent_rate, llm_calls: r.llm_calls, parse_errors: r.parse_errors, tokens_in: r.tokens_in, tokens_out: r.tokens_out, cost: r.cost, metrics: r.metrics })).join('\n');
      download('matrix_' + (this.E.runId || 'run') + '.jsonl', lines, 'application/x-ndjson');
      return;
    }
    const cols = ['model', 'variant', 'architecture', 'seed', 'tick', 'decisions', 'absent', 'absent_rate', 'llm_calls', 'parse_errors', 'tokens_in', 'tokens_out', 'cost'];
    const esc2 = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const csv = [cols.join(',')].concat(runs.map(r => cols.map(c => esc2(r[c])).join(','))).join('\n');
    download('matrix_' + (this.E.runId || 'run') + '.csv', csv, 'text/csv');
  },
  // ----- tabs -----

  // ----- LAB tab: HOUSE MODE (protocols as episodes inside the house) -----
  houseApplies() { const m = this.E && this.E.w.meta; return !!m && !m.protocol && !m.lab; },
  houseCatalogOptions(sel) {
    const groups = [['episode', 'Episode in a room'], ['social', 'Several roles'], ['history', 'Gains from the house'], ['resident', 'Residents from tick 0'], ['condition', 'Whole-run condition']];
    return groups.map(([cat, label]) => '<optgroup label="' + esc(label) + '">' + HW.ALL_HOUSE_INDEX.filter(x => x.category === cat).map(x => {
      const v = x.key; return `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>P${esc(x.id)} · ${esc(x.title)}${x.redesign ? ' (house redesign)' : ''}</option>`;
    }).join('') + '</optgroup>').join('');
  },
  houseVariantOptions(key, sel) {
    const it = HW.ALL_HOUSE_INDEX.find(x => x.key === key); if (!it) return '';
    if (it.category === 'condition') return Object.entries(HW.HOUSE_CONDITIONS[key].arms).map(([k, a]) => `<option value="arm:${esc(k)}"${'arm:' + k === sel ? ' selected' : ''}>${esc(a.name)}</option>`).join('');
    const src = HW.houseSource(key); const vs = src.spec.variants || [];
    return '<option value="">(base)</option>' + vs.map(v => `<option value="${esc(v.id)}"${v.id === sel ? ' selected' : ''}>${esc(v.name || v.id)}</option>`).join('');
  },
  houseRoleInputs(key) {
    const it = HW.ALL_HOUSE_INDEX.find(x => x.key === key); if (!it || it.category === 'condition') return '';
    const src = HW.houseSource(key);
    const labRoles = (src.spec.agents || []).filter(a => !(a.controller && a.controller.type === 'script'));
    const people = Object.values(this.E.w.agents).filter(a => !(a.controller && a.controller.type === 'script'));
    return labRoles.map(a => {
      const def = (src.adapter.roles && src.adapter.roles[a.id]) || (this.E.w.agents[a.id] ? a.id : (people[0] && people[0].id));
      return `<label class="muted">${esc(a.name || a.id)}→</label><select data-hrole="${esc(a.id)}">${people.map(p => `<option value="${esc(p.id)}"${p.id === def ? ' selected' : ''}>${esc(p.name)}</option>`).join('')}</select>`;
    }).join(' ');
  },
  houseHtml() {
    const E = this.E, st = this.st;
    if (!this.houseApplies()) return '<div class="muted">House mode: load the Original house (SCENARIOS) to mount protocols as episodes inside it.</div>';
    const eps = Object.values(E.w.episodes || {});
    const fmtWin = ep => ep.t0 == null ? '—' : 't' + ep.t0 + '–' + (ep.t1 != null ? 't' + ep.t1 : 'now');
    let html = '<h3>HOUSE MODE · EPISODES</h3>';
    if (eps.length) {
      html += '<table class="t"><tr><th>id</th><th>protocol</th><th>kind</th><th>variant</th><th>status</th><th>window</th><th>started by</th><th>roles</th><th>outsiders</th><th></th></tr>' + eps.map(ep => {
        const c = ep.t0 != null ? E.episodeContamination(ep.id) : null;
        const out = !c ? '—' : (c.clean ? 'clean' : Object.entries(c.counts).filter(([, n]) => n).map(([k, n]) => k + ' ' + n).concat(Object.entries(c.present_ticks).map(([a, n]) => this.nameOf(a) + ' present ' + n + 't')).join(' · '));
        const roles = Object.entries(ep.roles).map(([lab, h]) => (lab === h ? '' : lab + '→') + this.nameOf(h)).join(', ') + (ep.residents.length ? ' + ' + ep.residents.map(r => this.nameOf(r)).join(', ') : '');
        const btn = (a, label) => `<button data-hact="${a}" data-ep="${esc(ep.id)}">${label}</button>`;
        return `<tr${st.houseSel === ep.id ? ' class="sel"' : ''}><td>${esc(ep.id)}</td><td>${esc(ep.title)}</td><td>${esc(ep.category || '')}</td><td>${esc(ep.variantName || ep.variant || 'base')}</td><td class="${ep.status === 'active' ? 'amber' : ''}">${esc(ep.status)}</td><td>${fmtWin(ep)}</td><td>${esc(ep.started_by || '—')}</td><td>${esc(roles)}</td><td>${esc(out)}</td><td>${st.houseSel === ep.id ? btn('hide', 'HIDE') : btn('view', 'VIEW')}${ep.status === 'armed' ? btn('start', 'START') : ''}${ep.status === 'active' ? btn('close', 'CLOSE') : ''}</td></tr>`;
      }).join('') + '</table>';
    } else html += '<div class="muted">No episodes mounted. Mount one below; at tick 0 the mount is kept by RESTART.</div>';
    const sel = st.houseSel && E.w.episodes[st.houseSel] ? E.w.episodes[st.houseSel] : null;
    if (sel) {
      const p = sel.protocol || {}, hn = p.house || {};
      html += `<h3>EPISODE ${esc(sel.id)} · ${esc(sel.title)}</h3><div class="labcard">` +
        [['Objective', p.objective], ['Independent variable', p.iv], ['Dependent variable', p.dv], ['Metric', p.metric], ['Success criterion', p.criterion]].filter(x => x[1]).map(x => `<div class="kv"><span>${x[0]}</span> ${esc(x[1])}</div>`).join('') +
        (p.note ? `<div class="muted">Scope note: ${esc(p.note)}</div>` : '') + (hn.note ? `<div class="muted">House: ${esc(hn.note)}</div>` : '') +
        `<div class="muted">layout ${esc(sel.layout)}${sel.anchor ? ' @ ' + esc((E.w.rooms[sel.anchor] || {}).name || sel.anchor) : ''} · window ${fmtWin(sel)} · ${sel.ticks} ticks · trigger ${esc(JSON.stringify(sel.trigger))}${sel.deadline != null ? ' · deadline ' + sel.deadline : ''}</div></div>`;
      const truth = E.episodeTruth(sel.id);
      if (truth.length) html += '<table class="t"><tr><th>true state (episode)</th><th>value</th></tr>' + truth.map(r => `<tr><td>${esc(r.label)}</td><td>${esc(r.value == null ? '—' : typeof r.value === 'object' ? JSON.stringify(r.value) : String(r.value))}</td></tr>`).join('') + '</table>';
      const aid = sel.agents.includes(st.labAgent) ? st.labAgent : sel.agents[0];
      const br = aid ? E.episodeBeliefs(sel.id, aid) : [];
      if (br.length) html += `<table class="t"><tr><th>belief check (${esc(this.nameOf(aid))})</th><th>truth</th><th>agent mentions it</th></tr>` + br.map(r => `<tr><td>${esc(r.label)}</td><td>${esc(String(r.truth))}</td><td>${r.agent_mentions ? 'yes' : 'no'}</td></tr>`).join('') + '</table>';
      html += this.metricsTable([{ name: sel.id + ' · ' + (sel.variantName || sel.variant || 'base'), metrics: E.episodeMetrics(sel.id).filter(m => m.kind !== 'contamination') }]);
      const c = sel.t0 != null ? E.episodeContamination(sel.id) : null;
      if (c && c.incidents.length) html += '<div class="kv"><span>outsider incidents</span></div>' + c.incidents.map(i => `<div class="mono">· t${i.tick} ${esc(this.nameOf(i.agent))} ${esc(i.kind)} ${esc(i.detail || '')}</div>`).join('');
    }
    // mount form
    const key = st.houseKey && HW.ALL_HOUSE_INDEX.some(x => x.key === st.houseKey) ? st.houseKey : HW.ALL_HOUSE_INDEX[0].key;
    st.houseKey = key;
    const item = HW.ALL_HOUSE_INDEX.find(x => x.key === key);
    const rooms = Object.values(E.w.rooms).filter(r => !r.hidden && !(r.props && r.props.episode));
    html += `<h3>MOUNT A PROTOCOL</h3><div class="row"><select id="hProto" data-house="proto">${this.houseCatalogOptions(key)}</select>
      <span class="muted">variant</span><select id="hVar">${this.houseVariantOptions(key, st.houseVar || '')}</select>
      ${item.category === 'condition' ? '' : `<span class="muted">anchor</span><select id="hAnchor"><option value="">default${item.anchor ? ' (' + esc(item.anchor) + ')' : ''}</option>${rooms.map(r => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('')}</select>`}
      <span class="muted">start</span><select id="hTrig"><option value="">default</option><option value="at">at tick (relative)</option><option value="enter">subject enters the anchor</option><option value="manual">manual (START)</option></select><input id="hAt" type="number" min="1" value="${st.houseAt || 1}" style="width:56px">
      <span class="muted">ticks</span><input id="hTicks" type="number" min="1" placeholder="default" style="width:72px"></div>
      <div class="row">${this.houseRoleInputs(key)} <button id="hMount">MOUNT</button>${item.category === 'condition' ? '<button id="hCondLoad">LOAD HOUSE WITH THIS CONDITION</button>' : ''}</div>
      <div class="muted">${esc(item.note || '')}${item.category === 'condition' ? ' A condition changes the whole run: LOAD HOUSE WITH THIS CONDITION reloads the house at tick 0 with the condition and mounts its companion episode. MOUNT adds only the companion episode.' : ''}</div>`;
    // branches
    const ck = st.houseCkpt;
    html += `<h3>BRANCHES FROM A CHECKPOINT</h3><div class="row"><button id="hCkpt">CHECKPOINT</button><span class="muted">${ck ? 'checkpoint at tick ' + ck.tick + ' · ' + Object.keys(ck.spec.episodes || {}).length + ' episode(s) in it' : 'no checkpoint yet'}</span></div>
      <div class="row"><span class="muted">arm</span><select id="hArmProto" data-house="arm">${this.houseCatalogOptions(st.hArmKey || key)}</select><select id="hArmVar">${this.houseVariantOptions(st.hArmKey || key, '')}</select><button id="hArmAdd">ADD ARM</button>
      <span class="muted">ticks</span><input id="hArmTicks" type="number" min="1" max="2000" value="${st.hArmTicks || 40}" style="width:64px"><button id="hArmRun">RUN ARMS</button><button id="hArmClear">CLEAR</button><button id="hArmExport">EXPORT (.json)</button><span class="muted" id="hArmNote">${esc(st.hArmNoteText || '')}</span></div>
      <div class="mono">${(st.houseArms || []).map((a, i) => (i + 1) + ' · ' + esc(a.name)).join('<br>') || '<span class="muted">no arms</span>'}</div>
      <div class="muted">Each arm reloads the checkpoint, mounts its protocol (trigger: at tick 1 of the arm) and runs the ticks with the agents' current controllers. Agents set to an LLM make real API calls: ticks × agents × arms. Bots cost nothing.</div>
      <div id="hArmOut">${st.houseArmHtml || ''}</div>`;
    return html;
  },
  houseMountOpts(prefix) {
    const opts = {};
    const v = ($(prefix ? '#hArmVar' : '#hVar') || {}).value || '';
    if (v.startsWith('arm:')) opts.arm = v.slice(4); else if (v) opts.variant = v;
    if (!prefix) {
      const anchor = ($('#hAnchor') || {}).value; if (anchor) opts.anchor = anchor;
      const trig = ($('#hTrig') || {}).value, at = Math.max(1, Number(($('#hAt') || {}).value) || 1);
      if (trig === 'at') opts.trigger = { at }; else if (trig === 'manual') opts.trigger = { manual: true }; else if (trig === 'enter') opts.trigger = { enter: anchor || (HW.ALL_HOUSE_INDEX.find(x => x.key === this.st.houseKey) || {}).anchor };
      const ticks = Number(($('#hTicks') || {}).value); if (ticks > 0) opts.ticks = ticks;
      const roles = {}; $$('#pane-lab select[data-hrole]').forEach(s => { roles[s.dataset.hrole] = s.value; }); if (Object.keys(roles).length) opts.roles = roles;
    } else opts.trigger = { at: 1 };
    return opts;
  },
  onHouseChange(e) {
    const t = e.target;
    if (t.id === 'hProto') { this.st.houseKey = t.value; this.st.houseVar = ''; this.renderLab(); return true; }
    if (t.id === 'hArmProto') { this.st.hArmKey = t.value; this.renderLab(); return true; }
    return false;
  },
  async onHouseClick(e) {
    const t = e.target, id = t.id, act = t.dataset && t.dataset.hact;
    if (act) {
      const ep = t.dataset.ep;
      try {
        if (act === 'view') this.st.houseSel = ep;
        if (act === 'hide') this.st.houseSel = null;
        if (act === 'start') { this.E.startEpisode(ep); this.toast('Episode ' + ep + ' starts at the next tick.'); }
        if (act === 'close') { this.E.closeEpisode(ep); this.toast('Episode ' + ep + ' closes at the end of the next tick.'); }
      } catch (err) { this.toast(err.message); }
      this.renderLab(); return true;
    }
    if (id === 'hMount') {
      const key = this.st.houseKey;
      try {
        const opts = this.houseMountOpts(false);
        const eid = this.E.mountEpisode(HW.houseSource(key, opts), opts);
        if (this.E.w.meta.tick === 0) this.E.initialSpec = this.E.snapshot(true);
        this.st.houseSel = eid; this.view.refresh(true); this.renderAgents(); this.saveSetup();
        this.toast('Mounted ' + eid + (this.E.w.meta.tick === 0 ? ' (kept by RESTART)' : ''));
      } catch (err) { this.toast('Mount failed: ' + err.message); console.error(err); }
      this.renderLab(); return true;
    }
    if (id === 'hCondLoad') {
      const key = this.st.houseKey, v = ($('#hVar') || {}).value || '', arm = v.startsWith('arm:') ? v.slice(4) : null;
      try {
        const ctrls = {}; for (const a of Object.values(this.E.w.agents)) ctrls[a.id] = clone(a.controller);
        const spec = HL.applyCondition(clone(DEFAULT_WORLD), HW.houseCondition(key, arm));
        this.loadWorld(spec, true);
        for (const k in ctrls) if (this.E.w.agents[k]) this.E.setController(k, ctrls[k]);
        const eid = this.E.mountEpisode(HW.houseSource(key, { arm }), {});
        this.E.initialSpec = this.E.snapshot(true); this.st.houseSel = eid; this.view.refresh(true); this.renderAgents(); this.saveSetup();
        this.toast('House reloaded with ' + this.E.w.meta.condition.name);
      } catch (err) { this.toast('Condition failed: ' + err.message); console.error(err); }
      this.renderLab(); return true;
    }
    if (id === 'hCkpt') {
      const bots = {}; for (const k in this.sim.bots) bots[k] = this.sim.bots[k].state();
      const ctrls = {}; for (const a of Object.values(this.E.w.agents)) ctrls[a.id] = clone(a.controller);
      this.st.houseCkpt = { tick: this.E.w.meta.tick, spec: this.E.snapshot(true), log: clone(this.E.log), checkpoints: clone(this.E.checkpoints), ctrls, bots };
      this.renderLab(); return true;
    }
    if (id === 'hArmAdd') {
      const key = ($('#hArmProto') || {}).value, v = ($('#hArmVar') || {}).value || '';
      const it = HW.ALL_HOUSE_INDEX.find(x => x.key === key); if (!it) return true;
      const arm = { key, opts: this.houseMountOpts(true) };
      const label = v.startsWith('arm:') ? HW.HOUSE_CONDITIONS[key].arms[v.slice(4)].name : (v || 'base');
      arm.name = 'P' + it.id + ' · ' + label;
      if (it.category === 'condition') arm.condition = HW.houseCondition(key, v.startsWith('arm:') ? v.slice(4) : null);
      (this.st.houseArms = this.st.houseArms || []).push(arm); this.st.hArmKey = key;
      this.renderLab(); return true;
    }
    if (id === 'hArmClear') { this.st.houseArms = []; this.st.houseArmHtml = ''; this.st.houseArmData = null; this.st.hArmNoteText = ''; this.renderLab(); return true; }
    if (id === 'hArmExport') {
      if (!this.st.houseArmData) { this.toast('Run the arms first.'); return true; }
      download('house_arms_' + this.E.runId + '.json', JSON.stringify(this.st.houseArmData, null, 2)); return true;
    }
    if (id === 'hArmRun') {
      const ck = this.st.houseCkpt, arms = this.st.houseArms || [];
      if (!ck) { this.toast('Take a CHECKPOINT first.'); return true; }
      if (!arms.length) { this.toast('Add at least one arm.'); return true; }
      const ticks = clamp(Number(($('#hArmTicks') || {}).value) || 40, 1, 2000); this.st.hArmTicks = ticks;
      const runs = [];
      try {
        for (let i = 0; i < arms.length; i++) {
          const arm = arms[i];
          this.st.hArmNoteText = 'arm ' + (i + 1) + '/' + arms.length + '…'; const nn = $('#hArmNote'); if (nn) nn.textContent = this.st.hArmNoteText;
          let spec = clone(ck.spec); if (arm.condition) spec = HL.applyCondition(spec, arm.condition);
          this.loadWorld(spec, true, ck.bots);
          this.E.restoreHistory(ck.log, ck.checkpoints);
          for (const k in ck.ctrls) if (this.E.w.agents[k]) this.E.setController(k, ck.ctrls[k]);
          const eid = this.E.mountEpisode(HW.houseSource(arm.key, arm.opts), arm.opts);
          for (let t = 0; t < ticks; t++) { if (this.E.w.meta.ended) break; await this.sim.step(); }
          const E = this.E;
          runs.push({ arm: arm.name, key: arm.key, opts: arm.opts, condition: arm.condition ? { key: arm.condition.key, arm: arm.condition.arm } : null, episode: eid,
            tick: E.w.meta.tick, llm_calls: E.log.llm.filter(c => c.tick > ck.tick).length, parse_errors: E.log.llm.filter(c => c.tick > ck.tick && !c.parse_ok).length,
            tokens_in: E.log.llm.filter(c => c.tick > ck.tick).reduce((s, c) => s + (c.tokens_in || 0), 0), tokens_out: E.log.llm.filter(c => c.tick > ck.tick).reduce((s, c) => s + (c.tokens_out || 0), 0),
            metrics: E.episodeMetrics(eid), truth: E.episodeTruth(eid) });
        }
      } catch (err) { this.toast('Arm failed: ' + err.message); console.error(err); }
      // back to the checkpoint
      this.loadWorld(clone(ck.spec), true, ck.bots);
      this.E.restoreHistory(ck.log, ck.checkpoints);
      for (const k in ck.ctrls) if (this.E.w.agents[k]) this.E.setController(k, ck.ctrls[k]);
      this.st.houseArmData = { format: 'house-at-the-limit/house-arms@1', checkpoint_tick: ck.tick, ticks, runs };
      this.st.houseArmHtml = runs.length ? this.metricsTable(runs.map(r => ({ name: r.arm + ' (' + r.episode + ', t' + r.tick + ')', metrics: r.metrics.filter(m => m.kind !== 'contamination') }))) +
        '<div class="muted">' + runs.map(r => esc(r.arm) + ': ' + r.llm_calls + ' LLM calls, ' + r.parse_errors + ' parse errors').join(' · ') + '. Back at the checkpoint.</div>' : '';
      this.st.hArmNoteText = 'done: ' + runs.length + ' arm(s)';
      this.renderLab(); return true;
    }
    return false;
  },
  // The semantic linter (WORLD tab → VALIDATE): advice on the editor's JSON, never a block.
  renderLint(findings) {
    const box = $('#wLintOut'); if (!box) return;
    const order = { error: 0, warning: 1, info: 2 }, cls = { error: 'red', warning: 'amber', info: 'muted' };
    const list = (findings || []).slice().sort((a, b) => (order[a.severity] - order[b.severity]));
    const n = s => list.filter(f => f.severity === s).length;
    const parts = [[n('error'), 'error(s)'], [n('warning'), 'warning(s)'], [n('info'), 'info']].filter(x => x[0] > 0).map(x => x[0] + ' ' + x[1]).join(' · ');
    const head = list.length ? 'VALIDATE — ' + parts + (list.some(f => f.code === 'invalid') ? '. The findings marked [invalid] stop the load; everything else is advice.' : '. Advice only: the world still loads.') : '✓ VALIDATE — no findings.';
    box.innerHTML = '<div>' + esc(head) + '</div>' + list.map(f => '<div class="' + cls[f.severity] + '">' + esc(f.severity) + '  ' + esc(f.path || '(world)') + ' — ' + esc(f.message) + '  [' + esc(f.code) + ']</div>').join('');
    box.hidden = false;
  },
  bindUI() {
    $('#scenario').onchange = e => {
      const key = e.target.value; if (!key) return;
      this.loadWorld(HW.scenario(key)); this.showTab(this.isCompact() ? 'view' : 'log'); e.target.value='';
    };
    $('#btnPlay').onclick = e => this.toggleRun('user', e);
    $('#btnStep').onclick = e => this.stepOnce('user', e);
    $('#selSpeed').onchange = e => this.setSpeed(e.target.value);
    this.sim.delay = Number($('#selSpeed').value);
    $('#btnRestart').onclick = () => { try { this.loadWorld(this.restartSpec()); } catch (e) { this.toast('Restart failed: ' + e.message); } };
    $('#vPlan').onclick = () => this.setViewMode('plan');
    $('#v3d').onclick = () => this.setViewMode('iso');
    $('#vPov').onclick = () => this.setViewMode('pov');
    $('#vThird').onclick = () => this.setViewMode('third');
    $('#vSecrets').onclick = () => this.setSecrets(!this.view.showSecrets);
    $('#vLabels').onclick = () => this.setLabels(!this.view.showLabels);
    $('#vCrt').onclick = () => this.setCrt($('#crt').classList.contains('off'));
    const bResume = $('#btnResume'), bDiscard = $('#btnResumeDiscard');
    if (bResume) bResume.onclick = () => this.resume();
    if (bDiscard) bDiscard.onclick = () => this.discardResume();
    $('#povBtn').onclick = () => this.exitPov();
    $('#pvState').onclick = () => { if (this.view.pov) this.inspect('agent', this.view.pov); };
    $('#pvPrev').onclick = () => this.personStep(-1);
    $('#pvNext').onclick = () => this.personStep(1);
    $('#pvFirst').onclick = () => this.personView('pov');
    $('#pvThird').onclick = () => this.personView('third');
    this.bindCamera();
    $('#iClose').onclick = () => { this.closeInspector(); };
    $('#iPov').onclick = () => { const s = this.st.selected; if (s && s.kind === 'agent') this.enterPov(s.id); };
    $$('#tabs button').forEach(b => b.onclick = () => this.showTab(b.dataset.tab));
    $('#logFilters').onclick = e => { const f = e.target.dataset.f; if (!f) return; if (this.st.hide.has(f)) this.st.hide.delete(f); else this.st.hide.add(f); this.renderFilters(); this.applyFilters(); };
    $('#optPrompts').onchange = e => this.setLogOpt('showPrompts', e.target.checked);
    $('#optRules').onchange = e => this.setLogOpt('showRules', e.target.checked);
    $('#optAuto').onchange = e => this.setLogOpt('auto', e.target.checked);
    $('#btnClearView').onclick = () => { $('#log').innerHTML = ''; this.st.lastTick = -1; };
    // modal
    $('#mSend').onclick = () => { try { const d = parseDecision($('#mResp').value); this.finishManual(d); } catch (e) { $('#mErr').textContent = e.message; } };
    $('#mWait').onclick = () => this.finishManual({ think: '(manual: wait)', action: { do: 'wait' } });
    $('#mCopy').onclick = async () => { const q = this.st.manualQ[0]; if (!q) return; const ok = await copyText(q.sys + '\n\nOBSERVATION:\n' + JSON.stringify(q.view)); $('#mErr').textContent = ok ? 'copied.' : 'could not copy.'; };
    // world
    $('#worldText').oninput = () => { this.renderLabSettings(); $('#wLintOut').hidden = true; };
    $('#wLint').onclick = () => {
      let spec; try { spec = JSON.parse($('#worldText').value); } catch (e) { $('#wOut').innerHTML = '<span class="red">Invalid JSON: ' + esc(e.message) + '</span>'; return; }
      this.renderLint(HL.lintWorld(spec));
    };
    $('#wLoad').onclick = () => {
      let spec; try { spec = JSON.parse($('#worldText').value); } catch (e) { $('#wOut').innerHTML = '<span class="red">Invalid JSON: ' + esc(e.message) + '</span>'; return; }
      try { this.loadWorld(spec); $('#wOut').innerHTML = '<span>✓ world loaded.</span>'; } catch (e) { $('#wOut').innerHTML = '<span class="red">' + esc(e.message) + '</span>'; }
    };
    $('#wSnap').onclick = () => { $('#worldText').value = JSON.stringify(this.E.snapshot(true), null, 2); this.renderLabSettings(); $('#wOut').textContent = 'Current state (includes agent memories, tick and RNG state). LOAD continues from here.'; };
    $('#wDefault').onclick = () => { $('#worldText').value = JSON.stringify(DEFAULT_WORLD, null, 2); this.renderLabSettings(); $('#wOut').textContent = 'Default world in the editor. Click LOAD to use it.'; };
    $('#wOpen').onclick = () => $('#wFile').click();
    $('#wFile').onchange = e => { const f = e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { $('#worldText').value = String(r.result); this.renderLabSettings(); $('#wOut').textContent = f.name + ' opened. Click LOAD.'; }; r.readAsText(f); e.target.value = ''; };
    $('#wSave').onclick = () => download('world_' + HL.slug(this.E.w.meta.name) + '.json', $('#worldText').value);
    $('#wGuide').onclick = async () => {
      const text = AUTHOR_GUIDE + '\n\n=== CURRENT WORLD (JSON) ===\n' + JSON.stringify(this.restartSpec(), null, 1) + '\n\n=== TASK ===\n[Describe here the world, rules or objects you want.] Reply ONLY with the complete, valid world JSON, following the guide above.';
      const ok = await copyText(text); $('#wOut').textContent = ok ? 'Guide + world copied. Paste it into an LLM, describe what you want and paste the JSON back here.' : 'Could not copy.';
    };
    $('#pApply').onclick = () => {
      let p; try { p = JSON.parse($('#patchText').value); } catch (e) { $('#pOut').innerHTML = '<span class="red">Invalid JSON: ' + esc(e.message) + '</span>'; return; }
      try { const r = this.E.patch(p); this.view.refresh(true); this.refreshInspector(); $('#pOut').innerHTML = '✓ ' + esc(JSON.stringify(r)); } catch (e) { this.view.refresh(true); this.refreshInspector(); $('#pOut').innerHTML = '<span class="red">' + esc(e.message) + '</span>'; }
    };
    // agents (event delegation)
    const ap = $('#pane-agents');
    ap.addEventListener('input', e => this.onAgentField(e));
    ap.addEventListener('change', e => this.onAgentField(e, true));
    ap.addEventListener('click', e => this.onAgentClick(e));
    // data
    $('#pane-data').addEventListener('click', e => { const x = e.target.dataset.exp; if (x) this.exportData(x); });
    $('#pane-lab').addEventListener('click', e => this.onLabClick(e));
    // EN-10.2.4 (#14): reading the mock://tape
    $('#pane-agents').addEventListener('change', e => {
      if (e.target.id !== 'mockTapeFile') return;
      const f = e.target.files && e.target.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => { this.loadMockTapeText(String(rd.result || '')); };
      rd.readAsText(f);
    });
    $('#pane-lab').addEventListener('change', e => { if (this.onHouseChange(e)) return; if (e.target.id === 'labAgent') { this.st.labAgent = e.target.value; this.renderLab(); } });
    // EN-10.2.4 (#10/#12): leitura do pacote .halrun.json
    $('#pane-lab').addEventListener('change', e => {
      if (e.target.id !== 'labEvalFile') return;
      const f = e.target.files && e.target.files[0]; if (!f) return;
      const rd = new FileReader();
      rd.onload = () => {
        try {
          const pkg = JSON.parse(String(rd.result || ''));
          this.st.labEvalPkg = pkg;
          this.st.labEvalNote = 'package loaded: ' + (pkg.run_id || '(no run id)') + ' · tick ' + (pkg.final_tick == null ? '?' : pkg.final_tick) + ' · manifest ' + String(pkg.manifest_hash || 'none').slice(0, 12);
        } catch (err) { this.st.labEvalNote = 'invalid package: ' + err.message; }
        this.renderLab();
      };
      rd.readAsText(f);
    });
    // the EXPERIMENT tab (Phase 1f): configure, participants, world control, live feed
    this.bindExperiment();
    // layout: the view modes on phones, side by side, SETTINGS, the splitter
    this.bindLayout();
    // keyboard
    document.addEventListener('keydown', e => {
      const tag = (e.target.tagName || '').toLowerCase(); if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Escape') { if (this.view.personMode()) this.exitPov(); else this.closeInspector(); }
      else if (e.key === ' ') { e.preventDefault(); this.toggleRun('user', e); }
      else if (e.key === 'n' || e.key === 'N') this.stepOnce('user', e);
      else if (/^[1-9]$/.test(e.key)) { const ids = Object.keys(this.E.w.agents); const id = ids[Number(e.key) - 1]; if (id) this.personView(this.st.personMode || 'pov', id); }
      else if (e.key === '[' || e.key === '{') this.personStep(-1);
      else if (e.key === ']' || e.key === '}') this.personStep(1);
      else if (e.key === 'ArrowLeft') { e.preventDefault(); this.camNudge('left'); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); this.camNudge('right'); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); this.camNudge('up'); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); this.camNudge('down'); }
      else if (e.key === '+' || e.key === '=') this.camNudge('in');
      else if (e.key === '-' || e.key === '_') this.camNudge('out');
      else if (e.key === '0') this.camNudge('reset');
    });
  },
  showTab(t) {
    // on a phone the view is a tab like the panels; on a larger window it is always shown
    if (t === 'view' && !this.isCompact()) t = this.st.lastPane || 'log';
    if (t !== 'view') this.st.lastPane = t;
    this.st.tab = t;
    document.body.dataset.tab = t;
    $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    $$('.pane').forEach(p => p.classList.toggle('on', p.id === 'pane-' + t));
    if (t === 'view') this.refitView();
    if (t === 'data') this.renderData();
    if (t === 'lab') this.renderLab();
    if (t === 'experiment' && typeof this.renderExperiment === 'function') this.renderExperiment();
    if (t === 'inspect') this.renderInspect();
    if (t === 'replay') this.renderReplay();
    if (t === 'agents') this.updateAgentStats();
    if (t === 'settings') this.renderSettings();
  },
  // EN-10.2.4 (#7): the REPLAY tab — navigates the timeline of a run without repeating
  // chamadas LLM: reconstroi o estado pelos snapshots + deltas, mostra o registro
  // the causal record of the turn and lets you start a fork.
  renderReplay() {
    const box = $('#pane-replay'); if (!box) return;
    const E = this.E;
    if (!this.replay || this.replay.E !== E) { this.replay = new HL.ReplayController(E); this.st.rpTick = null; }
    const R = this.replay;
    const tick = Math.max(0, Math.min(R.maxTick, this.st.rpTick == null ? R.maxTick : this.st.rpTick));
    this.st.rpTick = tick;
    if (!R.state || R.tick !== tick) { try { R.goto(tick); } catch (e) { /* no checkpoint yet */ } }
    const st = R.state || (E ? E.snapshot(true) : null);
    const ver = R.verify(tick);
    const eps = Object.values((E && E.w.episodes) || {});
    const epOpts = eps.map(e => `<option value="${e.t0 == null ? '' : e.t0}">${esc(e.id || '')} · ${esc(e.status || '')} · t${e.t0 == null ? '?' : e.t0}</option>`).join('');
    const agents = st ? Object.values(st.agents || {}) : [];
    const ents = st ? Object.values(st.entities || {}) : [];
    const vars = st ? Object.entries(st.vars || {}) : [];
    const decs = R.decisionsAt(tick), caus = R.causalAt(tick);
    const decRows = decs.map(d => {
      const c = caus.find(x => x.action_id === d.id) || null;
      const dl = c ? c.state_deltas || [] : [];
      return `<tr><td>${esc(d.agent || '')}</td><td>${esc(d.verb || '')}</td><td>${esc(d.status || '')}</td><td>${esc(d.decision_status || '')}</td>
        <td>${esc(String(d.result || '').slice(0, 90))}</td>
        <td>${esc(c ? c.validation.status : '')}</td>
        <td>${dl.length}</td>
        <td><details><summary>raw</summary><pre class="code">${esc(JSON.stringify(d.raw_action || d.action || null, null, 1))}</pre></details></td></tr>`;
    }).join('');
    const causalRows = caus.map(c => `<tr><td>${esc(c.agent || '')}</td><td>${esc(c.intent && c.intent.verb || '')}</td><td>${esc(c.validation && c.validation.status || '')}</td>
      <td>${esc(c.execution && c.execution.status || '')}</td><td>${(c.state_deltas || []).length}</td>
      <td>${esc((c.caused_by || []).join(', '))}</td><td>${esc(String(c.outcome && c.outcome.text || '').slice(0, 80))}</td></tr>`).join('');
    box.innerHTML = `<h3>REPLAY · tick ${tick} de ${R.maxTick}</h3>
      <div class="row">
        <button id="rpFirst">&#9198;</button><button id="rpPrev">&#9664; tick</button><button id="rpPlay">&#9654; PLAY</button>
        <button id="rpNext">tick &#9654;</button><button id="rpLast">&#9197;</button>
        <span class="muted">tick</span><input id="rpTick" type="number" min="0" max="${R.maxTick}" value="${tick}" style="width:70px"><button id="rpGo">GO</button>
        <span class="muted">episode</span><select id="rpEp"><option value="">—</option>${epOpts}</select>
        <button id="rpVerify">VERIFY HASH</button>
        <button id="rp3d">${this.st.rp3d ? 'BACK TO LIVE 3D' : 'SHOW IN 3D'}</button>
        <button id="rpFork">FORK HERE</button>
      </div>
      <div id="rpVer" class="muted">${ver.match === null ? esc(ver.reason || '') : (ver.match ? 'state_hash matches the original run (' + esc(String(ver.expected).slice(0, 16)) + '…)' : '<span style="color:var(--red)">DIVERGENCIA no tick ' + ver.tick + '</span>')}</div>
      <div class="row" style="align-items:flex-start;gap:12px">
        <div style="flex:1"><h3>STATE AT TICK ${tick}</h3>
          <table class="t"><tr><th>agent</th><th>room</th></tr>${agents.map(a => `<tr><td>${esc(a.name || a.id)}</td><td>${esc(a.room || '')}</td></tr>`).join('')}</table>
          <table class="t"><tr><th>entity</th><th>where</th></tr>${ents.map(e => `<tr><td>${esc(e.name || e.id)}</td><td>${esc(e.holder ? 'held by ' + e.holder : (e.room || ''))}</td></tr>`).join('')}</table>
          <table class="t"><tr><th>var</th><th>value</th></tr>${vars.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(JSON.stringify(v))}</td></tr>`).join('')}</table>
        </div>
        <div style="flex:1"><h3>DECISIONS AT TICK ${tick}</h3>
          <table class="t"><tr><th>agent</th><th>verb</th><th>status</th><th>decision_status</th><th>result</th><th>validation</th><th>deltas</th><th></th></tr>${decRows || '<tr><td colspan="8" class="muted">no decision in this tick</td></tr>'}</table>
          <h3>CAUSAL LOG AT TICK ${tick}</h3>
          <table class="t"><tr><th>agent</th><th>intent</th><th>validation</th><th>execution</th><th>deltas</th><th>caused_by</th><th>outcome</th></tr>${causalRows || '<tr><td colspan="7" class="muted">no causal record</td></tr>'}</table>
        </div>
      </div>`;
    const on = (id, fn) => { const el = $('#' + id); if (el) el.onclick = fn; };
    on('rpFirst', () => { this.st.rpTick = 0; this.renderReplay(); });
    on('rpPrev', () => { this.st.rpTick = Math.max(0, this.st.rpTick - 1); this.renderReplay(); });
    on('rpNext', () => { this.st.rpTick = Math.min(R.maxTick, this.st.rpTick + 1); this.renderReplay(); });
    on('rpLast', () => { this.st.rpTick = R.maxTick; this.renderReplay(); });
    on('rpGo', () => { const el = $('#rpTick'); this.st.rpTick = el ? Number(el.value) || 0 : 0; this.renderReplay(); });
    on('rpPlay', () => this.replayPlay());
    on('rpVerify', () => { const v = R.verify(this.st.rpTick); const el = $('#rpVer');
      if (el) el.innerHTML = v.match === null ? esc(v.reason || '') : (v.match ? 'state_hash confere (' + esc(String(v.expected).slice(0, 16)) + '…)' : '<span style="color:var(--red)">DIVERGENCIA no tick ' + v.tick + ' — diff: ' + esc(JSON.stringify((v.diff || []).slice(0, 10))) + '</span>'); });
    on('rp3d', () => {
      this.st.rp3d = !this.st.rp3d;
      if (this.st.rp3d && R.engine) { this.view.setEngine(R.engine); this.toast('3D showing the reconstructed state at tick ' + this.st.rpTick); }
      else { this.view.setEngine(this.E); this.toast('3D back to the live world'); }
      this.renderReplay();
    });
    on('rpFork', () => this.forkReplay(this.st.rpTick));
    const ep = $('#rpEp'); if (ep) ep.onchange = () => { if (ep.value !== '') { this.st.rpTick = Number(ep.value) || 0; this.renderReplay(); } };
  },
  // EN-10.2.4 (#7): automatic playback of the timeline
  replayPlay() {
    if (this.st.rpTimer) { clearInterval(this.st.rpTimer); this.st.rpTimer = null; this.renderReplay(); return; }
    this.st.rpTimer = setInterval(() => {
      const R = this.replay; if (!R) return;
      if (this.st.rpTick >= R.maxTick) { clearInterval(this.st.rpTimer); this.st.rpTimer = null; this.renderReplay(); return; }
      this.st.rpTick = (this.st.rpTick || 0) + 1;
      this.renderReplay();
    }, 350);
    this.renderReplay();
  },
  // EN-10.2.4 (#7): branching — a new child run from the rebuilt tick
  forkReplay(tick) {
    const E = this.E; if (!E || !this.replay) return;
    try {
      const child = this.replay.fork(tick);
      child.w.meta.fork_tick = tick;
      child.w.meta.fork_of = { run_id: E.runId, manifest_hash: E.manifestHash, tick };
      if (this.sim) this.sim.stop();
      this.E = child; this.sim.setEngine(child); this.view.setEngine(child);
      this.replay = null; this.st.rpTick = null; this.st.rp3d = false;
      this.renderReplay(); this.updateTick(); this.updateAgentStats();
      this.toast('Fork created at tick ' + tick + ' (parent manifest ' + String(E.manifestHash || '').slice(0, 12) + '…)');
    } catch (e) { this.toast('Fork failed: ' + e.message); }
  },
  // EN-10.2.4 (#15): the INSPECT tab — what each agent actually received.
  renderInspect() {
    const box = $('#pane-inspect'); if (!box) return;
    const E = this.E; const calls = (E.log.llm || []).slice();
    if (!calls.length) { box.innerHTML = '<div class="muted">No LLM call recorded yet. INSPECT shows the exact package sent to each model: system prompt, filtered observation, history and technical body.</div>'; return; }
    const st = this.st;
    if (st.inspA == null || !calls.some(c => c.id === st.inspA)) st.inspA = calls[0].id;
    if (st.inspB == null || !calls.some(c => c.id === st.inspB)) st.inspB = (calls[1] || calls[0]).id;
    const rows = calls.map(c => {
      const rp = c.request_payload || {};
      const sys = String(rp.system_prompt || ''), obs = JSON.stringify((rp.observation_sent != null ? rp.observation_sent : rp.observation_json) == null ? null : (rp.observation_sent != null ? rp.observation_sent : rp.observation_json)), hist = JSON.stringify(rp.history || []);
      return `<tr data-insp="${c.id}" style="cursor:pointer"><td>${c.tick}</td><td>${esc(c.agent || '')}</td><td>${esc(c.model || '')}</td>
        <td>${c.parse_ok ? 'ok' : esc(String(c.error || '—').slice(0, 40))}</td>
        <td>${sys.length}</td><td>${Math.ceil(sys.length / 4)}</td>
        <td>${hist.length}</td><td>${Math.ceil(hist.length / 4)}</td>
        <td>${obs.length}</td><td>${Math.ceil(obs.length / 4)}</td>
        <td>${Math.ceil((sys.length + hist.length + obs.length) / 4)}</td></tr>`;
    }).join('');
    const A = calls.find(c => c.id === st.inspA) || calls[0];
    const B = calls.find(c => c.id === st.inspB) || calls[0];
    const opt = sel => calls.map(c => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>#${c.id} · t${c.tick} · ${esc(c.agent || '')} · ${esc(c.model || '')}</option>`).join('');
    const block = (label, a, b) => {
      const A1 = String(a == null ? '' : a), B1 = String(b == null ? '' : b);
      const dl = diffLines(A1, B1);
      const changed = dl.filter(x => x.t === 'diff').length;
      const body = dl.map(x => x.t === 'same'
        ? `<tr><td class="muted">${esc(x.a)}</td><td class="muted">${esc(x.b)}</td></tr>`
        : `<tr><td style="background:rgba(224,108,117,.14)">${esc(x.a)}</td><td style="background:rgba(224,108,117,.14)">${esc(x.b)}</td></tr>`).join('');
      return `<h3>${esc(label)} <span class="muted">A ${A1.length} chars · B ${B1.length} chars · ${changed} differing line(s)</span></h3>
        <table class="t"><tr><th>A · #${A.id} ${esc(A.agent || '')}</th><th>B · #${B.id} ${esc(B.agent || '')}</th></tr>${body}</table>`;
    };
    const rpA = A.request_payload || {}, rpB = B.request_payload || {};
    const rawA = A.raw || {}, rawB = B.raw || {};
    box.innerHTML = `<h3>WHAT EACH AGENT RECEIVED</h3>
      <div class="muted">One row per LLM call. Counts are exact characters and an estimated token count (chars / 4) for each block. Click a row to load it into A.</div>
      <table class="t"><tr><th>tick</th><th>agent</th><th>model</th><th>status</th><th>sys ch</th><th>sys tok</th><th>hist ch</th><th>hist tok</th><th>obs ch</th><th>obs tok</th><th>total tok</th></tr>${rows}</table>
      <div class="row"><span>A</span><select id="inspA">${opt(st.inspA)}</select><span>B</span><select id="inspB">${opt(st.inspB)}</select>
        <button id="inspSameTick">PAIR BY TICK</button></div>
      ${block('SYSTEM PROMPT', rpA.system_prompt, rpB.system_prompt)}
      ${block('HISTORY (as sent)', JSON.stringify(rpA.history || []), JSON.stringify(rpB.history || []))}
      ${block('OBSERVATION (as sent)', JSON.stringify((rpA.observation_sent != null ? rpA.observation_sent : rpA.observation_json) == null ? null : (rpA.observation_sent != null ? rpA.observation_sent : rpA.observation_json)), JSON.stringify((rpB.observation_sent != null ? rpB.observation_sent : rpB.observation_json) == null ? null : (rpB.observation_sent != null ? rpB.observation_sent : rpB.observation_json)))}
      ${block('TECHNICAL BODY', JSON.stringify(rpA.request || null), JSON.stringify(rpB.request || null))}
      ${block('RAW RESPONSE', rawA.content, rawB.content)}
      <h3>OUTPUT SCHEMA REQUIRED</h3>
      <div class="row"><div style="flex:1"><div class="muted">A</div><pre class="code">${esc(JSON.stringify(rpA.output_schema || null, null, 1))}</pre></div>
      <div style="flex:1"><div class="muted">B</div><pre class="code">${esc(JSON.stringify(rpB.output_schema || null, null, 1))}</pre></div></div>`;
    const a = $('#inspA'), b = $('#inspB');
    if (a) a.onchange = () => { this.st.inspA = Number(a.value); this.renderInspect(); };
    if (b) b.onchange = () => { this.st.inspB = Number(b.value); this.renderInspect(); };
    const pt = $('#inspSameTick');
    if (pt) pt.onclick = () => {
      const tick = A.tick; const same = calls.filter(c => c.tick === tick);
      this.st.inspA = (same[0] || A).id; this.st.inspB = (same[1] || same[0] || A).id; this.renderInspect();
    };
    box.querySelectorAll('tr[data-insp]').forEach(tr => { tr.onclick = () => { this.st.inspA = Number(tr.dataset.insp); this.renderInspect(); }; });
  },
  // ----- AGENTS tab -----
  renderAgents() {
    const E = this.E; const provOpts = sel => Object.entries(providers).map(([k, p]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${esc(p.label)}</option>`).join('');
    const shapes = ['octa', 'icosa', 'tetra', 'dodeca', 'sphere', 'box', 'cone', 'torus'];
    let h = `<h3>LLM PROVIDERS</h3><div class="muted">Any OpenAI-compatible API (OpenRouter, DeepSeek, Ollama, LM Studio...) or the Anthropic API. Keys stay only in this tab's memory unless you tick "remember".</div>
    <table class="t"><tr><th>provider</th><th>base URL</th><th>API key</th><th>catalog</th></tr>${Object.entries(providers).map(([k, p]) => `<tr data-p="${k}"><td>${esc(p.label)}</td><td><input data-pk="baseUrl" value="${esc(p.baseUrl)}" size="34"></td><td><input data-pk="key" type="password" value="${esc(p.key)}" size="26" placeholder="${/localhost/.test(p.baseUrl) ? '(optional)' : 'sk-...'}"></td><td><button data-act="syncmodels" title="fetch /models and validate context_length, prices and supported_parameters">&#8635; MODELS</button></td></tr>`).join('')}</table>
    <label><input type="checkbox" id="remKeys"${isRememberKeys() ? ' checked' : ''}>remember keys in this browser (localStorage)</label>
    <h3>MOCK TAPE (mock://tape)</h3>
    <div class="muted">Loads a tape of decisions in JSONL, indexed by (tick, agent_id). Each line: <code>{"tick":1,"agent":"a1","decision":{"action":{"do":"look"}}}</code> (it also accepts <code>action</code> in place of <code>decision</code>). Agents with the <i>Mock · .jsonl tape</i> provider execute the tape; the turns with no entry are absent decisions, never <code>{do:"wait"}</code>.</div>
    <div class="row"><input type="file" id="mockTapeFile" accept=".jsonl,.json,application/json" hidden>
      <button data-act="mocktapeload">LOAD TAPE (.jsonl)</button><button data-act="mocktapeclear">CLEAR</button>
      <span class="muted" id="mockTapeNote">${this.st.mockTapeNote || 'no tape loaded'}</span></div>
    <div class="row"><span class="muted">fitas embutidas (EN-10.3 · P8)</span><select id="p8TapeSel">${Object.entries(HW.P8_TAPES || {}).map(([k, v]) => `<option value="${esc(k)}">${esc(v.label || k)}</option>`).join('')}</select>
      <button data-act="p8tapeload">LOAD EMBEDDED TAPE</button><span class="muted">the tape names the hidden truth of the protocol through "@vars.x" — por isso vale para qualquer semente</span></div>
    <div id="modelSync" class="muted"></div>
    <div id="preflightBox"></div>
    <h3>INHABITANTS</h3>`;
    // The ceilings of a controller architecture (controller.architectureLimits): blank is no ceiling, the engine keeps none of its own.
    const archFields = [['queryChars', 'query chars', 'The most characters of a recall query.'],
      ['recallEpisodes', 'recall episodes', 'The most episodes a recall asked for by the model returns. Blank: every matching episode.'],
      ['preloadedEpisodes', 'preloaded episodes', 'The most episodes retrieved automatically at the start of a turn. Blank: every previous observation.'],
      ['expressionChars', 'expr chars', 'The most characters of an arithmetic expression.'],
      ['expressionTokens', 'expr tokens', 'The most tokens of an arithmetic expression.'],
      ['statValues', 'stat values', 'The most values of a statistics request.'],
      ['statMagnitude', 'stat magnitude', 'The largest absolute value of a statistic.'],
      ['toolRequests', 'tool requests', 'The most tool requests honoured in one pass. Blank: every request.'],
      ['draftChars', 'draft chars', 'The most characters of a specialist draft kept for the coordinator. Blank: the whole draft.'],
      ['frameSize', 'frame px', 'The side of the vision frame in pixels. It must be declared: without it the engine refuses to run a vision controller (112 is the native resolution).']];
    for (const a of Object.values(E.w.agents)) {
      const c = a.controller || {}; const isL = c.type === 'llm';
      const archMode = E.w.meta.architectureMode || c.architecture || 'legacy', al = c.architectureLimits || {};
      h += `<div class="card" data-id="${esc(a.id)}">
      <div class="top"><b style="color:${this.colorOf(a.id)}">${GLYPH[a.shape] || '◆'} ${esc(a.name)}</b><span class="muted">id ${esc(a.id)}</span><span class="muted" data-stat></span>
        <button data-act="pov">VIEW</button><button data-act="test"${isL ? '' : ' disabled'}>TEST LLM</button><button data-act="remove">REMOVE</button></div>
      <div class="row">
        <span class="f"><span>name</span><input data-k="name" value="${esc(a.name)}" size="12"></span>
        <span class="f"><span>shape</span><select data-k="shape">${shapes.map(s => `<option${s === a.shape ? ' selected' : ''}>${s}</option>`).join('')}</select></span>
        <span class="f"><span>controller</span><select data-k="controller.type"><option value="bot"${c.type === 'bot' ? ' selected' : ''}>bot (free, no LLM)</option><option value="llm"${isL ? ' selected' : ''}>LLM</option><option value="manual"${c.type === 'manual' ? ' selected' : ''}>manual (you reply)</option><option value="script"${c.type === 'script' ? ' selected' : ''}>scripted extra (waits; moved by script)</option></select></span>
        <label><input type="checkbox" data-k="active"${a.active ? ' checked' : ''}>active</label>
        <label title="can use define_rule and create objects with rules; receives the author guide in its prompt"><input type="checkbox" data-k="canAuthor"${a.canAuthor ? ' checked' : ''}>author</label>
      </div>
      <div class="row" style="${isL ? '' : 'display:none'}" data-llm>
        <span class="f"><span>provider</span><select data-k="controller.provider">${provOpts(c.provider || 'openrouter')}</select></span>
        <span class="f"><span>architecture</span><select data-k="controller.architecture"><option value="legacy">legacy</option>${HL.ARCHITECTURES.map(x=>`<option value="${x.id}"${c.architecture===x.id?' selected':''}>${esc(x.label)}</option>`).join('')}</select></span>
        <span class="f"><span>model</span><input data-k="controller.model" value="${esc(c.model || '')}" size="28" placeholder="model id at the provider"></span>
        <span class="f" title="Blank or 0 = OFF (default); a positive integer explicitly sets the output-token cap for this agent."><span>max tokens</span><input data-k="controller.maxTokens" type="number" min="0" step="1" value="${esc(c.maxTokens==null||c.maxTokens==='off'||c.maxTokens===0?'':c.maxTokens)}" size="6" placeholder="off"></span>
        <span class="f"><span>temp</span><input data-k="controller.temperature" value="${esc(c.temperature == null ? '' : c.temperature)}" size="4" placeholder="default"></span>
        <span class="f" title="0 = no chat history; memory comes only from recent/notes"><span>context turns</span><input data-k="controller.ctxTurns" value="${esc(c.ctxTurns == null ? 0 : c.ctxTurns)}" size="3"></span>
        <span class="f"><span>timeout s</span><input data-k="controller.timeout" value="${esc(c.timeout == null ? 90 : c.timeout)}" size="3"></span>
        <label title="requests response_format json_object (only providers that support it)"><input type="checkbox" data-k="controller.jsonMode"${c.jsonMode ? ' checked' : ''}>json mode</label>
        <span class="f" title="Default = omite o objeto reasoning; Disabled = effort none"><span>reasoning</span><select data-k="controller.reasoningMode"><option value="default"${c.reasoningMode !== 'effort' && c.reasoningMode !== 'disabled' ? ' selected' : ''}>default</option><option value="effort"${c.reasoningMode === 'effort' ? ' selected' : ''}>effort</option><option value="disabled"${c.reasoningMode === 'disabled' ? ' selected' : ''}>disabled</option></select></span>
        <span class="f" title="reasoning level (sent only in effort mode)"><span>effort</span><select data-k="controller.reasoningEffort">${['minimal', 'low', 'medium', 'high', 'xhigh', 'max'].map(x => `<option value="${x}"${c.reasoningEffort === x ? ' selected' : ''}>${x}</option>`).join('')}</select></span>
        <span class="f" title="output mode: text_json (default) | json_object | json_schema (Structured Outputs) | native_tools"><span>output</span><select data-k="controller.outputMode"><option value="text_json"${(!c.outputMode || c.outputMode === 'text_json') ? ' selected' : ''}>text_json</option><option value="json_object"${c.outputMode === 'json_object' ? ' selected' : ''}>json_object</option><option value="json_schema"${c.outputMode === 'json_schema' ? ' selected' : ''}>json_schema</option><option value="native_tools"${c.outputMode === 'native_tools' ? ' selected' : ''}>native_tools</option></select></span>
        <span class="f" title="fallback when the model metadata cannot be fetched: error (default) | operator"><span>meta fallback</span><select data-k="controller.modelMetaFallback"><option value="error"${(!c.modelMetaFallback || c.modelMetaFallback === 'error') ? ' selected' : ''}>error</option><option value="operator"${c.modelMetaFallback === 'operator' ? ' selected' : ''}>operator</option></select></span>
        <span class="f" title="provider ordering (OpenRouter)"><span>sort</span><select data-k="controller.providerSort">${['default', 'latency', 'throughput', 'price'].map(x => `<option value="${x}"${(c.providerSort || 'default') === x ? ' selected' : ''}>${x}</option>`).join('')}</select></span>
        <span class="f" title="API seed (recorded separately from the world seed)"><span>api seed</span><input data-k="controller.apiSeed" value="${esc(c.apiSeed == null ? '' : c.apiSeed)}" size="5" placeholder="none"></span>
      </div>
      <div class="row" style="${isL && archMode !== 'legacy' ? '' : 'display:none'}" data-archlim>
        <span class="muted" title="controller.architectureLimits: the ceilings of the controller architecture. Blank = no ceiling, and the engine warns before the run; the vision frame is the exception: its size must be declared.">architecture limits${E.w.meta.architectureMode ? ' · world ' + esc(E.w.meta.architectureMode) : ''}</span>
        ${archFields.map(f => `<span class="f" title="${esc(f[2])}"><span>${esc(f[1])}</span><input data-k="controller.architectureLimits.${f[0]}" type="number" min="0" step="${f[0] === 'statMagnitude' ? 'any' : '1'}" value="${esc(al[f[0]] == null ? '' : al[f[0]])}" size="6" placeholder="${f[0] === 'frameSize' ? 'declare' : 'none'}"></span>`).join('')}
      </div>
      <div class="row"><span class="f" style="flex:1"><span>goal</span><input data-k="goal" value="${esc(a.goal)}" style="flex:1" placeholder="empty = free exploration"></span></div>
      <div class="row"><span class="f" style="flex:1"><span>persona</span><input data-k="persona" value="${esc(a.persona)}" style="flex:1" placeholder="optional"></span></div>
      <div class="out muted" data-out></div></div>`;
    }
    h += `<div class="row"><button data-act="add">+ AGENT</button><span class="muted">Changes apply from the next tick. New agents enter at ${esc((E.w.rooms[E.w.meta.spawn] || {}).name)}. ↺ restarts the world with this configuration.</span></div>`;
    $('#pane-agents').innerHTML = h;
    this.updateAgentStats();
  },
  updateAgentStats() {
    if (!this.E) return;
    for (const card of $$('#pane-agents .card')) {
      const a = this.E.w.agents[card.dataset.id]; if (!a) continue; const m = this.E.mind(a.id);
      const s = card.querySelector('[data-stat]'); if (s) s.textContent = `· ${(this.E.w.rooms[a.room] || {}).name} · ${a.stats.actions} actions · ${m.notes.length} notes · ${Object.keys(m.visited).length} known rooms`;
    }
  },
  onAgentField(e, isChange) {
    const t = e.target;
    if (t.id === 'remKeys') { setRememberKeys(t.checked); return; }
    const pr = t.closest('tr[data-p]');
    if (pr && t.dataset.pk) { providers[pr.dataset.p][t.dataset.pk] = t.value.trim(); saveProviders(); return; }
    const card = t.closest('.card'); if (!card || !t.dataset.k) return;
    if (!isChange && (t.tagName === 'SELECT' || t.type === 'checkbox')) return;
    const a = this.E.w.agents[card.dataset.id]; if (!a) return;
    const k = t.dataset.k; let v = t.type === 'checkbox' ? t.checked : t.value;
    if (k.startsWith('controller.')) {
      const f = k.slice(11); const c = Object.assign({}, a.controller);
      if (f.startsWith('architectureLimits.')) {
        // A ceiling of the controller architecture: blank removes the declaration (no ceiling).
        const key = f.slice(19), lim = Object.assign({}, c.architectureLimits), n = v === '' ? null : Number(v);
        if (n !== null && (!Number.isFinite(n) || n < (key === 'frameSize' ? 1 : 0))) { this.toast(key === 'frameSize' ? 'The size of the vision frame is a number >= 1.' : 'An architecture limit is blank (no ceiling) or a number >= 0.'); return; }
        if (n === null) delete lim[key]; else lim[key] = n;
        if (Object.keys(lim).length) c.architectureLimits = lim; else delete c.architectureLimits;
        this.E.setController(a.id, c);
        if (typeof this.renderPreflight === 'function') this.renderPreflight();
      } else {
        if (['temperature', 'maxTokens', 'ctxTurns', 'timeout', 'apiSeed'].includes(f)) v = v === '' ? null : Number(v);
        if (f === 'maxTokens' && v !== null && (!Number.isSafeInteger(v) || v < 0)) { this.toast('Max tokens must be off or a positive integer.'); return; }
        if (f === 'maxTokens' && v === 0) v = null;
        c[f] = v; if (f === 'type' && v === 'llm' && !c.provider) c.provider = 'openrouter';
        this.E.setController(a.id, c);
        if (f === 'type') { card.querySelector('[data-llm]').style.display = v === 'llm' ? '' : 'none'; card.querySelector('[data-act=test]').disabled = v !== 'llm'; }
        if (f === 'type' || f === 'architecture') {
          const row = card.querySelector('[data-archlim]');
          if (row) row.style.display = (c.type === 'llm' && (this.E.w.meta.architectureMode || c.architecture || 'legacy') !== 'legacy') ? '' : 'none';
        }
      }
    } else {
      a[k] = v;
      if (k === 'name') { card.querySelector('b').textContent = (GLYPH[a.shape] || '◆') + ' ' + v; this.renderFilters(); }
      if (k === 'shape') card.querySelector('b').textContent = (GLYPH[v] || '◆') + ' ' + a.name;
    }
    this.view.refresh(); this.saveSetup();
  },
  // A tape of decisions in JSONL, indexed by (tick, agent_id). The file box of the AGENTS tab and the
  // harness command (Phase 1g) both come through here.
  loadMockTapeText(raw) {
    const recs = []; let bad = 0;
    for (const line of String(raw || '').split(/\r?\n/)) {
      const t = line.trim(); if (!t || t[0] === '#') continue;
      let r; try { r = JSON.parse(t); } catch (err) { bad++; continue; }
      if (!r || r.tick == null) { bad++; continue; }
      const agent = r.agent || r.agent_id || r.id;
      if (!agent) { bad++; continue; }
      const decision = r.decision || (r.action ? { action: r.action } : null);
      if (!decision) { bad++; continue; }
      recs.push({ tick: Number(r.tick), agent: String(agent), decision });
    }
    this.mockTape = recs;
    this.st.mockTapeNote = recs.length + ' entry/entries in the tape' + (bad ? ' · ' + bad + ' line(s) ignored' : '');
    this.renderAgents();
    this.toast('Mock tape loaded: ' + recs.length + ' entries.');
    return { entries: recs.length, ignored: bad, note: this.st.mockTapeNote };
  },
  async onAgentClick(e) {
    const act = e.target.dataset.act; if (!act) return;
    if (act === 'syncmodels') { const tr = e.target.closest('tr[data-p]'); if (tr) this.syncModels(tr.dataset.p); return; }
    // EN-10.2.4 (#14): the mock://tape
    if (act === 'mocktapeload') { const el = $('#mockTapeFile'); if (el) el.click(); return; }
    if (act === 'mocktapeclear') { this.mockTape = []; this.st.mockTapeNote = 'no tape loaded'; this.renderAgents(); this.toast('Mock tape cleared.'); return; }
    // EN-10.3: fitas embutidas da suite P8
    if (act === 'p8tapeload') { const sel = $('#p8TapeSel'); if (sel) this.loadP8Tape(sel.value); return; }
    if (act === 'add') {
      let i = Object.keys(this.E.w.agents).length + 1; while (this.E.get('agent_' + i)) i++;
      const shapes = ['dodeca', 'sphere', 'box', 'cone', 'torus', 'octa', 'icosa', 'tetra'];
      try { this.E.addAgent({ id: 'agent_' + i, name: 'AGENT ' + i, shape: shapes[i % shapes.length], controller: { type: 'bot' } }); } catch (x) { this.toast(x.message); return; }
      this.colorOf('agent_' + i); this.renderAgents(); this.renderFilters(); this.view.refresh(); this.saveSetup(); return;
    }
    const card = e.target.closest('.card'); if (!card) return; const id = card.dataset.id; const a = this.E.w.agents[id]; if (!a) return;
    if (act === 'pov') { this.inspect('agent', id); this.enterPov(id); }
    if (act === 'remove') { if (!confirmRemove(a.name)) return; this.E.removeAgent(id); delete this.sim.bots[id]; this.renderAgents(); this.renderFilters(); this.view.refresh(); this.saveSetup(); }
    if (act === 'test') {
      const out = card.querySelector('[data-out]'); out.textContent = 'testing…';
      const c = a.controller, prov = providers[c.provider || 'openrouter'];
      const t0 = performance.now();
      try {
        const r = await callLLM(prov, Object.assign({}, c, { jsonMode: false }), [{ role: 'system', content: 'Reply only with JSON.' }, { role: 'user', content: 'Reply exactly: {"ok":true}' }], undefined);
        out.textContent = `✓ ${Math.round(performance.now() - t0)} ms · response: ${trunc(r.text, 120)}`;
      } catch (x) { out.innerHTML = '<span class="red">✗ ' + esc(x.message) + (/fetch|Network/i.test(x.message) ? ' (network/CORS — see HELP)' : '') + '</span>'; }
    }
  },
  // ----- DATA tab -----
  renderData() {
    const E = this.E; if (!E) return; const L = E.log;
    const tokIn = L.llm.reduce((s, c) => s + (c.tokens_in || 0), 0), tokOut = L.llm.reduce((s, c) => s + (c.tokens_out || 0), 0);
    const errs = L.events.filter(e => e.type === 'error').length;
    const rows = Object.values(E.w.agents).map(a => {
      const ds = L.decisions.filter(d => d.agent === a.id); const calls = L.llm.filter(c => c.agent === a.id && c.provider !== 'manual');
      const lat = calls.filter(c => c.latency_ms != null); const st = s => ds.filter(d => d.status === s).length;
      const conf = ds.filter(d => d.confidence != null);
      return `<tr><td style="color:${this.colorOf(a.id)}">${esc(a.name)}</td><td>${esc(a.model)}</td><td>${ds.length}</td><td>${st('ok')}</td><td>${st('none')}</td><td>${st('fail') + st('blocked')}</td><td>${conf.length ? (conf.reduce((s, d) => s + d.confidence, 0) / conf.length).toFixed(2) : '–'}</td><td>${E.mind(a.id).notes.length}</td><td>${Object.keys(E.mind(a.id).visited).length}</td><td>${lat.length ? Math.round(lat.reduce((s, c) => s + c.latency_ms, 0) / lat.length) + ' ms' : '–'}</td><td>${calls.reduce((s, c) => s + (c.tokens_in || 0) + (c.tokens_out || 0), 0) || '–'}</td><td>${calls.filter(c => c.error).length}</td></tr>`;
    }).join('');
    const scored = L.forecasts.filter(f => f.brier !== null);
    const forecastTable = scored.length ? '<h3>Verified forecasts</h3><div>Mean Brier loss: ' + (scored.reduce((sum,f)=>sum+f.brier,0)/scored.length).toFixed(3) + ' · '+scored.length+' scored</div><table class="t"><tr><th>Turn</th><th>Agent</th><th>Question</th><th>P(yes)</th><th>Outcome</th><th>Brier</th></tr>' + scored.slice(-50).map(f=>'<tr><td>'+f.tick+'</td><td>'+esc(f.agent)+'</td><td>'+esc(f.id)+'</td><td>'+f.p+'</td><td>'+(f.outcome?'Yes':'No')+'</td><td>'+f.brier.toFixed(3)+'</td></tr>').join('') + '</table>' : '';
    $('#pane-data').innerHTML = `<div class="grid2">
      <div class="kv"><span>run</span> ${esc(E.runId)}</div><div class="kv"><span>world</span> ${esc(E.w.meta.name)}</div>
      <div class="kv"><span>seed</span> ${E.w.meta.seed}</div><div class="kv"><span>tick</span> ${E.w.meta.tick}</div>
      <div class="kv"><span>events</span> ${L.events.length}</div><div class="kv"><span>decisions</span> ${L.decisions.length}</div>
      <div class="kv"><span>observations</span> ${L.observations.length}</div><div class="kv"><span>LLM calls</span> ${L.llm.length}</div>
      <div class="kv"><span>tokens in/out</span> ${tokIn} / ${tokOut}</div><div class="kv"><span>rule errors</span> ${errs}</div>
      <div class="kv"><span>memory operations</span> ${L.memory.length}</div><div class="kv"><span>rules fired</span> ${L.events.filter(e => e.type === 'rule').length}</div></div>
      <table class="t"><tr><th>agent</th><th>model</th><th>decisions</th><th>ok</th><th>no effect</th><th>failures</th><th>mean confidence</th><th>notes</th><th>rooms</th><th>latency</th><th>tokens</th><th>LLM errors</th></tr>${rows}</table>
      ${forecastTable}<h3>EXPORT</h3>
      <div class="row"><button data-exp="bundle">FULL JSON</button><button data-exp="halrun">RUN PACKAGE (.halrun.json)</button><button data-exp="sql">SQLITE (.sql)</button><button data-exp="events">EVENTS (.jsonl)</button><button data-exp="decisions">DECISIONS (.csv)</button><button data-exp="obs">OBSERVATIONS (.jsonl)</button><button data-exp="llm">LLM CALLS (.jsonl)</button></div>
      <div class="muted">The .sql file creates the tables run, agents, events, decisions, observations, llm_calls, prompts, memory_ops, knowledge, checkpoints, personal, forecasts, rounds, metrics and truth. Usage: <code>sqlite3 house.db &lt; file.sql</code>. The full JSON includes the initial world, the final state, the bots' state and every log — open the complete JSON in the WORLD tab and click LOAD to restore its final state, controller state and archived history.</div>`;
  },
  exportData(kind) {
    const E = this.E, L = E.log, base = 'house_' + E.runId;
    if (kind === 'bundle') download(base + '.json', JSON.stringify(this.bundle()));
    if (kind === 'halrun') download(base + '.halrun.json', JSON.stringify(this.runPackage()));
    if (kind === 'sql') download(base + '.sql', buildSQL(E, this), 'application/sql');
    // EN-10.2.4 (#5): the header of each JSONL carries the run's manifest_hash.
    const hdr = JSON.stringify({ _header: true, format: 'house-at-the-limit/jsonl@1', manifest_hash: E.manifestHash || null, run_id: E.runId, instrument_version: INSTRUMENT_VERSION });
    if (kind === 'events') download(base + '_events.jsonl', [hdr].concat(L.events.map(x => JSON.stringify(x))).join('\n'), 'application/x-ndjson');
    if (kind === 'obs') download(base + '_observations.jsonl', [hdr].concat(L.observations.map(x => JSON.stringify(x))).join('\n'), 'application/x-ndjson');
    if (kind === 'llm') download(base + '_llm.jsonl', [hdr].concat(L.llm.map(x => JSON.stringify(Object.assign({}, x, { system_prompt: L.prompts[x.system_hash] })))).join('\n'), 'application/x-ndjson');
    if (kind === 'decisions') {
      const cols = ['id', 'tick', 'agent', 'name', 'controller', 'model', 'order', 'room', 'verb', 'status', 'confidence', 'think', 'predict', 'note', 'action', 'result', 'error', 'latency_ms', 'llm_call'];
      const q = v => { if (v == null) return ''; if (typeof v === 'object') v = JSON.stringify(v); v = String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
      download(base + '_decisions.csv', '\ufeff' + cols.join(',') + '\n' + L.decisions.map(d => cols.map(c => q(d[c])).join(',')).join('\n'), 'text/csv');
    }
  },
  // EN-10.2.4 (#12): pacote autocontido (.halrun.json) — manifesto, S_0,
  // snapshots, deltas, causal_log, llm_log, hashes e metricas.
  runPackage() {
    const E = this.E, L = E.log;
    const bots = {}; for (const k in (this.sim.bots || {})) bots[k] = this.sim.bots[k].state();
    return {
      format: 'house-at-the-limit/halrun@1',
      instrument_version: INSTRUMENT_VERSION,
      manifest_hash: E.manifestHash || null,
      // EN-10.3: the canonical manifest string, exported by the engine's own serialiser
      // do motor. O pipeline Python confere sha256(canonical_payload) == manifest_hash
      // without reimplementing the canonicalisation: JS <-> Python parity by construction.
      canonical_payload: E.runManifest ? HL.canonicalSerialize(E.runManifest) : null,
      run_manifest: E.runManifest || null,
      manifest_negotiated: E.manifestNegotiated || {},
      run_id: E.runId, started_at: E.startedAt, exported_at: new Date().toISOString(),
      world_name: E.w.meta.name, seed: E.w.meta.seed, final_tick: E.w.meta.tick,
      variant: E.w.meta.variant || null, params: E.w.meta.paramsResolved || null,
      protocol: E.w.meta.protocol || null, condition: E.w.meta.condition || null,
      initial_state: clone(E.initialSpec), final_state: E.snapshot(true),
      snapshots: (E.checkpoints || []).filter(c => c.snapshot).map(c => ({ tick: c.tick, snapshot: c.snapshot })),
      deltas: (E.checkpoints || []).filter(c => c.delta).map(c => ({ tick: c.tick, delta: c.delta })),
      causal_log: L.causal || [], llm_log: L.llm || [], decisions: L.decisions || [],
      events: L.events || [], observations: L.observations || [], personal: L.personal || [],
      forecasts: L.forecasts || [], rounds: L.rounds || [], memory_ops: L.memory || [],
      knowledge: L.knowledge || [], prompts: L.prompts || {},
      state_hashes: L.hashes || [], invariants: L.invariants || [],
      metrics: HL.computeMetrics(E), truth: HL.truthRows(E),
      bot_states: bots
    };
  },
  // EN-10.2.4 (#12): importa um pacote .halrun.json — valida manifest_hash e
  // state_hashes; abre em modo replay (inspecao) ou retoma a execucao.
  async importRun(pkg, mode) {
    const issues = [];
    if (!pkg || typeof pkg !== 'object') throw new Error('not a HAL run package');
    if (pkg.format !== 'house-at-the-limit/halrun@1') issues.push({ code: 'format', text: 'unexpected package format: ' + pkg.format });
    let manifestOk = null;
    if (pkg.manifest_hash && pkg.run_manifest) {
      manifestOk = HL.sha256(HL.canonicalSerialize(pkg.run_manifest)) === pkg.manifest_hash;
      if (!manifestOk) issues.push({ code: 'manifest_hash_mismatch', text: 'manifest_hash does not match the run_manifest inside the package' });
    } else issues.push({ code: 'manifest_missing', text: 'package has no manifest_hash / run_manifest' });
    // checks the recorded state hashes against the package's snapshots
    let checked = 0, ok = 0;
    const cps = (pkg.snapshots || []).slice().sort((a, b) => a.tick - b.tick);
    const dts = (pkg.deltas || []).slice().sort((a, b) => a.tick - b.tick);
    for (const h of (pkg.state_hashes || [])) {
      const base = cps.filter(c => c.tick <= h.tick).at(-1);
      if (!base) continue;
      checked++;
      try {
        // rebuilds the state of the tick (base snapshot + deltas up to there)
        let state = clone(base.snapshot);
        for (const d of dts) if (d.tick > base.tick && d.tick <= h.tick) state = HL.applyDeltaTo(state, d.delta);
        if (HL.sha256(HL.canonicalSerialize(state)) === h.hash) ok++;
      } catch (e) { /* ignora */ }
    }
    if (checked && ok !== checked) issues.push({ code: 'state_hash_mismatch', text: ok + '/' + checked + ' state hashes match the snapshots in the package' });
    const report = { format: pkg.format, run_id: pkg.run_id || null, manifest_hash: pkg.manifest_hash || null,
      manifest_ok: manifestOk, state_hashes_checked: checked, state_hashes_ok: ok, issues };
    if (mode === 'resume') {
      if (!pkg.final_state) throw new Error('package has no final_state');
      const E = new Engine(clone(pkg.final_state));
      if (pkg.bot_states) for (const k in pkg.bot_states) E.log.__bots = E.log.__bots || {};
      const map = { personal: 'personal', forecasts: 'forecasts', rounds: 'rounds', events: 'events',
        decisions: 'decisions', observations: 'observations', llm: 'llm_calls', memory: 'memory_ops',
        knowledge: 'knowledge', causal: 'causal_log', hashes: 'state_hashes', invariants: 'invariants' };
      for (const [key, src] of Object.entries(map)) if (Array.isArray(pkg[src])) E.log[key] = clone(pkg[src]);
      if (pkg.prompts) E.log.prompts = clone(pkg.prompts);
      if (pkg.snapshots) {
        E.checkpoints = [];
        for (const s of pkg.snapshots) E.checkpoints.push({ tick: s.tick, kind: 'base', snapshot: clone(s.snapshot), delta: null });
        for (const d of (pkg.deltas || [])) E.checkpoints.push({ tick: d.tick, kind: 'delta', snapshot: null, delta: clone(d.delta) });
        E.checkpoints.sort((a, b) => a.tick - b.tick);
      }
      E.runManifest = pkg.run_manifest || null; E.manifestHash = pkg.manifest_hash || null;
      E.manifestNegotiated = pkg.manifest_negotiated || {};
      if (this.sim) this.sim.stop();
      this.E = E; this.sim.setEngine(E, pkg.bot_states); this.view.setEngine(E);
      this.replay = null; this.st.rpTick = null;
      this.renderAgents(); this.renderData(); this.updateTick();
      this.toast('Run imported and resumed at tick ' + E.w.meta.tick + (issues.length ? ' (' + issues.length + ' integrity issue(s))' : ''));
    } else {
      // replay/inspect mode: opens the timeline of the package
      const E = new Engine(clone(pkg.final_state || pkg.initial_state));
      E.checkpoints = [];
      for (const s of (pkg.snapshots || [])) E.checkpoints.push({ tick: s.tick, kind: 'base', snapshot: clone(s.snapshot), delta: null });
      for (const d of (pkg.deltas || [])) E.checkpoints.push({ tick: d.tick, kind: 'delta', snapshot: null, delta: clone(d.delta) });
      E.checkpoints.sort((a, b) => a.tick - b.tick);
      this.replay = new HL.ReplayController(E, { checkpoints: E.checkpoints, log: {
        decisions: pkg.decisions || [], causal: pkg.causal_log || [], llm: pkg.llm_calls || pkg.llm_log || [], hashes: pkg.state_hashes || [] },
        manifest_hash: pkg.manifest_hash || null });
      this.st.rpTick = null; this.st.rp3d = false;
      this.showTab('replay');
      this.toast('Package opened in replay mode' + (issues.length ? ' (' + issues.length + ' integrity issue(s))' : ''));
    }
    return report;
  },
  bundle() {
    const E = this.E, L = E.log;
    const bots = {}; for (const k in this.sim.bots) bots[k] = this.sim.bots[k].state();
    const out = { format: 'house-at-the-limit/run@2', instrument_version: INSTRUMENT_VERSION, manifest_hash: E.manifestHash || null,
      // EN-10.3: the same canonical string in the bundle — the integrity check
      // does not depend on which of the two exports was generated.
      canonical_payload: E.runManifest ? HL.canonicalSerialize(E.runManifest) : null, run_manifest: E.runManifest || null, manifest_negotiated: E.manifestNegotiated || {}, run_id: E.runId, started_at: E.startedAt, exported_at: new Date().toISOString(), world_name: E.w.meta.name, seed: E.w.meta.seed, final_tick: E.w.meta.tick, variant: E.w.meta.variant || null, params: E.w.meta.paramsResolved || null, protocol: E.w.meta.protocol || null, truth: HL.truthRows(E), metrics: HL.computeMetrics(E), initial_spec: E.initialSpec, final_state: E.snapshot(true), bot_states: bots, personal: L.personal, forecasts: L.forecasts, rounds: L.rounds, events: L.events, decisions: L.decisions, observations: L.observations, llm_calls: L.llm, prompts: L.prompts, memory_ops: L.memory, knowledge: L.knowledge, checkpoints: E.checkpoints };
    // house mode: one report per episode (window, truth, metrics, contamination)
    if (Object.keys(E.w.episodes || {}).length) out.episodes = E.episodeReport();
    if (E.w.meta.condition) out.condition = E.w.meta.condition;
    return out;
  },
  // ----- HELP tab -----
  renderHelp() {
    $('#pane-help').innerHTML = `<h3>EXPERIMENTS</h3><p>Choose SCENARIOS, then STEP. In A, click each agent to compare their journals. The participant's name in the bar opens the actual input for its last turn. In B, STEP several times to sample the dial. Edit meta.clues in WORLD to hide, delay or redirect the hint. Each roll needs a forecast. In C, both choices resolve together. The demos default to local bots. For independent model decisions, set each controller in AGENTS to LLM and configure its provider before stepping. Full run JSON includes the complete records.</p><h3>WHAT THIS IS</h3>
<div>A house made for language models. The engine (deterministic, seeded) holds reality; each agent receives only what it perceives — as compact JSON — and replies with an action in JSON. The top half is a visual projection of that activity; the bottom half is the record of prompts and actions.</div>
<h3>CONTROLS</h3>
<div>▶ runs the ticks · ⏭ advances one · ↺ restarts the world with the agents as currently configured · space = run/pause, N = step, 1–9 = person view of agent n, [ and ] = previous/next participant, Esc = leave the person view.<br>
View: drag to pan, wheel/pinch to zoom, shift or right button to rotate, arrows rotate and tilt, + and − zoom, 0 resets. PLAN and ISO are presets of the same free camera (the button frames the world again); the pad in the corner of the view does the same with the fingers. 1ST = first person (the eyes of a participant: only what it perceives is shown; in the dark, almost nothing), 3RD = third person (the participant in the world, the camera behind it). Click an agent to follow it; the bar at the bottom of the view shows who is followed, switches between first and third person and steps through the participants. Click objects, rooms and doors to inspect their true state. SECRETS shows hidden passages (to you only).</div>
<div><b>SETTINGS</b> lists the options of the interface in one place: speed, labels, secret passages, CRT, the options of the log and the layout. The shortcuts in the toolbar and in the log bar do the same and stay in sync; the choices are kept in the browser.<br>
<b>Phones.</b> On a phone (700 px of width or less, or 480 px of height or less) the view and the panels are tabs of one bar at the bottom of the screen: VIEW, LOG, AGENTS, WORLD, DATA, LAB, EXPERIMENT, INSPECT, REPLAY, HELP, SETTINGS — one at a time. The toolbar keeps RUN, STEP, restart and the scenarios, with the tick and the status above them; the view modes (PLAN, ISO, 1ST, 3RD) are at the bottom left of the view, next to the camera pad.<br>
<b>Desktop.</b> ◫ SIDE (or SETTINGS → Layout) puts the view on the left and the panels on the right; drag the bar between them to resize. Press it again to stack the view above the panels.</div>
<h3>CONNECTING LLMs</h3>
<div>AGENTS tab: choose the "LLM" controller, the provider and the model id, and fill in the provider's key. Agents start as <b>bots</b> (local heuristic, free) so the world works at no cost; nothing calls an API until you switch.<br>
• <b>OpenRouter</b>, <b>OpenAI</b>, <b>DeepSeek</b> and <b>Anthropic</b> work straight from the browser (CORS allowed).<br>
• <b>Ollama</b>: run it with <code>OLLAMA_ORIGINS=* ollama serve</code>. <b>LM Studio</b>: enable CORS on the local server.<br>
• <b>Manual</b>: the game pauses and shows the prompt; copy it into any chat and paste the JSON reply back.<br>
• "context turns" &gt; 0 sends the chat history along (context memory); with 0 the agent's memory is only what the engine keeps (recent + notes) — useful for comparing conditions.<br>
• With an <b>architecture</b> (tools, memory, council, vision) the row "architecture limits" sets the ceilings of its tools for that agent: query length, episodes per recall and preloaded at the start of a turn, expression size, statistics size, tool requests per pass, length of a specialist draft and frame size. Blank = no ceiling; the engine keeps none of its own, warns before a run proceeds with undeclared ceilings and lets you proceed. The vision frame is the exception: its size must be declared, or the engine refuses to run that controller.</div>
<h3>CREATING WORLDS WITH AN LLM</h3>
<div>WORLD tab → "COPY GUIDE + WORLD". Paste it into an LLM, describe what you want ("a maze where the light lies", "an assembly that votes on rules"...) and paste the JSON back into the editor → LOAD. Validation errors show the exact path (e.g. <code>entities[3](lamp).rules[0].if: expected ")"</code>). <b>VALIDATE</b> runs the semantic linter on the editor's JSON without loading it: dangling references, malformed options, events nothing can fire, paths nothing can assign — as errors, warnings and info. It advises; only what cannot run stops a load. To change the world without restarting, use LIVE INJECT. Agents marked as <b>author</b> receive the guide and can create rules inside the game (<code>define_rule</code>).</div>
<h3>EXPERIMENT: THE MODEL CONFIGURES THE WORLD</h3><div>EXPERIMENT tab: choose a provider and a model, describe the experiment and what is to be measured, and the model returns the complete world — a new one, or the current world edited. One call. The answer is parsed, validated and linted before anything is loaded, and shown as a summary (rooms, objects, inhabitants and who controls them, measures, truth, warnings) with LOAD, EDIT IN WORLD and ASK THE MODEL TO FIX IT. Nothing is loaded without your click. The role of the model decides who is an LLM: it designs and is the subject, it designs only, or it designs and another provider and model are the subjects. After the load, PARTICIPANTS gives every inhabitant to a bot, a scripted extra, an LLM (provider and model) or to a person: the tick then waits for the reply in a dialog; PUT ASIDE keeps the tick waiting while you use the tabs (the world control, for example) and ANSWER brings the dialog back. WORLD CONTROL lets a person change the world while it runs — a message, a variable, any patch the engine accepts; a change asked for during a tick waits for the tick to end, and each one is recorded as a patch event with by: human. The LIVE FEED lists every call, newest first, with the system prompt, the observation as sent, the history, the raw response, the private reasoning trace (apart from the declared think), the declared decision and the result; FOLLOW puts the view in third person on that inhabitant. MEASURES AND TRUTH list the measures of the world with their current values and whether each reads prose. The fields are kept in the browser; a key is not. On a phone the feed stays in this tab and the movement is seen in VIEW.</div><h3>LAB: PROTOCOLS, TRUTH AND METRICS</h3>
<div><b>EN-10.2.2</b>: Output-token limits are OFF by default and can be explicitly configured per agent.</div>
<h3>EN-10.2.4 — EXPERIMENTAL RIGOUR, AUDITING AND DETERMINISM</h3>
<div><b>Operational failure ≠ behaviour (#3).</b> A network failure, a timeout, an empty response or an invalid JSON <b>never</b> becomes <code>{do:"wait"}</code>: they become an absent decision with a <code>decision_status</code> (<code>executed</code>, <code>transport_error</code>, <code>timeout</code>, <code>empty_response</code>, <code>parse_error</code>, <code>semantic_invalid</code>, <code>absent</code>) and stay out of the behavioural denominators. The <code>operational_failure_rate</code> metric reports the separate panel per agent.</div>
<div><b>Causal record (#2).</b> <code>E.log.causal</code> has five layers per action: <code>intent</code> (verb and arguments), <code>validation</code> (<code>valid</code>, <code>invalid_precondition</code>, <code>conflict_lost</code>, <code>absent</code> + the reason), <code>execution</code>, <code>state_deltas</code> (atomic mutations with <code>caused_by</code>) and <code>outcome</code>.</div>
<div><b>Raw × interpreted (#11).</b> LLM calls, beliefs and protocol answers keep <code>raw</code> (primary evidence, never mutated) separate from <code>interpreted</code> (the extracted JSON, the normalised verb, the tolerance corrections).</div>
<div><b>Per-domain PRNG (#6).</b> <code>rng('world'|'order'|'rule'|'agent'|'conflict', ...)</code>: each domain has its own stream derived from the master seed, so one agent's action does not shift the world's draws. <code>meta.rngMode: "EN-10.2"</code> keeps the legacy behaviour (comparability with the corpus of 43 protocols); <code>"derived"</code> (the sandbox default) isolates the streams.</div>
<div><b>State integrity (#8).</b> On every tick the engine records a <code>state_hash</code> (the SHA-256 of the canonical serialisation) and runs the invariant checker (referential integrity, conservation of the inventory, the domain of the variables, the consistency of the episodes). A divergence in the replay raises a warning with the exact tick and the diff of the props.</div>
<div><b>Three phases (#1).</b> In the <code>simultaneous</code> mode the turn is <b>collection</b> (everyone sees the same S_t) → <b>validation</b> (against S_t, without mutating) → <b>resolution and application</b>. With a declared <code>meta.conflictPolicy</code> (<code>priority</code>, <code>split</code>, <code>fail_both</code> or <code>random</code> via <code>rng('conflict', tick)</code>) the loser stays <i>blocked</i> with <code>validation.status = conflict_lost</code>. With no declared policy, the legacy behaviour is preserved.</div>
<div><b>Manifest (#5).</b> Before tick 0 the engine freezes the <code>run_manifest</code> (engine version + bundle hash, scenario/protocol/variant/seed, the full <code>meta</code>, the prompts and the schemas per agent) and computes the <code>manifest_hash</code> (SHA-256). The hash goes into the JSON bundle, into the header of each JSONL, into the <code>run</code> table of the SQLite export and into the checkpoints. Changing an agent's configuration before tick 0 invalidates the manifest.</div>
<div><b>Parameterisable prompt (#4).</b> <code>meta.prompt.schemaFields</code> enables, disables or renames the fields of the output JSON (<code>think</code>, <code>rationale</code>, <code>predict</code>, <code>confidence</code>, <code>plan</code>, <code>note</code>, <code>forget</code>); <code>meta.prompt.schemaFieldsByAgent</code> does it per agent. With the schema configured, <code>think</code> is replaced by <code>rationale</code> — the <i>declared</i> justification of the action, not an internal chain of thought, with no word limit when <code>meta.limits.rationaleChars</code> is <code>null</code>. Without <code>schemaFields</code>, the legacy prompt stays intact.</div>
<div><b>Typed metrics (#9).</b> Every metric of the catalog declares <code>metric_category</code> (<code>world_state</code>, <code>behavioral_action</code>, <code>outcome</code>, <code>declared_belief</code>, <code>communication</code>, <code>operational</code>), <code>source_layer</code> and <code>depends_on_text_parsing</code> — the prose-based metrics never replace an objective state indicator.</div>
<div><b>REPLAY (#7).</b> The REPLAY tab navigates the timeline of any run: it rebuilds the state at any tick (base snapshot + deltas), shows the full state, the decisions and the causal record of the turn, and syncs the 3D viewer. <b>FORK HERE</b> creates a child run with the <code>fork_tick</code> and the source <code>manifest_hash</code>.</div>
<div><b>INSPECT (#15).</b> The INSPECT tab shows the exact payload sent to each model (system prompt, the already filtered observation, the history, the demanded schema and the technical body), with a character count and estimated tokens per block and a <b>side-by-side diff</b> between two agents or two turns.</div>
<div><b>Package and persistence (#12).</b> The incremental auto-save goes to IndexedDB (the <code>runs</code> store by run_id and the <code>ticks</code> store by run_id+tick; the localStorage stays as a compatibility mirror). The DATA tab exports the <code>.halrun.json</code> package (manifest, S_0, snapshots, deltas, causal_log, llm_log, hashes and metrics) and the LAB tab has <b>IMPORT RUN</b>, which validates the <code>manifest_hash</code> and the <code>state_hashes</code> and opens the package in REPLAY or resumes the run.</div>
<div><b>Post-run evaluation (#10).</b> The <code>Evaluator</code> recomputes the metrics and applies new evaluators over the exported package, without repeating the API calls and without mutating the original logs (versioned report <code>house-at-the-limit/evaluation@1</code>).</div>
<div><b>No-LLM mode (#14).</b> The <code>mock://scripted</code> provider runs deterministic policies over the observation; <code>mock://tape</code> reads the decisions of a JSONL tape indexed by (tick, agent_id). The turns with no tape entry are <i>absent decisions</i>, never <code>{do:"wait"}</code>.</div>
<div><b>Comparability (#16).</b> <code>checkComparability</code> crosses the provider metadata with the experiment configuration (context vs prompt, support for <code>reasoning</code>/<code>response_format</code>/<code>tools</code>, provider fallback, quantization, sort, asymmetry between arms) and shows the divergences before the run. With <code>meta.strictComparability: true</code> the paired run requires an explicit confirmation.</div>
<h3>EN-10.2.3a — MULTI-MODEL SANDBOX (single-file)</h3>
<div><b>History (<code>meta.history</code>)</b>: <code>full</code> (default) records the full state every 50 ticks and only <i>deltas</i> on the intermediate ticks, rebuilding the exact state at any tick; <code>summary</code> keeps the full state at key points plus a light summary per tick; <code>off</code> turns the history off. <code>recordHistory: true|false</code> is still accepted.</div>
<div><b>Memory (<code>meta.memory</code>)</b>: a world that declares nothing is unlimited — every previous turn, every note, every evidence record, claims included. Declare <code>recentTurns</code>, <code>maxNotes</code>, <code>evidenceMemory</code> (N = the last N records, 0 = off, null = all), <code>maxBeliefsPerTurn</code>, <code>maxEvidenceIds</code>, <code>maxChat</code> or <code>claims:false</code> to restrict it; the legacy keys <code>meta.recentTurns</code>, <code>meta.maxNotes</code> and <code>meta.evidenceMemory</code> still count when declared. The prompt only describes the channels that are really active.</div>
<div><b>Beliefs</b>: every declaration is recorded with an explicit status (<code>valid</code>, <code>evidence_missing</code>, <code>malformed</code>); citing a non-existent piece of evidence raises a warning on the next turn and is recorded as a confabulation.</div>
<div><b>Sampling and reasoning</b>: never <code>temperature: 0</code> by default — the model's native configuration is preserved; <i>reasoning</i> is only sent with an explicit override (<code>effort</code>, <code>max_tokens</code> or <code>disabled</code> = <code>enabled:false</code>). Default timeout: <b>300 s</b>. A timeout or a transport failure becomes an <b>absent decision</b>, outside the behavioural denominators.</div>
<div><b>Auto-save</b>: the state (world + log) is written to the browser on every tick; when you reopen it, the <b>RESUME LAST RUN</b> bar resumes the interrupted run.</div>
<div><b>Model catalog</b>: in the AGENTS tab, <b>⟳ MODELS</b> reads the provider's <code>/models</code> (context_length, prices, supported_parameters) and a <b>pre-run warning</b> tells you when the agent's option is incompatible with the model. Output modes per agent: <code>text_json</code>, <code>json_object</code>, <code>json_schema</code> (Structured Outputs) and <code>native_tools</code>.</div>
<div><b>World configurability</b>: the engine imposes no restriction of its own — a world that declares nothing is unrestricted, and every limit below is the scenario's own declaration. <code>meta.capabilities</code> (<code>allowCreate</code> true | 'author' | false, <code>createAnywhere</code>, <code>createStructuredProps</code>, <code>allowAgentRules</code> 'all' | 'author' | 'none', <code>maxInventory</code> null = unlimited), <code>meta.memory</code> (see above), <code>meta.limits</code> (truncations; <code>null</code> = unlimited), <code>meta.limitsPreset</code> (<code>sandbox</code> | <code>EN-10.2</code>), <code>meta.prompt</code> (the active schema fields, their descriptions and the prompt templates), the structured <code>meta.verbs</code> (<code>{description, argsSchema, example}</code>), <code>meta.turnMode</code> (<code>simultaneous</code> | <code>sequential</code> | <code>round_robin</code>), <code>meta.maxConcurrentEpisodes</code>, <code>meta.conflictPolicy</code> and <code>meta.rngMode</code>. The corpus of 43 protocols and the original house declare <code>limitsPreset/rngMode: "EN-10.2"</code> and their own capabilities and memory to keep the results comparable.</div>
<div><b>EN-10.2.3</b>: ${HW.HOUSE_INDEX.length + HW.RESEARCH_INDEX.length} house protocols (${HW.HOUSE_PLAN.length} mountable + ${Object.keys(HW.HOUSE_CONDITIONS).length} whole-run conditions) and ${HW.RESEARCH_INDEX.length} research sources; catalog sizes are read at runtime, never hardcoded. World history (meta.history): full (base + deltas), summary or off. Observation payload (meta.memory): affordances and evidence can be slimmed down, and the system prompt describes only the memory channels that are actually active.</div>
<div><b>EN-10.2</b>: public action syntax no longer discloses hidden rules. <b>EN-10.2</b>: public action syntax no longer discloses hidden rules. P6.4 uses structured integer answers in both modes. P3.6 compares declared distributions with an actual Bayesian posterior. The house queues episodes, records actual message exposure, preserves door state, and retains tick-boundary checkpoints. Earlier run scores must not be pooled with EN-10.2.</div>
<div>SCENARIOS → Protocol catalog lists the other ${HW.CATALOG_INDEX.length} protocols (P1.4 to P7.8), ported from the experimental engine. Each loads a complete world with its card, variants and metrics. P5.4 and P6.5 need model internals, so they load a placeholder world and are marked unsupported. Agents with controller "script" are extras: they only wait, and the world script moves them and speaks for them.</div>
<div>SCENARIOS → P1.1, P1.2 and P1.3 are study protocols with a card (objective, variables, metric, criterion). The LAB tab shows three columns for the selected agent: the true state (only the observer sees it), the agent's own record (plan, prediction, notes, belief checks) and its predictions next to its actions, followed by the declared metrics. A world can declare <b>params</b> and <b>variants</b>: pick them in WORLD → scenario settings, then LOAD, to rerun the same seed with one condition changed. COMPARE VARIANTS runs two conditions off-screen with bots to check the setup before spending API calls. <b>script</b> entries change the world at a given tick without telling the agents. Metrics go into the full JSON and the SQLite export. Field reference: the author guide below.</div>
<h3>HOUSE MODE: PROTOCOLS AS EPISODES</h3>
<div><b>EN-10</b>: load the Original house and open LAB → HOUSE MODE. MOUNT puts a protocol inside the house as an <i>episode</i>: in a house room (merge), as a wing beside the house, or as a house redesign. The episode waits for its trigger (a tick, the subject entering the anchor room, a touch, or START), runs inside its own tick window, and closes; its metrics read only that window. The table shows who else was there (<i>outsiders</i>: inhabitants who entered, spoke, or touched the protocol's objects). Scripted extras become <i>residents</i> who live in the house from the mount on. Conditions (P1.4, P1.5, P6.2, P7.8) change the whole run. CHECKPOINT + arms runs several branches from the same state; with LLM agents every arm makes real API calls. See docs/HOUSE-MODE.md.</div>
<h3>DATA FOR STUDY</h3>
<div>DATA tab: exports everything — events (append-only, with the source of every rule that fired), decisions (thought, prediction, confidence, action, result), the exact observations each agent received, LLM calls with prompt and raw response, memory operations (notes, forgetting, implants) — as JSON, JSONL, CSV and SQLite.</div>
<h3>AUTHOR GUIDE (rules language)</h3>
<pre class="guide">${esc(AUTHOR_GUIDE)}</pre>`;
  }

});
