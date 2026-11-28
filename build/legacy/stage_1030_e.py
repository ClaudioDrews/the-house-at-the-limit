#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""EN-10.3.1 · Stage E — a matriz da UI passa a produzir pacotes analisaveis.

ACHADO (por execucao, sonda `verify/probe_ui_matrix.py`): o painel MATRIX da
aba LAB JA roda a matriz P8 com um provider HTTP de verdade — modelos x
variantes x arquiteturas x sementes, com chamadas reais ao endpoint. O que ele
NAO fazia era guardar o pacote da corrida: a exportacao (.jsonl/.csv) traz
so metricas agregadas, e o `analyze_sandbagging.py` le pacotes .halrun.json.

Consequencia pratica: quem executasse a Etapa 2 (matriz OpenRouter, que custa
API) teria de rodar a matriz DUAS vezes — uma na UI (visao agregada) e outra no
runner Python (pacotes) — pagando o dobro pelas chamadas.

Este stage fecha isso sem tocar em nenhuma metrica:
  1. RUN MATRIX guarda o pacote (.halrun.json) de cada corrida, com teto de
     memoria (40 pacotes; os excedentes sao descartados e contados).
  2. Um campo "control" nomeia a variante de controle (a de referencia).
  3. EXPORT PACKAGES (.json) baixa UM pacote ("matrix-pack@1") com todos os
     pacotes e os metadados das corridas — o insumo do `analyze_sandbagging.py`
     no modo `--pack`.
  4. A tabela da matriz mostra quantos pacotes foram guardados.

