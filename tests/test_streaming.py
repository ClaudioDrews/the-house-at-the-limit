#!/usr/bin/env python3
"""Streaming of model calls (server-sent events), against tests/sse_server.py.

While a call streams, the page shows the reasoning and the answer so far (status bar, STREAMING NOW
in the EXPERIMENT tab, sim.pending); a finished stream records the full trace, usage, cost, provider
and stream telemetry; a stream that goes silent is cut by streamIdleTimeout as stalled, and keepalive
comments do not count as data; a total timeout or an error inside the stream keeps the partial trace;
a server that answers plain JSON still works; stream: false sends no stream flag.
"""
import json, pathlib, socket, subprocess, sys, time
from playwright.sync_api import sync_playwright

from browser import launch  # noqa: E402  (HOUSE_HEADED=1 shows the window)

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
SRC = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else (ROOT / 'index.html')
with socket.socket() as _s:
    _s.bind(('127.0.0.1', 0)); PORT = _s.getsockname()[1]
srv = subprocess.Popen([sys.executable, str(HERE / 'sse_server.py'), str(PORT)])
time.sleep(0.8)
OK = []

def check(name, cond, detail):
    OK.append(bool(cond))
    print(('PASS ' if cond else 'FAIL ') + name + ' :: ' + json.dumps(detail, ensure_ascii=False, default=str)[:600])

try:
    with sync_playwright() as p:
        b = launch(p)
        pg = b.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(SRC.as_uri())
        pg.wait_for_function('window.HAL_APP && window.HL && window.HL_WORLD', timeout=30000)
        pg.evaluate("""(base) => { const app = window.HAL_APP; app.showTab('agents');
            const row = document.querySelector('#pane-agents tr[data-p="custom"]'); const inp = row.querySelector('[data-pk="baseUrl"]');
            inp.value = base; inp.dispatchEvent(new Event('input', { bubbles: true })); }""", 'http://127.0.0.1:%d' % PORT)

        def run(model, extra=None, watch=0.0):
            pg.evaluate("""([model, extra]) => { const spec = window.HL_WORLD.scenario('p2_1');
                const a = spec.agents.find(x => (x.controller||{}).type !== 'script');
                spec.agents.forEach(x => { if (x !== a && (x.controller||{}).type === 'llm') x.controller = {type:'bot'}; });
                a.controller = Object.assign({type:'llm', provider:'custom', model, timeout: 30}, extra || {});
                window.HAL_APP.loadWorld(spec, true); window.__aid = a.id; window.HAL_APP.showTab('experiment'); }""", [model, extra or {}])
            pg.evaluate("() => { window.__step = window.HAL_APP.sim.step(); }")
            live = None
            if watch:
                time.sleep(watch)
                live = pg.evaluate("""() => ({ status: document.getElementById('status').textContent,
                    box: (document.getElementById('expStream') || {}).textContent || null,
                    live: window.HAL_HARNESS ? null : null,
                    pending: Object.entries(window.HAL_APP.sim.pending).map(([k, v]) => ({ k, chunks: v.stream && v.stream.chunks, r: v.stream && v.stream.reasoning, c: v.stream && v.stream.content })) })""")
            pg.wait_for_function('() => !window.HAL_APP.sim.busy', timeout=60000)
            call = pg.evaluate("""() => { const E = window.HAL_APP.E; const c = E.log.llm[E.log.llm.length - 1];
                return { status: c.decision_status || 'executed', error: c.error, parse_ok: c.parse_ok, response: c.response, finish: c.finish_reason,
                  tin: c.tokens_in, tout: c.tokens_out, rtok: c.reasoning_tokens ?? null, cost: c.cost, provider: c.effective_provider,
                  reasoning: c.reasoning_trace && c.reasoning_trace.reasoning, stream: c.stream || null, partial: c.partial_content || null,
                  req_stream: c.request_payload && c.request_payload.request && c.request_payload.request.stream, latency: c.latency_ms }; }""")
            return live, call

        live, c = run('s-ok', watch=0.9)
        check('mid-stream: the pending call shows the reasoning so far', live and live['pending'] and live['pending'][0]['r'] and 'I look at the room' in live['pending'][0]['r'], live)
        check('mid-stream: the status bar shows reasoning chars and time since data', live and 'reasoning' in live['status'] and 'since data' in live['status'], live and live['status'])
        check('mid-stream: STREAMING NOW box shows the reasoning tail', live and live['box'] and 'I look at the room' in live['box'], live and live['box'])
        check('s-ok: decision executed, full reasoning, usage, cost, provider, stream telemetry',
              c['status'] == 'executed' and c['parse_ok'] and c['reasoning'] == 'I look at the room. Nobody moved. I will wait.'
              and c['finish'] == 'stop' and c['tin'] == 11 and c['tout'] == 30 and c['rtok'] == 12 and c['cost'] == 0.00002
              and c['provider'] == 'SSE-Test' and c['req_stream'] is True and c['stream'] and c['stream']['chunks'] >= 6, c)

        live, c = run('s-stall', {'streamIdleTimeout': 3}, watch=1.5)
        check('s-stall mid-stream: partial reasoning visible before the cut', live and live['pending'] and 'Beatriz looked' in (live['pending'][0]['r'] or ''), live)
        check('s-stall: cut as stalled after 3 s without data (timeout status), keepalives do not count as data, partial reasoning kept',
              c['status'] == 'timeout' and 'stalled' in (c['error'] or '') and 'Beatriz looked at the kitchen' in (c['reasoning'] or '')
              and c['stream'] and c['stream']['keepalives'] >= 3 and c['latency'] < 10000, c)

        live, c = run('s-stall', {'timeout': 3})
        check('s-stall without idle timeout: the total timeout cuts it, error stays "timeout", partial reasoning kept',
              c['status'] == 'timeout' and c['error'] == 'timeout' and 'Beatriz looked' in (c['reasoning'] or ''), c)

        live, c = run('s-error')
        check('s-error: an error inside the stream is a transport error with its message, partial reasoning kept',
              c['status'] == 'transport_error' and 'Provider disconnected' in (c['error'] or '') and (c['reasoning'] or '').startswith('Starting'), c)

        live, c = run('s-json')
        check('s-json: a server that answers plain JSON to a stream request still works', c['status'] == 'executed' and c['parse_ok'] and c['req_stream'] is True, c)

        live, c = run('s-ok', {'stream': False})
        check('stream: false sends no stream flag and reads plain JSON', c['status'] == 'executed' and c['req_stream'] is False and c['stream'] is None, c)

        check('no page error', not errs, errs[:3])
        b.close()
finally:
    srv.terminate()
print('\n=== %d/%d checks OK ===' % (sum(OK), len(OK)))
sys.exit(0 if all(OK) and OK else 1)
