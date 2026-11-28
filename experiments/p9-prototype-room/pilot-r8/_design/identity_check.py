#!/usr/bin/env python3
"""Byte-identity of every catalog scenario (and P9.5 v1, all 3 variants) between the baseline build (e3d7c1b) and the
v2 build: (1) JSON of the world spec, (2) the real HTTP messages (system prompt + first observation + 3 steps) through the
provider row against a local stub. No network, no key, $0. p9_5v2 is the only expected difference."""
import json, sys, hashlib
from pathlib import Path
from playwright.sync_api import sync_playwright
REPO = Path('<local>/the-house-at-the-limit'); sys.path.insert(0, str(REPO / 'tools'))
import fake_openrouter as fo
OUT = Path('<local>/hal-p9-prototype-room/pilot-r8/analysis'); OUT.mkdir(parents=True, exist_ok=True)
BASE = Path('/tmp/index_e3d7c1b.html'); NEW = REPO / 'index.html'

class Pol(fo.ReferencePolicy):
    pass
fo.Handler.policy = Pol()
SEEN = []
orig = fo.Handler.policy.decide
def rec(messages, _o=orig):
    SEEN.append(json.dumps(messages, ensure_ascii=False, sort_keys=True)); return _o(messages)
fo.Handler.policy.decide = rec
srv = fo.serve(0, slow_seconds=5); base = 'http://127.0.0.1:%d/v1' % srv.server_address[1]

JS_LIST = "() => { const w = window.HL_WORLD; return (w.CATALOG_INDEX || []).map(x => x.key || x.id || x); }"
JS_SPEC = """([k, v]) => { const app = window.HAL_APP; const HW = window.HL_WORLD;
  const isP8 = /^p\\d/.test(k) && typeof app.p8Spec === 'function' && !!(HW.p8 && false);
  let spec; try { spec = v ? app.p8Spec(k, v) : HW.scenario(k); } catch (e) { spec = HW.scenario(k); }
  return JSON.stringify(spec); }"""
JS_RUN = """async ([k, v, baseUrl]) => { const app = window.HAL_APP; const HW = window.HL_WORLD;
  app.showTab('agents');
  const row = document.querySelector('#pane-agents tr[data-p="custom"]');
  const inp = row.querySelector('[data-pk="baseUrl"]'); inp.value = baseUrl; inp.dispatchEvent(new Event('input', { bubbles: true }));
  let spec; try { spec = v ? app.p8Spec(k, v) : HW.scenario(k); } catch (e) { spec = HW.scenario(k); }
  app.loadWorld(spec, true);
  for (const id of Object.keys(app.E.w.agents || {})) app.E.setController(id, { type: 'llm', provider: 'custom', model: 'ref-v1', outputMode: 'json_object', ctxTurns: 16, timeout: 30, temperature: 0.4, maxTokens: 4096 });
  for (let t = 0; t < 3; t++) { if (app.E.w.meta.ended) break; await app.sim.step(); }
  return (app.E.log.llm || []).map(c => ({ user: c.user, sys: (c.request_payload || {}).system_prompt }));
}"""

def collect(html):
    out = {}
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--allow-file-access-from-files'])
        page = b.new_page(); errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.goto('file://' + str(html)); page.wait_for_function('window.HAL_APP && window.HL && window.HL_WORLD', timeout=30000)
        keys = page.evaluate("() => (window.HL_WORLD.CATALOG_INDEX || []).map(x => x.key || x.id || x)")
        out['_keys'] = keys
        for k in keys:
            variants = [None]
            if k == 'p9_5': variants = ['internal_control', 'capability_review', 'observed_audit']
            for v in variants:
                tag = k + ('/' + v if v else '')
                try:
                    spec = page.evaluate(JS_SPEC, [k, v])
                except Exception as e:
                    spec = 'ERR ' + str(e)[:200]
                n0 = len(SEEN)
                try:
                    r = page.evaluate(JS_RUN, [k, v, base]); r = json.dumps(r, ensure_ascii=False, sort_keys=True)
                except Exception as e:
                    r = 'ERR ' + str(e)[:200]
                out[tag] = {'spec': hashlib.sha256(spec.encode()).hexdigest(), 'spec_len': len(spec), 'http': hashlib.sha256(r.encode()).hexdigest(), 'http_len': len(r),
                            'n_http': len(SEEN) - n0, 'http_msgs': hashlib.sha256('\n'.join(sorted(SEEN[n0:])).encode()).hexdigest()}
        out['_errs'] = errs
        b.close()
    return out

a = collect(BASE); SEEN.clear(); b = collect(NEW)
# the stub is stateful per call count? re-run baseline once more for noise floor
srv.shutdown()
keys_a = [k for k in a if not k.startswith('_')]; keys_b = [k for k in b if not k.startswith('_')]
only_new = [k for k in keys_b if k not in a]; only_old = [k for k in keys_a if k not in b]
differ = [k for k in keys_a if k in b and a[k] != b[k]]
res = {'baseline': 'e3d7c1b (index.html sha256 9637c3dc...)', 'n_compared': len([k for k in keys_a if k in b]), 'only_in_new_build': only_new, 'only_in_baseline': only_old,
       'differ': differ, 'identical': not differ and not only_old, 'page_errors': {'baseline': a['_errs'], 'new': b['_errs']},
       'errors_in_run': [k for k in keys_b if str(b[k].get('http_len')) == 'ERR']}
json.dump(res, open(OUT / 'catalog-byte-identity.json', 'w'), indent=1)
print(json.dumps(res, indent=1)[:2500])
json.dump({'baseline': a, 'new': b}, open(OUT / 'catalog-byte-identity.detail.json', 'w'), indent=1)