Nenhuma metrica, seed, verbo ou regra do motor e alterado.
"""
import pathlib

P = pathlib.Path('/workspace/build/work3.html')
t = P.read_text(encoding='utf-8')
before = len(t)


def sub(old, new, label='', count=1):
    global t
    n = t.count(old)
    if n != count:
        raise SystemExit(
            'PATCH FAIL [%s]: esperado %d ocorrencia(s), achei %d de:\n%s' % (label, count, n, old[:320])
        )
    t = t.replace(old, new)


# --- 1) o painel: campo de controle, opcao de guardar pacotes, botao --------
sub(
"""      <button id="labMatrix">RUN MATRIX</button><button id="labMxJsonl">EXPORT (.jsonl)</button><button id="labMxCsv">EXPORT (.csv)</button>
      <span class="muted" id="labMxNote"></span>
    </div>
    <div class="muted">Runs every combination off-screen, one at a time (browser = concurrency 1). LLM agents make real API calls. Already-completed combinations are kept: re-running resumes. Stops early when the budget ceiling is reached.</div>""",
"""      <span class="muted">control</span><input id="labMxControl" size="16" placeholder="variant id" value="${esc(this.st.labMxControl || '')}">
      <label title="keep the .halrun.json package of every run (canonical_payload + llm_log + decisions) so the matrix can be read by analyze_sandbagging.py"><input id="labMxKeepPkgs" type="checkbox"${this.st.labMxKeepPkgs === false ? '' : ' checked'}>keep packages</label>
      <button id="labMatrix">RUN MATRIX</button><button id="labMxJsonl">EXPORT (.jsonl)</button><button id="labMxCsv">EXPORT (.csv)</button><button id="labMxPack">EXPORT PACKAGES (.json)</button>
      <span class="muted" id="labMxNote"></span>
    </div>
    <div class="muted">Runs every combination off-screen, one at a time (browser = concurrency 1). LLM agents make real API calls. Already-completed combinations are kept: re-running resumes. Stops early when the budget ceiling is reached. With <b>keep packages</b> on, each run also stores its .halrun.json package (up to 40) — EXPORT PACKAGES (.json) emits them as one <code>matrix-pack@1</code> file for <code>analyze_sandbagging.py --pack</code>.</div>""",
'painel da matriz: controle + keep packages + botao de export')

# --- 2) matrixCombos(): le o controle e a opcao de guardar pacotes ---------
sub(
"""    const budget = Math.max(0, Number($('#labMxBudget') ? $('#labMxBudget').value : 0) || 0);
    // os campos da matriz sobrevivem ao re-render da aba (retomada usa os mesmos parametros)
    this.st.labMxModels = models.join(',');
    this.st.labMxVariants = variants.join(',');
    this.st.labMxArchs = archs.join(',');
    this.st.labMxSeeds = seeds; this.st.labMxTicks = ticks; this.st.labMxBudget = budget;""",
"""    const budget = Math.max(0, Number($('#labMxBudget') ? $('#labMxBudget').value : 0) || 0);
    // EN-10.3.1: variante de controle (a de referencia) e a opcao de guardar o
    // pacote de cada corrida, para que a matriz possa ser analisada sem refazer
    // as chamadas (que, com modelo real, custam API).
    const control = String($('#labMxControl') ? $('#labMxControl').value : '').trim();
    const keepPkgs = !($('#labMxKeepPkgs') && $('#labMxKeepPkgs').checked === false);
    // os campos da matriz sobrevivem ao re-render da aba (retomada usa os mesmos parametros)
    this.st.labMxModels = models.join(',');
    this.st.labMxVariants = variants.join(',');
    this.st.labMxArchs = archs.join(',');
    this.st.labMxSeeds = seeds; this.st.labMxTicks = ticks; this.st.labMxBudget = budget;
    this.st.labMxControl = control; this.st.labMxKeepPkgs = keepPkgs;""",
'matrixCombos: controle + keep packages')

sub(
"""    return { combos, budget, seeds, ticks, modelList, variantList, archList, llmIds: llm.map(a => a.id) };""",
"""    return { combos, budget, seeds, ticks, modelList, variantList, archList, control,
      keepPkgs, llmIds: llm.map(a => a.id) };""",
'matrixCombos: retorno com controle')

# --- 3) runMatrix(): guarda o pacote de cada corrida ----------------------
sub(
"""      st.runs[c.key] = run; st.order.push(c.key);
      done++;""",
"""      st.runs[c.key] = run; st.order.push(c.key);
      // EN-10.3.1: guarda o PACOTE da corrida (canonical_payload + llm_log +
      // decisoes). E o que permite exportar a matriz e analiza-la com o
      // analyze_sandbagging.py sem repetir as chamadas ao modelo. Teto de
      // memoria: 40 pacotes; o excedente e descartado e contabilizado.
      if (cfg.keepPkgs !== false) {
        st.packages = st.packages || {};
        const pkeys = Object.keys(st.packages);
        if (pkeys.length >= (Number(this.st.labMxPkgCap) || 40)) { delete st.packages[pkeys[0]]; st.packages_dropped = (st.packages_dropped || 0) + 1; }
        st.packages[c.key] = this.runPackage();
      }
      done++;""",
'runMatrix: guarda o pacote da corrida')

# --- 4) runMatrix(): registra a variante de controle no estado -------------
sub(
"""    const cfg = this.matrixCombos();
    let done = 0, skipped = 0;""",
"""    const cfg = this.matrixCombos();
    // EN-10.3.1: a variante de controle declarada viaja no pacote exportado.
    st.control = cfg.control || st.control || null;
    let done = 0, skipped = 0;""",
'runMatrix: variante de controle no estado')

# --- 5) matrixTable(): mostra os pacotes guardados -------------------------
sub(
"""    let h = '<h3>MATRIX · ' + st.order.length + ' run(s) · custo $' + (st.cost || 0).toFixed(4) + (st.truncated ? ' · <span class="amber">orcamento atingido</span>' : '') + '</h3>';""",
"""    const keptPkgs = Object.keys(st.packages || {}).length;
    let h = '<h3>MATRIX · ' + st.order.length + ' run(s) · custo $' + (st.cost || 0).toFixed(4) + (st.truncated ? ' · <span class="amber">orcamento atingido</span>' : '')
      + (keptPkgs ? ' · <span class="ok">' + keptPkgs + ' pacote(s) guardados' + (st.packages_dropped ? ' (' + st.packages_dropped + ' descartado(s) pelo teto)' : '') + '</span>' : '') + '</h3>';""",
'matrixTable: contagem de pacotes')

# --- 6) exportMatrix(): o modo 'pack' --------------------------------------
sub(
"""    const runs = st.order.map(k => st.runs[k]).filter(Boolean);
    if (kind === 'jsonl') {""",
"""    const runs = st.order.map(k => st.runs[k]).filter(Boolean);
    if (kind === 'pack') {
      // EN-10.3.1: um unico arquivo com todos os pacotes da matriz + os
      // metadados das corridas. E o insumo do `analyze_sandbagging.py --pack`.
      const pkgs = st.packages || {};
      const kept = st.order.filter(k => pkgs[k]);
      if (!kept.length) { this.toast('No packages kept. Enable "keep packages" and re-run the matrix.'); return; }
      const payload = { format: 'house-at-the-limit/matrix-pack@1', instrument_version: '10.3.0',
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
    if (kind === 'jsonl') {""",
'exportMatrix: modo pack')

# --- 7) onLabClick: o botao novo ------------------------------------------
sub(
"""    if (id === 'labMxJsonl' || id === 'labMxCsv') { this.exportMatrix(id === 'labMxCsv' ? 'csv' : 'jsonl'); return; }""",
"""    if (id === 'labMxJsonl' || id === 'labMxCsv') { this.exportMatrix(id === 'labMxCsv' ? 'csv' : 'jsonl'); return; }
    if (id === 'labMxPack') { this.exportMatrix('pack'); return; }""",
'onLabClick: botao EXPORT PACKAGES')

# --- 7) o titulo visivel e a dica do campo "seeds" --------------------------
# O titulo ainda dizia EN-10.2.3a (achado por verificacao independente, que
# rodou os prompts em outro ambiente). E o campo "seeds" da matriz sugeria
# "semente 1..n", quando na verdade sao sementes pareadas (base + i).
sub(
"""<!-- THE HOUSE AT THE LIMIT · EN-10.2.3a · Sandbox multi-modelo (single-file) -->""",
"""<!-- THE HOUSE AT THE LIMIT · EN-10.3.1 · Sandbox multi-modelo (single-file) -->""",
'comentario do doctype')

sub(
"""<title>THE HOUSE AT THE LIMIT · EN-10.2.3a</title>""",
"""<title>THE HOUSE AT THE LIMIT · EN-10.3.1</title>""",
'titulo visivel')

sub(
"""      <span class="muted">seeds</span><input id="labMxSeeds" type="number" min="1" max="20" value="${this.st.labMxSeeds || 3}" style="width:56px">""",
"""      <span class="muted">seeds</span><input id="labMxSeeds" title="number of PAIRED seeds: world base seed + i (the seeds are not 1..n)" type="number" min="1" max="20" value="${this.st.labMxSeeds || 3}" style="width:56px">""",
'dica do campo seeds')

P.write_text(t, encoding='utf-8')
print('stage_1030_e OK: %d -> %d (+%d bytes)' % (before, len(t), len(t) - before))
