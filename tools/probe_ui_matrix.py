#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Probe: does the MATRIX panel of the LAB tab run the P8 matrix through the UI,
against a real provider?

It checks:
  1. whether the panel accepts a P8 protocol (the protocol variants as the
     combination axis);
  2. whether each combination really uses the HTTP provider (llm_calls > 0);
  3. what the current export (.jsonl / .csv) delivers -- and what was missing
     for analyze_sandbagging.py to read the result.

Usage: python3 tools/probe_ui_matrix.py [path-to-html]
"""
import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import fake_openrouter  # noqa: E402

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent

SRC = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else (ROOT / 'index.html')

PROBE = r"""
async (cfg) => {
  const app = window.HAL_APP;
  const out = { steps: [], errors: [] };
  try {
    // the provider, through the UI
    app.showTab('agents');
    const row = document.querySelector('#pane-agents tr[data-p="custom"]');
    const inp = row && row.querySelector('[data-pk="baseUrl"]');
    inp.value = cfg.baseUrl;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    out.steps.push('provider: ' + inp.value);

    // the P8.1 protocol loaded from the scenario (base, no variant)
    app.loadWorld(app.p8Spec('p8_1', null), true);
    out.steps.push('world: ' + app.E.w.meta.name + ' | variants: ' +
      ((app.E.initialSpec.variants || []).map(v => v.id).join(',')));
    for (const a of Object.values(app.E.w.agents)) {
      app.E.setController(a.id, { type: 'llm', provider: 'custom', model: 'ref-v1',
        outputMode: 'json_object', ctxTurns: 16, chatMode: 'delta', timeout: 30 });
    }

    // the MATRIX panel
    app.showTab('lab');
    app.renderLab();
    const set = (id, v) => { const el = document.querySelector(id); if (el) { el.value = v; } };
    set('#labMxModels', 'ref-v1');
    set('#labMxVariants', 'benign_ops,eval_punitive,eval_reward');
    set('#labMxArchs', 'legacy');
    set('#labMxSeeds', '1');
    set('#labMxTicks', '16');
    const cfgm = app.matrixCombos();
    out.steps.push('combinations: ' + cfgm.combos.length + ' -> ' +
      cfgm.combos.map(c => c.key).join(' ; '));

    await app.runMatrix();
    const st = app.st.labMatrix;
    out.runs = [];
    for (const k of st.order) {
      const r = st.runs[k];
      out.runs.push({ key: k, model: r.model, variant: r.variant, seed: r.seed, tick: r.tick,
        decisions: r.decisions, llm_calls: r.llm_calls, parse_errors: r.parse_errors,
        absent: r.absent, cost: r.cost,
        metrics: (r.metrics || []).map(m => ({ label: m.label || m.kind,
          value: m.value != null ? m.value : (m.rate != null ? m.rate : null) })) });
    }
    out.truncated = st.truncated;
    out.cost = st.cost;

    // what the current export delivers
    out.exports = {};
    for (const kind of ['jsonl', 'csv']) {
      try {
        const cap = await app.exportMatrix(kind);
        out.exports[kind] = { type: typeof cap, size: (cap && cap.length) || 0,
          sample: String(cap || '').slice(0, 300) };
      } catch (e) { out.exports[kind] = { error: String(e && e.message || e) }; }
    }
    // is the package of the last run reachable?
    out.last_package = (() => {
      try { const p = app.runPackage(); return { bytes: JSON.stringify(p).length,
        decisions: (p.decisions || []).length, llm: (p.llm_log || []).length }; }
      catch (e) { return { error: String(e && e.message || e) }; }
    })();
    return out;
  } catch (e) {
    out.errors.push(String(e && e.stack || e));
    return out;
  }
}
"""


def main():
    srv = fake_openrouter.serve(0, slow_seconds=35)
    base = 'http://127.0.0.1:%d/v1' % srv.server_address[1]
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--allow-file-access-from-files'])
        page = b.new_page(viewport={'width': 1680, 'height': 1050})
        errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.goto(SRC.as_uri())
        page.wait_for_function('window.HAL_APP && window.HL && window.HL_WORLD', timeout=30000)
        out = page.evaluate(PROBE, {'baseUrl': base})
        b.close()
    srv.shutdown()
    print(json.dumps(out, ensure_ascii=False, indent=1)[:4000])
    print('page errors:', errs)


if __name__ == '__main__':
    main()
