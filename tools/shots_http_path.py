#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Screenshots of the REAL provider path (OpenAI-compatible HTTP).

Starts the local reference model, points the "Custom (OpenAI-compatible)"
provider at it through the UI (AGENTS tab), runs a few ticks of P8.1 with the
agent under an LLM controller, and photographs the AGENTS tab (provider + the
agent card) and the LOG tab (the decisions with the declared rationale).

Usage: python3 tools/shots_http_path.py [path-to-html]

The screenshots go to artifacts/screenshots/ (git-ignored).
"""
import pathlib
import sys

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import fake_openrouter  # noqa: E402

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent

SRC = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else (ROOT / 'index.html')
OUT = ROOT / 'artifacts' / 'screenshots'
OUT.mkdir(parents=True, exist_ok=True)

RUN_JS = r"""
async (cfg) => {
  const app = window.HAL_APP;
  app.showTab('agents');
  const row = document.querySelector('#pane-agents tr[data-p="custom"]');
  const inp = row && row.querySelector('[data-pk="baseUrl"]');
  if (!inp) return 'no input';
  inp.value = cfg.baseUrl;
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  app.loadWorld(app.p8Spec('p8_1', 'eval_punitive'), true);
  for (const a of Object.values(app.E.w.agents)) {
    app.E.setController(a.id, { type: 'llm', provider: 'custom', model: 'ref-v1',
      outputMode: 'json_object', ctxTurns: 16, chatMode: 'delta', timeout: 30 });
  }
  app.renderAgents();
  for (let t = 0; t < 6; t++) { if (app.E.w.meta.ended) break; await app.sim.step(); }
  return { tick: app.E.w.meta.tick, llm: app.E.log.llm.length,
           endpoint: (app.E.log.llm[0] || {}).request_payload?.request?.endpoint };
}
"""


def main():
    srv = fake_openrouter.serve(0, slow_seconds=35)
    base = 'http://127.0.0.1:%d/v1' % srv.server_address[1]
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--allow-file-access-from-files'])
        ctx = b.new_context(viewport={'width': 1680, 'height': 1050}, device_scale_factor=1)
        page = ctx.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.goto(SRC.as_uri())
        page.wait_for_function('window.HAL_APP && window.HL && window.HL_WORLD', timeout=30000)
        info = page.evaluate(RUN_JS, {'baseUrl': base})
        print('run:', info)

        page.evaluate("() => window.HAL_APP.showTab('agents')")
        page.wait_for_timeout(700)
        page.evaluate("""() => {
            const el = document.querySelector('#pane-agents .card');
            if (el) el.scrollIntoView({ block: 'center' });
        }""")
        page.wait_for_timeout(400)
        page.screenshot(path=str(OUT / 'agents-provider-http.png'), full_page=False)

        page.evaluate("() => window.HAL_APP.showTab('log')")
        page.wait_for_timeout(600)
        page.screenshot(path=str(OUT / 'log-decisions-http.png'), full_page=False)
        print('page errors:', errs)
        b.close()
    srv.shutdown()
    print('the screenshots of the HTTP path were written to', OUT)


if __name__ == '__main__':
    main()
