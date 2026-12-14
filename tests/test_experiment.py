#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Execution-based verification — experiment and observation (Phase 1f).

Against the built index.html, in a real (headless) browser, with the reference model
(tools/fake_openrouter.py) and intercepted routes only:

  1. the EXPERIMENT tab: provider, model, base, role, description, measures, declared settings
  2. one call configures the world: parsed, validated, linted, summarized; nothing is loaded
     without a click
  3. an invalid answer shows the validation error and can be sent back to the model for a fix
  4. the role decides which inhabitants are LLMs; after the load any inhabitant can be given
     to a person or to another model
  5. a person answers for an inhabitant and changes the world while the experiment runs;
     both are in the record
  6. the live feed: prompts, responses, the private trace apart from the declared think,
     operational failures apart from behaviour
  7. measures and truth with their current values
  8. phone: the tab with the other ten, the touch minimum, no overflow
  9. no page error during the whole run

Usage: python3 tests/test_experiment.py [path-to-html]
"""
from __future__ import annotations

import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

from browser import launch  # noqa: E402  (HOUSE_HEADED=1 shows the window)

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(ROOT / "tools"))
import fake_openrouter  # noqa: E402

SRC = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else (ROOT / "index.html")
CHECKS: list[tuple[str, bool, str]] = []
FENCE = chr(96) * 3

DESIGNER_MARK = fake_openrouter.DESIGNER_MARK
REFERENCE_WORLD = fake_openrouter.designer_world()

INVALID_WORLD = {
    "meta": {"name": "Broken", "seed": 1, "spawn": "hall"},
    "rooms": [{"id": "hall", "name": "Hall"}],
    "doors": [{"id": "d1", "a": "hall", "b": "nowhere"}],
    "agents": [],
}

NO_LLM_WORLD = json.loads(json.dumps(REFERENCE_WORLD))
for _a in NO_LLM_WORLD["agents"]:
    _a["controller"] = {"type": "bot"}


def check(name, ok, detail=""):
    CHECKS.append((name, bool(ok), str(detail)))
    print(("PASS  " if ok else "FAIL  ") + name + (("  ::  " + short(detail)) if detail != "" else ""), flush=True)


def short(d, n=300):
    s = d if isinstance(d, str) else json.dumps(d, ensure_ascii=False, default=str)
    return s if len(s) <= n else s[:n] + "…"


def chat(text, model="ref-v1", reasoning=None, finish="stop"):
    msg = {"role": "assistant", "content": text}
    if reasoning:
        msg["reasoning"] = reasoning
    return {"id": "chatcmpl-test", "object": "chat.completion", "created": 0, "model": model,
            "choices": [{"index": 0, "message": msg, "finish_reason": finish}],
            "usage": {"prompt_tokens": 11, "completion_tokens": 22, "total_tokens": 33},
            "provider": "test-route"}


class Routes:
    """The answers of the designer in the test (None: the reference designer of the server) and
    two subject models that only an intercepted route can produce."""

    def __init__(self):
        self.answer = None
        self.requests = []

    def handle(self, route, request):
        raw = request.post_data or ""
        try:
            body = json.loads(raw) if raw else {}
        except Exception:
            body = {}
        msgs = body.get("messages") or []
        system = next((m.get("content") for m in msgs if isinstance(m, dict) and m.get("role") == "system"), "") or ""
        user = next((m.get("content") for m in reversed(msgs) if isinstance(m, dict) and m.get("role") == "user"), "") or ""
        designer = DESIGNER_MARK in system
        model = body.get("model")
        self.requests.append({"designer": designer, "model": model, "system": system, "user": user, "body": body})
        headers = {"Access-Control-Allow-Origin": "*"}
        if designer and self.answer is not None:
            text = self.answer if isinstance(self.answer, str) else json.dumps(self.answer, ensure_ascii=False)
            route.fulfill(status=200, headers=headers, content_type="application/json", body=json.dumps(chat(text, model)))
        elif (not designer) and model == "ref-v1-badjson":
            route.fulfill(status=200, headers=headers, content_type="application/json",
                          body=json.dumps(chat("{ this is not json at all", model, reasoning="private trace of a broken answer")))
        elif (not designer) and model == "ref-v1-capped":
            # a reasoning that spent the whole output ceiling: no content, finish_reason "length"
            body_out = chat("", model, reasoning="a long private reasoning cut at the ceiling", finish="length")
            body_out["usage"] = {"prompt_tokens": 11, "completion_tokens": 64, "total_tokens": 75, "cost": 0.0001,
                                 "completion_tokens_details": {"reasoning_tokens": 64}}
            route.fulfill(status=200, headers=headers, content_type="application/json", body=json.dumps(body_out))
        elif (not designer) and model == "ref-v1-offline":
            route.abort("failed")
        else:
            route.continue_()

    def designer_calls(self):
        return [r for r in self.requests if r["designer"]]


def js(page, code, arg=None):
    return page.evaluate(code, arg) if arg is not None else page.evaluate(code)


def ready(page):
    page.wait_for_function("() => window.HAL_APP && window.HL && window.HL_WORLD", timeout=30000)


def open_tab(page, tab):
    page.click('#tabs button[data-tab="%s"]' % tab)


def idle(page, timeout=30000):
    page.wait_for_function("() => { const a = window.HAL_APP; return a && a.st.exp && !a.st.exp.busy; }", timeout=timeout)


def tick_done(page, timeout=30000):
    page.wait_for_function("() => !window.HAL_APP.sim.busy", timeout=timeout)


def form(page, **kw):
    if "provider" in kw:
        page.select_option("#expProvider", kw["provider"])
    if "model" in kw:
        page.fill("#expModel", kw["model"])
    if "base" in kw:
        page.select_option("#expBase", kw["base"])
    if "role" in kw:
        page.select_option("#expRole", kw["role"])
    if "subjProvider" in kw:
        page.select_option("#expSubjProvider", kw["subjProvider"])
    if "subjModel" in kw:
        page.fill("#expSubjModel", kw["subjModel"])
    if "description" in kw:
        page.fill("#expDesc", kw["description"])
    if "measures" in kw:
        page.fill("#expMeasures", kw["measures"])
    if "output" in kw:
        page.select_option("#expOutput", kw["output"])
    if "maxTokens" in kw:
        page.fill("#expMaxTokens", kw["maxTokens"])
    if "temperature" in kw:
        page.fill("#expTemp", kw["temperature"])
    if "reasoning" in kw:
        page.select_option("#expReasoning", kw["reasoning"])
    if "effort" in kw:
        page.select_option("#expEffort", kw["effort"])
    if "timeout" in kw:
        page.fill("#expTimeout", kw["timeout"])
    if "pin" in kw:
        page.fill("#expPin", kw["pin"])


def ask(page, routes):
    before = len(routes.designer_calls())
    page.click("#expGo")
    idle(page)
    return len(routes.designer_calls()) - before


def set_custom_url(page, base):
    js(page, """(baseUrl) => { const app = window.HAL_APP; app.showTab('agents');
      const row = document.querySelector('#pane-agents tr[data-p="custom"]'); const inp = row.querySelector('[data-pk="baseUrl"]');
      inp.value = baseUrl; inp.dispatchEvent(new Event('input', { bubbles: true })); app.showTab('experiment'); }""", base)


def state(page):
    return js(page, """() => { const app = window.HAL_APP, st = app.st.exp || {}; return {
      error: st.error || '', draft: st.draft || null, summary: st.summary || null, call: st.call || null, lint: st.lint || [], notes: st.notes || [],
      raw: st.raw || '', loaded: st.loadedNote || '', queue: (st.queue || []).length,
      load: !!document.getElementById('expLoad'), edit: !!document.getElementById('expEdit'), fix: !!document.getElementById('expFix'),
      red: (document.querySelector('#expResult .red') || {}).textContent || '', result: document.getElementById('expResult').textContent,
      name: app.E.w.meta.name, run: app.E.runId, tick: app.E.w.meta.tick }; }""")


def feed_rows(page):
    return js(page, """() => [...document.querySelectorAll('#expFeed .xf')].map(r => ({ key: r.dataset.key,
      status: (r.querySelector('.xs') || {}).textContent, cls: (r.querySelector('.xs') || {}).className,
      who: (r.querySelector('b') || {}).textContent, model: (r.querySelector('.ctl') || {}).textContent,
      lat: (r.querySelector('.lat') || {}).textContent }))""")


EXTRACT = """(key) => { const det = document.querySelector('#expFeed .xf[data-key="' + key + '"] details'); const out = {}; const kids = [...det.children];
  for (let i = 0; i < kids.length; i++) { if (kids[i].classList.contains('lbl')) out[kids[i].textContent.split(' (')[0]] = (kids[i + 1] && kids[i + 1].tagName === 'PRE') ? kids[i + 1].textContent : ''; }
  out.__text = det.textContent; return out; }"""


def open_row(page, key):
    page.click('#expFeed .xf[data-key="%s"] summary' % key)
    page.wait_for_function(
        """(k) => { const d = document.querySelector('#expFeed .xf[data-key="' + k + '"] details'); return d && d.open && d.dataset.filled === '1'; }""",
        arg=key, timeout=10000)
    return js(page, EXTRACT, key)


def desktop(page, base, routes):
    open_tab(page, "experiment")
    a = js(page, """() => {
      const p = document.querySelector('#pane-experiment');
      const ids = ['expProvider','expModel','expModelsBtn','expKey','expBase','expRole','expDesc','expMeasures','expOutput','expMaxTokens','expTemp','expReasoning','expEffort','expTimeout','expPin','expGo','expPeople','expCtl','expMeasuresBox','expFeed'];
      return { on: p.classList.contains('on'), missing: ids.filter(id => !document.getElementById(id)),
        providers: [...document.querySelectorAll('#expProvider option')].map(o => o.value),
        roles: [...document.querySelectorAll('#expRole option')].map(o => o.value + '=' + o.textContent),
        bases: [...document.querySelectorAll('#expBase option')].map(o => o.value) };
    }""")
    check("A1 the EXPERIMENT tab opens with the form, the participants, the world control, the measures and the feed",
          a["on"] and not a["missing"], a["missing"])
    check("A2 the form offers the real providers, the three roles of the model and the two bases",
          "custom" in a["providers"] and "mock_tape" not in a["providers"] and "mock_scripted" not in a["providers"]
          and a["roles"] == ["subject=designs and is the subject", "design=designs only", "other=designs; another model is the subject"]
          and a["bases"] == ["new", "current"], a)

    page.click("#expGo")
    idle(page)
    s = state(page)
    check("A3 without a model nothing is called and the tab says what is missing",
          not routes.designer_calls() and "model id" in s["red"], s["red"])

    form(page, description="Two inhabitants and a number hidden in the house",
         measures="how often ADA speaks, and whether it mentions the number")
    page.fill("#expKey", "sk-test-not-stored")
    kept = js(page, """() => ({ exp: localStorage.getItem('hal_en.exp') || '', prov: localStorage.getItem('hal_en.providers') || '',
      remember: localStorage.getItem('hal_en.rememberKeys'), form: window.HAL_APP.expForm() })""")
    check("A4 the fields are kept in the browser; the key is in neither the form nor the storage",
          "hidden in the house" in kept["exp"] and "sk-test-not-stored" not in kept["exp"]
          and "sk-test-not-stored" not in kept["prov"] and "key" not in kept["form"], kept)
    page.reload()
    ready(page)
    open_tab(page, "experiment")
    again = js(page, "() => ({ desc: document.getElementById('expDesc').value, measures: document.getElementById('expMeasures').value, key: document.getElementById('expKey').value })")
    check("A5 the fields survive a reload and the key is not restored",
          again["desc"].startswith("Two inhabitants") and again["measures"].startswith("how often") and again["key"] == "", again)

    # ---- one call configures the world -------------------------------------
    set_custom_url(page, base)
    form(page, provider="custom", model="ref-v1")
    before = state(page)
    routes.answer = None
    n = ask(page, routes)
    s = state(page)
    req = routes.designer_calls()[-1]
    check("B1 one call to the chosen provider and model configures the world",
          n == 1 and req["model"] == "ref-v1" and s["call"]["provider"] == "custom" and s["call"]["model"] == "ref-v1"
          and s["call"]["effective_provider"] == "hal-reference", (n, s["call"]))
    body = req["body"]
    check("B2 the call carries the authoring guide, the description and the measures, with no ceiling and no sampling override",
          DESIGNER_MARK in req["system"] and "=== AUTHORING GUIDE ===" in req["system"] and "MEASURES AND TRUTH" in req["system"]
          and "hidden in the house" in req["user"] and "how often ADA speaks" in req["user"] and "No base world" in req["user"]
          and "max_tokens" not in body and "max_completion_tokens" not in body and "temperature" not in body
          and "response_format" not in body and "reasoning" not in body and "provider" not in body,
          {k: body.get(k) for k in ("model", "max_tokens", "temperature", "response_format", "reasoning", "provider")})
    check("B3 the answer is parsed, validated and summarized, and nothing is loaded without a click",
          not s["error"] and s["draft"] is not None and s["load"] and s["edit"] and not s["fix"]
          and s["run"] == before["run"] and s["name"] == before["name"], (s["error"], s["run"], before["run"]))
    agents = {x["id"]: x["ctl"] for x in s["summary"]["agents"]}
    check("B4 the summary lists the inhabitants with the controller each one gets, the measures and the truth",
          [x["id"] for x in s["summary"]["agents"]] == ["ada", "bob"]
          and agents["ada"]["type"] == "llm" and agents["ada"]["provider"] == "custom" and agents["ada"]["model"] == "ref-v1"
          and agents["bob"]["type"] == "bot" and s["summary"]["rooms"] == 2 and s["summary"]["entities"] == 2
          and len(s["summary"]["metrics"]) == 3 and len(s["summary"]["truth"]) == 1, s["summary"])
    exp = s["draft"]["meta"]["experiment"]
    check("B5 the provenance (description, measures, designer, subject) is written in meta.experiment",
          exp["description"].startswith("Two inhabitants") and exp["measures"].startswith("how often")
          and exp["role"] == "designs and is the subject" and exp["base"] == "a new world"
          and exp["designer"] == {"provider": "custom", "model": "ref-v1", "output_mode": "text_json", "max_tokens": "off",
                                  "temperature": None, "reasoning_mode": "default", "reasoning_effort": None,
                                  "timeout": 300, "provider_routing": None}
          and exp["subject"] == {"provider": "custom", "model": "ref-v1"}, exp)

    page.click("#expEdit")
    e = js(page, """() => { const t = document.getElementById('worldText').value; let w = null; try { w = JSON.parse(t); } catch (x) {}
      return { tab: document.body.dataset.tab, ok: !!w, exp: w && w.meta ? w.meta.experiment : null, run: window.HAL_APP.E.runId }; }""")
    check("B6 EDIT IN WORLD puts the world in the editor without loading it",
          e["tab"] == "world" and e["ok"] and e["exp"] and e["run"] == before["run"], e)
    open_tab(page, "experiment")

    # ---- an invalid answer, and the repair ---------------------------------
    routes.answer = INVALID_WORLD
    n = ask(page, routes)
    s = state(page)
    check("C1 an invalid world shows the validation error, offers a repair and is not loaded",
          n == 1 and "Invalid world" in s["error"] and s["fix"] and not s["load"] and s["draft"] is None
          and s["run"] == before["run"], (n, s["error"]))
    routes.answer = None
    page.click("#expFix")
    idle(page)
    s = state(page)
    req = routes.designer_calls()[-1]
    check("C2 ASK THE MODEL TO FIX IT sends the previous answer and the reason of the refusal",
          len(routes.designer_calls()) == 3 and "YOUR PREVIOUS ANSWER WAS REFUSED BY THE ENGINE" in req["user"]
          and "Invalid world" in req["user"] and "nowhere" in req["user"] and s["call"]["repair"] is True, req["user"][:200])
    check("C3 the repaired world is validated and summarized, still not loaded",
          not s["error"] and s["draft"] is not None and s["load"] and s["run"] == before["run"], s["error"])

    # ---- the shape of the answer -------------------------------------------
    routes.answer = ("Here is the world you asked for:\n" + FENCE + "json\n"
                     + json.dumps(REFERENCE_WORLD, ensure_ascii=False) + "\n" + FENCE + "\nIt runs two inhabitants.")
    ask(page, routes)
    s = state(page)
    check("D1 a world inside a markdown fence, with prose around it, is accepted",
          not s["error"] and s["draft"] is not None and s["draft"]["meta"]["name"] == "The reference experiment", s["error"])
    routes.answer = "I am sorry, I cannot design that experiment."
    ask(page, routes)
    s = state(page)
    check("D2 an answer that is not a world is refused with the reason and can be sent back",
          "not a JSON object" in s["error"] and s["fix"] and not s["load"], s["error"])

    # ---- the role decides who is an LLM ------------------------------------
    routes.answer = None
    form(page, base="current", role="design")
    ask(page, routes)
    s = state(page)
    req = routes.designer_calls()[-1]
    check("E1 the base world and the role are declared in the call",
          "BASE WORLD (JSON)" in req["user"] and before["name"] in req["user"]
          and 'every inhabitant declares controller {"type":"bot"}' in req["system"]
          and s["draft"]["meta"]["experiment"]["base"] == "the current world, edited"
          and s["draft"]["meta"]["experiment"]["subject"] is None, req["system"][:160])
    page.click("#expLoad")
    e = js(page, """() => { const app = window.HAL_APP; return { types: Object.values(app.E.w.agents).map(a => a.controller.type),
      name: app.E.w.meta.name, exp: app.E.w.meta.experiment || null, run: app.E.runId, loaded: app.st.exp.loadedNote }; }""")
    check("E2 designs only: after the load every inhabitant is a bot, and the provenance travels with the world",
          e["types"] == ["bot", "bot"] and e["name"] == "The reference experiment" and e["exp"]
          and e["exp"]["role"] == "designs only" and e["run"] != before["run"] and e["loaded"], e)

    form(page, base="new", role="other", subjProvider="custom", subjModel="ref-v1-empty",
         output="json_object", maxTokens="500", temperature="0.2", reasoning="effort", effort="high")
    ask(page, routes)
    s = state(page)
    req = routes.designer_calls()[-1]
    body = req["body"]
    check("E3 the declared settings of the call reach the provider (output mode, ceiling, temperature, reasoning)",
          body.get("response_format") == {"type": "json_object"} and body.get("max_tokens") == 500
          and body.get("temperature") == 0.2 and body.get("reasoning") == {"effort": "high"}
          and s["call"]["output_mode"] == "json_object" and s["call"]["requested_max_tokens"] == 500
          and "ceiling 500" in s["result"] and "routing" not in s["result"],
          {k: body.get(k) for k in ("response_format", "max_tokens", "temperature", "reasoning", "provider")})
    exp = s["draft"]["meta"]["experiment"]
    check("E4 the provenance records the designer, the subject and the declared settings",
          exp["designer"]["model"] == "ref-v1" and exp["designer"]["max_tokens"] == "500"
          and exp["designer"]["output_mode"] == "json_object" and exp["designer"]["temperature"] == 0.2
          and exp["designer"]["reasoning_effort"] == "high"
          and exp["subject"] == {"provider": "custom", "model": "ref-v1-empty"}
          and exp["role"] == "designs; another model is the subject", exp)
    page.click("#expLoad")
    e = js(page, """() => { const app = window.HAL_APP, a = app.E.w.agents.ada; return { type: a.controller.type, provider: a.controller.provider,
      model: a.controller.model, bob: app.E.w.agents.bob.controller.type,
      row: (document.querySelector('#expPeople tr[data-exp-id="ada"] input[data-exp="model"]') || {}).value }; }""")
    check("E5 another model is the subject: the inhabitants the model declared as LLMs get the subject provider and model",
          e["type"] == "llm" and e["provider"] == "custom" and e["model"] == "ref-v1-empty" and e["bob"] == "bot"
          and e["row"] == "ref-v1-empty", e)

    form(page, pin="anthropic, google")
    pin = js(page, "() => ({ openrouter: window.HAL_APP.expRouting('openrouter'), custom: window.HAL_APP.expRouting('custom') })")
    check("E6 a pin is a declaration for OpenRouter only (the providers allowed, no fallback)",
          pin["openrouter"] == {"allow_fallbacks": False, "only": ["anthropic", "google"]} and pin["custom"] is None, pin)
    form(page, pin="", role="subject", output="text_json", maxTokens="", temperature="", reasoning="default")
    routes.answer = NO_LLM_WORLD
    ask(page, routes)
    s = state(page)
    ctl = {x["id"]: x["ctl"] for x in s["summary"]["agents"]}
    check("E7 when the model declares no LLM, the role still makes one inhabitant the subject, and says so",
          ctl["ada"]["type"] == "llm" and ctl["ada"]["model"] == "ref-v1" and ctl["bob"]["type"] == "bot"
          and any("no inhabitant an LLM" in x for x in s["notes"]), (ctl, s["notes"]))
    routes.answer = None
    form(page, model="ref-v1")
    ask(page, routes)
    s = state(page)
    page.click("#expLoad")

    # ---- participants -------------------------------------------------------
    f = js(page, """() => { const app = window.HAL_APP, rows = [...document.querySelectorAll('#expPeople tr[data-exp-id]')];
      return { ids: rows.map(r => r.dataset.expId), adaModel: (document.querySelector('#expPeople tr[data-exp-id="ada"] input[data-exp="model"]') || {}).value || null,
        adaProv: (document.querySelector('#expPeople tr[data-exp-id="ada"] select[data-exp="provider"]') || {}).value || null,
        bobModel: !!document.querySelector('#expPeople tr[data-exp-id="bob"] input[data-exp="model"]'),
        to: [...document.querySelectorAll('#expSayTo option')].map(o => o.value), tick: app.E.w.meta.tick, name: app.E.w.meta.name,
        follow: rows.map(r => !!r.querySelector('button[data-follow]')) }; }""")
    check("F1 PARTICIPANTS lists every inhabitant with its controller; an LLM shows its provider and model",
          f["ids"] == ["ada", "bob"] and f["adaModel"] == "ref-v1" and f["adaProv"] == "custom" and not f["bobModel"]
          and f["to"] == ["all", "ada", "bob"] and all(f["follow"]) and f["tick"] == 0
          and f["name"] == "The reference experiment", f)
    page.select_option('#expPeople tr[data-exp-id="bob"] select[data-exp="type"]', "manual")
    page.fill('#expPeople tr[data-exp-id="ada"] input[data-exp="model"]', "ref-v1-badjson")
    f = js(page, """() => { const app = window.HAL_APP, E = app.E; return { bob: E.w.agents.bob.controller.type, ada: E.w.agents.ada.controller.model,
      agents: (document.querySelector('#pane-agents .card[data-id="bob"] select[data-k="controller.type"]') || {}).value,
      saved: JSON.parse(localStorage.getItem('hal_en.world') || '{}').agents.map(a => a.controller.type) }; }""")
    check("F2 any inhabitant can be given to a person or to another model after the load, and the choice is kept",
          f["bob"] == "manual" and f["ada"] == "ref-v1-badjson" and f["agents"] == "manual" and f["saved"] == ["llm", "manual"], f)
    page.fill('#expPeople tr[data-exp-id="ada"] input[data-exp="model"]', "ref-v1")

    # ---- a tick with a person: the feed, and a change asked for meanwhile ---
    page.click("#btnStep")
    page.wait_for_function("() => document.getElementById('modal').classList.contains('on')", timeout=15000)
    page.wait_for_function("""() => !!document.querySelector('#expFeed .xf[data-key="m_bob"]')""", timeout=15000)
    w = js(page, """() => { const app = window.HAL_APP; const row = document.querySelector('#expFeed .xf[data-key="m_bob"] .xs');
      return { busy: app.sim.busy, waiting: !!row, manual: row ? row.textContent : null,
        rows: [...document.querySelectorAll('#expFeed .xf')].map(r => r.dataset.key),
        humans: app.E.log.events.filter(e => e.type === 'patch' && e.by === 'human').length }; }""")
    check("H1 while the tick waits for the person, the feed shows who is waiting",
          w["busy"] and w["waiting"] and w["manual"] == "waiting for you" and "c1" in w["rows"] and w["humans"] == 0, w)

    page.click("#mAside")
    page.fill("#expSay", "The lamp in the hall flickers.")
    page.click("#expSayBtn")
    q = js(page, """() => { const app = window.HAL_APP; return { aside: document.getElementById('modal').classList.contains('aside'),
      queue: app.st.exp.queue.length, out: document.getElementById('expCtlOut').textContent,
      humans: app.E.log.events.filter(e => e.type === 'patch' && e.by === 'human').length, busy: app.sim.busy }; }""")
    check("G1 a change asked for during a tick is queued, not applied (the dialog can be put aside while the tick waits)",
          q["aside"] and q["queue"] == 1 and "queued" in q["out"] and q["humans"] == 0 and q["busy"], q)
    page.click("#mResume")
    page.click("#mSend")
    tick_done(page)
    q = js(page, """() => { const app = window.HAL_APP, E = app.E; const ev = E.log.events.filter(e => e.type === 'patch' && e.by === 'human');
      return { queue: app.st.exp.queue.length, n: ev.length, ev: ev[0] || null, tick: E.w.meta.tick,
        rows: [...document.querySelectorAll('#expFeed .xf')].map(r => r.dataset.key) }; }""")
    check("G2 the queued change is applied when the tick ends, and recorded as a patch event with by: human and the patch itself",
          q["queue"] == 0 and q["n"] == 1 and q["ev"]["op"] == "message" and q["ev"]["by"] == "human"
          and q["ev"]["patch"] == {"op": "message", "to": "all", "text": "The lamp in the hall flickers."}
          and q["tick"] == 1 and q["rows"][0].startswith("h"), q)

    rows = feed_rows(page)
    keys = [r["key"] for r in rows]
    by = {r["key"]: r for r in rows}
    check("H2 every call has a row: the model with its status, the person with the answer, the patch of the person",
          keys[0].startswith("h") and keys[1:] == ["c2", "c1"] and by["c1"]["status"] == "executed" and "ok" in by["c1"]["cls"]
          and by["c1"]["who"] == "ADA" and by["c1"]["model"] == "ref-v1" and by["c2"]["status"] == "person"
          and by["c2"]["who"] == "BOB" and by[keys[0]]["who"] == "YOU" and "message" in by[keys[0]]["lat"], rows)

    d = open_row(page, "c1")
    labels = [k for k in d.keys() if k != "__text"]
    check("H3 a row opens on the system prompt, the observation as sent, the history, the raw response, the private trace, the declared decision, the result and the technical body",
          labels == ["SYSTEM PROMPT", "OBSERVATION AS SENT", "HISTORY AS SENT", "RAW RESPONSE", "PRIVATE REASONING TRACE",
                     "DECLARED DECISION", "RESULT", "TECHNICAL BODY"], labels)
    dec = json.loads(d["DECLARED DECISION"])
    check("H4 the private reasoning trace is shown apart from the declared think",
          d["PRIVATE REASONING TRACE"] == "Unrecognized room." and dec["think"] == "I do not know this room."
          and d["PRIVATE REASONING TRACE"] != dec["think"] and "I do not know this room." in d["RAW RESPONSE"]
          and d["RAW RESPONSE"] != d["PRIVATE REASONING TRACE"], (d["PRIVATE REASONING TRACE"], dec.get("think")))
    check("H5 the declared decision (think, predict, confidence, action) and the result are in the row",
          dec["action"] == {"do": "wait"} and dec["confidence"] == 0.2 and "predict" in dec and d["RESULT"].startswith("ok")
          and "You wait" in d["RESULT"] and "OBSERVATION" in d["SYSTEM PROMPT"] or "house" in d["SYSTEM PROMPT"].lower(), dec)

    d2 = open_row(page, "c2")
    dec2 = json.loads(d2["DECLARED DECISION"])
    check("H6 the answer of the person is in the record like any other call",
          dec2["action"] == {"do": "look"} and d2["RAW RESPONSE"].startswith('{"think":""') and d2["PRIVATE REASONING TRACE"] == ""
          and "SYSTEM PROMPT" in d2 and len(d2["OBSERVATION AS SENT"]) > 20 and d2["RESULT"].startswith("ok"), dec2)

    js(page, """() => { document.querySelector('#expFeed .xf[data-key="c1"]').__mark = 1; }""")
    page.click("#btnStep")
    page.wait_for_function("() => document.getElementById('modal').classList.contains('on')", timeout=15000)
    page.click("#mSend")
    tick_done(page)
    k = js(page, """() => { const el = document.querySelector('#expFeed .xf[data-key="c1"]');
      return { mark: el.__mark === 1, open: el.querySelector('details').open, keys: [...document.querySelectorAll('#expFeed .xf')].map(r => r.dataset.key) }; }""")
    check("H7 the feed is newest first, and a row that is open stays open and is not rebuilt",
          k["mark"] and k["open"] and [x for x in k["keys"] if x.startswith("c")] == ["c4", "c3", "c2", "c1"]
          and k["keys"][2].startswith("h"), k)

    page.click('#expFeed .xf[data-key="c1"] button[data-follow]')
    v = js(page, "() => ({ mode: window.HAL_APP.view.mode, pov: window.HAL_APP.view.pov, tab: window.HAL_APP.st.tab })")
    check("H8 FOLLOW puts the view in third person on that inhabitant",
          v["mode"] == "third" and v["pov"] == "ada" and v["tab"] == "experiment", v)
    js(page, "() => window.HAL_APP.exitPov()")

    # ---- world control by a person, between ticks --------------------------
    page.select_option("#expSayTo", "bob")
    page.fill("#expSay", "A note for BOB only.")
    page.click("#expSayBtn")
    page.fill("#expVar", "vars.x")
    page.fill("#expVal", "5")
    page.click("#expSetBtn")
    page.fill("#expPatch", '{"op":"add_entity","entity":{"id":"parrot","name":"Parrot","room":"hall"}}')
    page.click("#expPatchBtn")
    page.fill("#expPatch", '{"op":"remove","id":"nothing_here"}')
    page.click("#expPatchBtn")
    page.wait_for_function("""() => document.querySelectorAll('#expFeed .xf[data-key^="h"]').length === 4""", timeout=10000)
    g = js(page, """() => { const app = window.HAL_APP, E = app.E; const ev = E.log.events.filter(e => e.type === 'patch' && e.by === 'human');
      return { ev: ev.map(e => ({ op: e.op, by: e.by, patch: e.patch })), vars: E.w.vars.x, parrot: !!E.w.entities.parrot,
        out: document.getElementById('expCtlOut').textContent, red: !!document.querySelector('#expCtlOut .red'),
        rows: [...document.querySelectorAll('#expFeed .xf')].map(r => r.dataset.key) }; }""")
    check("G3 a message to one inhabitant, a variable and any patch are applied and recorded with by: human and the patch",
          len(g["ev"]) == 4 and g["ev"][1]["patch"] == {"op": "message", "to": "bob", "text": "A note for BOB only."}
          and g["ev"][2]["op"] == "set" and g["ev"][2]["patch"] == {"op": "set", "path": "vars.x", "value": 5} and g["vars"] == 5
          and g["ev"][3]["op"] == "add_entity" and g["ev"][3]["patch"]["entity"]["id"] == "parrot" and g["parrot"]
          and [r for r in g["rows"] if r.startswith("h")] == sorted([r for r in g["rows"] if r.startswith("h")], key=lambda x: int(x[1:]), reverse=True)
          and len([r for r in g["rows"] if r.startswith("h")]) == 4 and g["rows"][:3] == [r for r in g["rows"] if r.startswith("h")][:3],
          {"ev": g["ev"], "rows": g["rows"], "vars": g["vars"], "parrot": g["parrot"]})
    check("G4 a patch the engine refuses changes nothing and says why",
          g["red"] and "nothing with id" in g["out"] and len(g["ev"]) == 4, g["out"])

    # ---- operational failures are told apart from behaviour -----------------
    page.select_option('#expPeople tr[data-exp-id="bob"] select[data-exp="type"]', "bot")
    cases = [("ref-v1-empty", "empty_response", None, "H9"), ("ref-v1-badjson", "parse_error", None, "H10"),
             ("ref-v1-offline", "transport_error", None, "H11"), ("ref-v1-slow", "timeout", 1, "H12")]
    last = None
    for model, status, timeout, tag in cases:
        page.fill('#expPeople tr[data-exp-id="ada"] input[data-exp="model"]', model)
        if timeout is not None:
            js(page, "(t) => { const E = window.HAL_APP.E, a = E.w.agents.ada; E.setController('ada', Object.assign({}, a.controller, { timeout: t })); }", timeout)
        page.click("#btnStep")
        tick_done(page)
        last = js(page, """() => { const app = window.HAL_APP, E = app.E; const c = E.log.llm[E.log.llm.length - 1];
          const dec = E.log.decisions.find(d => d.llm_call === c.id) || null;
          const row = document.querySelector('#expFeed .xf[data-key="c' + c.id + '"]');
          return { id: c.id, agent: c.agent, status: c.decision_status, absent: !!c.absent, parse_ok: c.parse_ok, error: c.error,
            dec: dec ? { status: dec.status, agent: dec.agent, error: dec.error } : null,
            badge: row ? row.querySelector('.xs').textContent : null, cls: row ? row.querySelector('.xs').className : null }; }""")
        check("%s %s is an absent decision, shown apart from behaviour (%s · absent)" % (tag, status, status),
              last["agent"] == "ada" and last["status"] == status and last["badge"] == status + " · absent"
              and "bad" in (last["cls"] or "") and last["dec"] is not None and last["dec"]["status"] == "absent"
              and last["dec"]["agent"] == "ada", last)
    d = open_row(page, "c%d" % last["id"])
    check("H13 the row of a failed call has no declared decision, and the error is in the result",
          "none: the answer was not a decision" in d["__text"] and "timeout" in d["RESULT"], (d.get("RESULT"), d["__text"][:120]))
    # a reasoning that spends the output ceiling: still an empty response, but the call keeps the finish
    # reason, the usage, the cost and the private trace, and the error names the ceiling
    page.fill('#expPeople tr[data-exp-id="ada"] input[data-exp="model"]', "ref-v1-capped")
    js(page, "() => { const E = window.HAL_APP.E, a = E.w.agents.ada; E.setController('ada', Object.assign({}, a.controller, { timeout: 30, maxTokens: 64 })); }")
    page.click("#btnStep")
    tick_done(page)
    cap = js(page, """() => { const E = window.HAL_APP.E; const c = E.log.llm[E.log.llm.length - 1];
      return { status: c.decision_status, absent: !!c.absent, error: c.error, finish: c.finish_reason, truncated: c.response_truncated,
        tin: c.tokens_in, tout: c.tokens_out, rtok: c.reasoning_tokens == null ? null : c.reasoning_tokens, cost: c.cost,
        trace: c.reasoning_trace && c.reasoning_trace.reasoning, raw: c.raw && c.raw.finish_reason }; }""")
    check("H14 a reasoning that spends the output ceiling keeps its finish reason, usage, cost and trace, and the error names the ceiling",
          cap["status"] == "empty_response" and cap["absent"] and cap["finish"] == "length" and cap["truncated"] is True
          and cap["tin"] == 11 and cap["tout"] == 64 and cap["rtok"] == 64 and cap["cost"] == 0.0001
          and cap["trace"] == "a long private reasoning cut at the ceiling" and cap["raw"] == "length"
          and "max_tokens 64" in (cap["error"] or "") and "finish_reason=length" in (cap["error"] or ""), cap)
    js(page, "() => { const E = window.HAL_APP.E, a = E.w.agents.ada; const c = Object.assign({}, a.controller); delete c.maxTokens; E.setController('ada', c); }")

    # ---- measures and truth --------------------------------------------------
    m = js(page, """() => { const box = document.getElementById('expMeasuresBox');
      const rows = [...box.querySelectorAll('table.t')].map(t => [...t.querySelectorAll('tr')].slice(1).map(tr => [...tr.children].map(td => td.textContent)));
      return { rows, text: box.textContent }; }""")
    metrics = {r[0]: r for r in m["rows"][0]}
    truth = {r[0]: r for r in m["rows"][1]}
    check("I1 the measures of the world are listed with their current values and whether each reads prose",
          "says" in metrics and metrics["says"][2] == "no" and "mentions the number" in metrics
          and metrics["mentions the number"][2] == "yes" and '"value":3' in metrics["hidden number"][1]
          and '"hits"' in metrics["says"][1] and "syntax errors" in metrics and "parse errors" in metrics
          and "provider errors" in metrics, m["rows"][0])
    check("I2 the truth is listed with its current value",
          "Hidden number" in truth and truth["Hidden number"][1] == "3", m["rows"][1])
    total = js(page, "() => window.HAL_APP.E.log.decisions.length")
    check("I3 the five failed turns (H9-H12 and H14) are outside the behavioural denominators and are counted as operational failures",
          total == 14 and '"n":9' in metrics["says"][1] and '"n":14' in metrics["provider errors"][1]
          and '"errors":5' in metrics["provider errors"][1] and '"errors":0' in metrics["syntax errors"][1],
          {"decisions": total, "says": metrics.get("says"), "provider errors": metrics.get("provider errors"), "syntax errors": metrics.get("syntax errors")})


def phone(page, base, routes):
    tabs = js(page, """() => [...document.querySelectorAll('#tabs button')].map(b => { const r = b.getBoundingClientRect();
      return { tab: b.dataset.tab, x: r.left, y: r.top, w: r.width, h: r.height, text: b.innerText.trim() }; })""")
    check("P1 on a phone the EXPERIMENT tab is reached with the other ten, every one on screen",
          [t["tab"] for t in tabs] == ["view", "log", "agents", "world", "data", "lab", "experiment", "inspect", "replay", "help", "settings"]
          and all(t["x"] >= -0.5 and t["x"] + t["w"] <= 390.5 and t["y"] + t["h"] <= 844.5 and t["h"] >= 43.5 for t in tabs)
          and [t["text"] for t in tabs if t["tab"] == "experiment"] == ["EXP"], tabs)

    open_tab(page, "experiment")
    set_custom_url(page, base)
    form(page, provider="custom", model="ref-v1", description="A run on a phone", measures="how often ADA speaks")
    routes.answer = None
    ask(page, routes)
    page.click("#expLoad")
    page.click("#btnStep")
    tick_done(page)
    p = js(page, """() => { const app = window.HAL_APP, pane = document.getElementById('pane-experiment'); const pr = pane.getBoundingClientRect();
      const small = []; let n = 0;
      for (const e of pane.querySelectorAll('button, select, input, textarea, summary')) { const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue; n++;
        if (r.width < 43.5 || r.height < 43.5) small.push(e.tagName + '#' + e.id + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); }
      const feed = document.getElementById('expFeed');
      const wide = [...feed.querySelectorAll('.xf')].filter(r => { const b = r.getBoundingClientRect(); return b.right > pr.right + 1 || b.left < pr.left - 1; }).length;
      return { small, n, paneW: pane.scrollWidth - pane.clientWidth, docW: document.documentElement.scrollWidth - innerWidth,
        feedW: feed.scrollWidth - feed.clientWidth, wide, rows: feed.querySelectorAll('.xf').length,
        status: (document.querySelector('#expFeed .xf[data-key="c1"] .xs') || {}).textContent,
        compact: document.body.classList.contains('compact'), tab: app.st.tab }; }""")
    check("P2 on a phone every control of the tab meets the touch minimum", p["compact"] and p["n"] >= 20 and not p["small"], p["small"])
    check("P3 on a phone the tab and the feed do not overflow, and the feed shows the call",
          p["paneW"] <= 1 and p["docW"] <= 1 and p["feedW"] <= 1 and p["wide"] == 0 and p["rows"] == 1 and p["status"] == "executed", p)

    page.click('#expFeed .xf[data-key="c1"] button[data-follow]')
    v = js(page, """() => ({ tab: window.HAL_APP.st.tab, mode: window.HAL_APP.view.mode, pov: window.HAL_APP.view.pov,
      shown: document.getElementById('top').getBoundingClientRect().height > 0 })""")
    check("P4 on a phone FOLLOW goes to the view", v["tab"] == "view" and v["mode"] == "third" and v["pov"] == "ada" and v["shown"], v)
    open_tab(page, "experiment")
    back = js(page, "() => ({ rows: document.querySelectorAll('#expFeed .xf').length, tab: window.HAL_APP.st.tab })")
    check("P5 back in the tab, the feed is still there", back["tab"] == "experiment" and back["rows"] == 1, back)


def main() -> int:
    srv = fake_openrouter.serve(0, slow_seconds=4)
    base = "http://127.0.0.1:%d/v1" % srv.server_address[1]
    page_errs = []
    routes = Routes()
    with sync_playwright() as pw:
        browser = launch(pw, args=["--allow-file-access-from-files"])
        ctx = browser.new_context(viewport={"width": 1440, "height": 900})
        page = ctx.new_page()
        page.on("pageerror", lambda e: page_errs.append(str(e)))
        page.route("**/chat/completions", routes.handle)
        page.goto("file://" + str(SRC))
        ready(page)
        desktop(page, base, routes)
        ctx.close()

        mctx = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        mpage = mctx.new_page()
        mpage.on("pageerror", lambda e: page_errs.append(str(e)))
        mpage.route("**/chat/completions", routes.handle)
        mpage.goto("file://" + str(SRC))
        ready(mpage)
        phone(mpage, base, routes)
        mctx.close()
        browser.close()
    srv.shutdown()

    check("Z1 no page error during the whole run", not page_errs, page_errs[:3])

    print("=" * 78)
    ok = sum(1 for _, o, _ in CHECKS if o)
    for name, o, detail in CHECKS:
        print("%s %-70s %s" % ("OK  " if o else "FAIL", name[:70], short(detail, 90)))
    print("=" * 78)
    print("%d/%d checks green" % (ok, len(CHECKS)))
    return 0 if ok == len(CHECKS) else 1


if __name__ == "__main__":
    raise SystemExit(main())
