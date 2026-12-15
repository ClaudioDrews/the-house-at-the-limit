#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Execution-based verification — control by the harness, with the house open (Phase 1g).

Against the built index.html, in a real browser, with the reference model
(tools/fake_openrouter.py) and intercepted routes only:

  A  the contract of the page: HAL_HARNESS, the registry, the errors, eval, the status, the deadline
  B  the commands of the panes: run, view, log, world, agents, providers, tapes, data
  C  EXPERIMENT with the reference model, INSPECT, REPLAY
  D  LAB: dry runs, replicas, the matrix, the P8 pilot, the evaluation, the house mode
  E  the open house: the strip, what the user does, TAKE OVER, SPAWN ME, GIVE BACK, REMOVE ME,
     restart, reload with resume, STOP & HOLD, the pause of the user, detach
  F  model calls: refused for a remote provider until allowed, revoked by the user, free for a local one
  G  the API key: the user's alone; no command reads or writes it; a key never leaves the page
  H  the characters of the user across a reload
  I  parity: every control of every tab has a command, and every command stands for a control
  J  the command line with a window of its own (headless; visible when there is a display)
  K  the bridge: a page the user opened, served by the local host, driven through it
  L  HOUSE_HEADED=1 opens the window of the suites
  Z  no page error during the whole run

Usage: python3 tests/test_harness.py [section ...]      (letters; default: all)
"""
from __future__ import annotations

import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

from playwright.sync_api import sync_playwright

from browser import HEADED, launch  # noqa: E402  (HOUSE_HEADED=1 shows the window)

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(ROOT / "tools"))
import fake_openrouter  # noqa: E402

SRC = ROOT / "index.html"
CHECKS: list[tuple[str, bool, str]] = []
PAGE_ERRORS: list[str] = []
SKIPS: list[str] = []
CALLED: set[str] = set()
SECTIONS = [a.upper() for a in sys.argv[1:] if not a.startswith("-")] or list("ABCDEFGHIJKLZ")

DESIGNER_MARK = fake_openrouter.DESIGNER_MARK
REFERENCE_WORLD = fake_openrouter.designer_world()

INVALID_WORLD = {
    "meta": {"name": "Broken", "seed": 1, "spawn": "hall"},
    "rooms": [{"id": "hall", "name": "Hall"}],
    "doors": [{"id": "d1", "a": "hall", "b": "nowhere"}],
    "agents": [],
}

GROUPS = ["agents", "data", "experiment", "harness", "human", "inspect", "lab", "log", "manual", "matrix",
          "providers", "replay", "run", "tape", "view", "world"]
# The commands that change something and stand for no single control of their own: the two halves of
# RUN/PAUSE, the whole controller of a card, the inspector opened by name (the click on the view opens it
# on what is under the point), and eval. (RELEASE is harness.release, named in the note of the strip's row.)
WITHOUT_CONTROL = {"run.start", "run.pause", "agents.controller", "view.inspect", "harness.eval"}


class SuiteError(Exception):
    """A section could not go on."""


def check(name, ok, detail=""):
    CHECKS.append((name, bool(ok), str(detail)))
    # a failure shows its whole detail (one line): the short form does not tell which part failed
    print(("PASS  " if ok else "FAIL  ") + name + (("  ::  " + short(detail, 300 if ok else 2400)) if detail != "" else ""), flush=True)


def short(d, n=300):
    s = d if isinstance(d, str) else json.dumps(d, ensure_ascii=False, default=str)
    return s if len(s) <= n else s[:n] + "…"


def skip(section, why):
    SKIPS.append(section + ": " + why)
    print("SKIP  " + section + "  ::  " + why, flush=True)


def chat(text, model="ref-v1", reasoning=None, finish="stop"):
    msg = {"role": "assistant", "content": text}
    if reasoning:
        msg["reasoning"] = reasoning
    return {"id": "chatcmpl-test", "object": "chat.completion", "created": 0, "model": model,
            "choices": [{"index": 0, "message": msg, "finish_reason": finish}],
            "usage": {"prompt_tokens": 11, "completion_tokens": 22, "total_tokens": 33},
            "provider": "test-route"}


class Routes:
    """The answers of the designer in the test (None: the reference designer of the server)."""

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
        designer = DESIGNER_MARK in system
        model = body.get("model")
        self.requests.append({"designer": designer, "model": model, "url": request.url, "method": request.method})
        headers = {"Access-Control-Allow-Origin": "*"}
        if request.method == "OPTIONS":
            route.fulfill(status=204, headers={**headers, "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "*"})
        elif designer and self.answer is not None:
            text = self.answer if isinstance(self.answer, str) else json.dumps(self.answer, ensure_ascii=False)
            route.fulfill(status=200, headers=headers, content_type="application/json", body=json.dumps(chat(text, model)))
        else:
            route.continue_()


class House:
    """One page with the harness, and the calls the suite makes on it."""

    def __init__(self, page, who="suite"):
        self.page, self.who = page, who

    def call(self, name, args=None, timeout=None, who=None):
        meta = {"who": who or self.who, "via": "test"}
        if timeout is not None:
            meta["timeout"] = timeout
        return self.page.evaluate("([n, a, m]) => window.HAL_HARNESS.call(n, a, m)", [name, {} if args is None else args, meta])

    def ok(self, name, args=None, **kw):
        r = self.call(name, args, **kw)
        if not r.get("ok"):
            check(name + " answers", False, r.get("error"))
            raise SuiteError(name + ": " + short(r.get("error"), 240))
        CALLED.add(name)
        return r["result"]

    def err(self, name, args=None, code=None, **kw):
        r = self.call(name, args, **kw)
        e = r.get("error") or {}
        if r.get("ok") or (code is not None and e.get("code") != code):
            check(name + " is refused" + ((" with " + code) if code else ""), False, r)
            raise SuiteError(name + ": " + short(r, 240))
        CALLED.add(name)
        return e

    def idle(self, timeout=15000):
        self.page.wait_for_function("() => !window.HAL_APP.sim.busy", timeout=timeout)

    def all_called(self, groups):
        """Every command of these groups was called in this run (answered or refused as expected)."""
        names = {c["name"] for c in self.ok("harness.commands") if c["group"] in groups}
        return names <= CALLED, sorted(names - CALLED)


def open_page(browser, routes=None, size=(1440, 900), touch=False, url=None, who="suite"):
    ctx = browser.new_context(viewport={"width": size[0], "height": size[1]}, has_touch=touch, is_mobile=touch)
    page = ctx.new_page()
    page.on("pageerror", lambda e: PAGE_ERRORS.append(str(e)))
    if routes is not None:
        page.route("**/chat/completions", routes)
    page.goto(url or ("file://" + str(SRC)))
    page.wait_for_function("() => window.HAL_HARNESS && window.HAL_HARNESS.ready")
    return ctx, House(page, who)


def last_patch(page):
    return page.evaluate("() => window.HAL_APP.E.log.events.filter(e => e.type === 'patch').slice(-1)[0] || null")


STRIP_JS = """() => {
  const b = document.getElementById('harnessBar');
  const t = id => { const el = document.getElementById(id); return el ? { hidden: !!el.hidden, text: el.textContent } : null; };
  return { hidden: b.hidden, text: b.innerText, who: t('hbWho').text, last: t('hbLast').text, models: t('hbModels'), hold: t('hbHold'),
           take: t('hbTake'), spawn: t('hbSpawn'), mine: t('hbMine').text };
}"""

# The roots of the DOM that the table control -> command is checked against, tab by tab. The keys of the
# keyboard have no root: they are pressed for real.
ROOTS = {
    "run": ["#runGrp", "#resumeBar"],
    "view": ["#top", "#viewGrp", "#tabs", "#splitter"],
    "log": ["#pane-log"], "agents": ["#pane-agents"], "world": ["#pane-world"], "data": ["#pane-data"], "lab": ["#pane-lab"],
    "experiment": ["#pane-experiment"], "inspect": ["#pane-inspect"], "replay": ["#pane-replay"], "settings": ["#pane-settings"],
    "harness": ["#harnessBar"], "manual": ["#modal"], "help": ["#pane-help"],
}

# Parity, in the page, for one tab: the selectors of the table that are in the page (found) and drawn
# (shown), the file inputs the browser never draws (files), the selectors that match nothing or are
# not valid (missing), and the controls under the roots of the tab that no selector of the tab names
# (uncovered). A summary is the label of the details it opens. Only what is drawn counts as a control:
# a pane that is not shown, a closed details and a hidden input have none.
PARITY_JS = r"""([roots, sels]) => {
  const out = { shown: [], found: [], files: [], missing: [], uncovered: [] };
  const drawn = el => el.type !== 'hidden' && el.getClientRects().length > 0;
  for (const s of sels) {
    let all = [], bad = false;
    try { all = [...document.querySelectorAll(s)]; } catch (e) { bad = true; }
    if (bad || !all.length) { out.missing.push(s); continue; }
    out.found.push(s);
    if (all.some(drawn)) out.shown.push(s);
    else if (all.every(el => el.tagName === 'INPUT' && el.type === 'file')) out.files.push(s);
  }
  const Q = 'button, select, input, textarea, summary, a[href], [data-act], [data-exp], [data-follow], [data-hact], [data-chip], [data-view], [data-cam], tr[data-insp], [contenteditable], [role=button], [tabindex]:not([tabindex="-1"])';
  const hit = (el, parent) => { for (const s of sels) { try { if (el.matches(s) || (parent && el.parentElement && el.parentElement.matches(s))) return true; } catch (e) {} } return false; };
  const seen = new Set();
  for (const root of roots) {
    const r = document.querySelector(root);
    if (!r) { out.uncovered.push('NOROOT ' + root); continue; }
    for (const el of r.querySelectorAll(Q)) {
      if (seen.has(el)) continue;
      seen.add(el);
      if (!drawn(el)) continue;
      if (hit(el, false) || (el.tagName === 'SUMMARY' && hit(el, true))) continue;
      const txt = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      out.uncovered.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).join('.') : '') + (txt ? ' "' + txt + '"' : ''));
    }
  }
  return out;
}"""


def remote_route(seen):
    """A remote provider that does not exist: every request is recorded here and answered here."""
    base = "https://remote.invalid/api/v1"

    def handle(route):
        req = route.request
        seen.append({"url": req.url, "method": req.method, "auth": req.headers.get("authorization", "")})
        headers = {"Access-Control-Allow-Origin": "*"}
        if req.method == "OPTIONS":
            return route.fulfill(status=204, headers={**headers, "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "*"})
        if req.url.endswith("/chat/completions"):
            return route.fulfill(status=200, headers=headers, content_type="application/json", body=json.dumps(chat('{"think": "t", "action": {"do": "look"}}')))
        return route.fulfill(status=200, headers=headers, content_type="application/json", body=json.dumps({"data": [{"id": "remote-model", "context_length": 100000}]}))
    return base, handle


def house_cli(state_dir, *args, env=None, timeout=120):
    """One call of tools/house.mjs: (exit code, the JSON document on stdout, stderr)."""
    e = {k: v for k, v in os.environ.items() if k not in ("HOUSE_PAGE", "HOUSE_WHO", "HOUSE_STATE_DIR")}
    e["HOUSE_STATE_DIR"] = str(state_dir)
    e.update(env or {})
    p = subprocess.run([shutil.which("node") or "node", str(ROOT / "tools" / "house.mjs"), *[str(a) for a in args]],
                       cwd=str(ROOT), env=e, capture_output=True, text=True, timeout=timeout)
    try:
        doc = json.loads(p.stdout)
    except Exception:
        doc = {"_stdout": p.stdout[-400:], "_stderr": p.stderr[-400:]}
    return p.returncode, doc, p.stderr


def house_popen(state_dir, *args, env=None):
    """The command line started without waiting for it: the process, with its stdout and stderr on pipes."""
    e = {k: v for k, v in os.environ.items() if k not in ("HOUSE_PAGE", "HOUSE_WHO", "HOUSE_STATE_DIR")}
    e["HOUSE_STATE_DIR"] = str(state_dir)
    e.update(env or {})
    return subprocess.Popen([shutil.which("node") or "node", str(ROOT / "tools" / "house.mjs"), *[str(a) for a in args]],
                            cwd=str(ROOT), env=e, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)


def http(url, method="GET", headers=None, data=None, timeout=15):
    """(status, headers, body) of one HTTP request; an error status is an answer, not an exception."""
    req = urllib.request.Request(url, method=method, data=data, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, {k.lower(): v for k, v in r.headers.items()}, r.read()
    except urllib.error.HTTPError as e:
        return e.code, {k.lower(): v for k, v in e.headers.items()}, e.read()


# =====================================================================================================
# A — the contract of the page
# =====================================================================================================
def section_a(browser, base, pw=None):
    ctx, P = open_page(browser)
    page = P.page
    info = page.evaluate("() => ({ version: HAL_HARNESS.version, ready: HAL_HARNESS.ready, call: typeof HAL_HARNESS.call, commands: typeof HAL_HARNESS.commands, coverage: typeof HAL_HARNESS.coverage })")
    check("A1 the page exposes HAL_HARNESS version 1, ready, with call, commands and coverage",
          info == {"version": 1, "ready": True, "call": "function", "commands": "function", "coverage": "function"}, info)

    cmds = page.evaluate("() => HAL_HARNESS.commands()")
    groups = sorted(set(c["group"] for c in cmds))
    check("A2 the registry has 188 commands in 17 groups", len(cmds) == 188 and groups == GROUPS, "%d commands, groups %s" % (len(cmds), groups))
    well = all(c["name"].split(".")[0] == c["group"] and c["name"].count(".") == 1 and isinstance(c["summary"], str) and c["summary"].strip()
               and isinstance(c["args"], list) and all(set(a) == {"name", "type", "required", "default", "description"} for a in c["args"])
               and isinstance(c["writes"], bool) and isinstance(c["models"], bool) for c in cmds)
    check("A3 every command is well formed: group, summary, arguments, writes, models; no name twice", well and len(set(c["name"] for c in cmds)) == len(cmds),
          [c["name"] for c in cmds if not (isinstance(c["summary"], str) and c["summary"].strip())])
    check("A4 harness.commands is the registry itself", P.ok("harness.commands") == cmds)

    cov = page.evaluate("() => HAL_HARNESS.coverage()")
    names = set(c["name"] for c in cmds)
    tabs = sorted(set(c["tab"] for c in cov))
    check("A5 the table control -> command has 209 rows in 14 tabs and names only commands of the registry",
          len(cov) == 209 and len(tabs) == 14 and all(c["command"] is None or c["command"] in names for c in cov), "%d rows, tabs %s" % (len(cov), tabs))
    no_cmd = sorted((c["tab"], c["selector"]) for c in cov if c["command"] is None)
    check("A6 three controls have no command by design: the two key fields and remember keys",
          no_cmd == [("agents", "#remKeys"), ("agents", 'tr[data-p] input[data-pk="key"]'), ("experiment", "#expKey")], no_cmd)
    covered = set(c["command"] for c in cov if c["command"])
    loose = sorted(c["name"] for c in cmds if c["writes"] and c["name"] not in covered)
    check("A7 every command that changes something stands for a control of the interface, except the five that are halves of one, the same control under another name, or eval",
          set(loose) == WITHOUT_CONTROL, loose)

    e = P.err("run.nothing", code="unknown_command")
    e0 = P.err("nope.nothing", code="unknown_command")
    check("A8 an unknown command is unknown_command, with the commands of its group", "run.step" in (e.get("commands") or []) and len(e["commands"]) == 13 and e0.get("commands") == [], [e, e0])
    e = P.err("run.step", {"n": 1, "zzz": 1}, code="bad_args")
    check("A9 an unknown argument is bad_args and lists the allowed ones", "n" in (e.get("allowed") or []) and "zzz" in e["message"], e)
    e1 = P.err("agents.get", {}, code="bad_args")
    e2 = P.err("agents.get", {"id": 5}, code="bad_args")
    e3 = P.err("agents.get", "atlas", code="bad_args")
    e4 = P.err("run.step", {"n": "two"}, code="bad_args")
    check("A10 a missing argument, a wrong type and arguments that are not an object are bad_args",
          e1.get("argument") == "id" and "must be a string" in e2["message"] and "must be an object" in e3["message"] and "must be a number" in e4["message"], [e1, e2, e3, e4])

    check("A11 eval runs an expression, or statements with an explicit return, with app, HL and harness",
          P.ok("harness.eval", {"code": "1 + 1"}) == 2
          and P.ok("harness.eval", {"code": "const t = app.E.w.meta.tick; return t + 1"}) == 1
          and P.ok("harness.eval", {"code": "return [typeof app, typeof HL, typeof harness, harness.version].join(',')"}) == "object,object,object,1")
    e = P.err("harness.eval", {"code": "throw new Error('boom')"}, code="failed")
    check("A12 an error in eval is failed, with its message", "boom" in e["message"], e)
    r = P.ok("harness.eval", {"code": "const o = {a: 1}; o.self = o; return {o, f: () => 1, u: undefined, d: new Date(0), m: new Map([['k', 1]]), s: new Set([1, 2]), n: NaN, big: 1}"})
    check("A13 a result is plain JSON: no cycle, no function, no undefined, no NaN",
          r["o"]["self"] == "[circular]" and r["f"] is None and r["u"] is None and r["n"] is None and r["d"] == "1970-01-01T00:00:00.000Z"
          and r["m"] == {"k": 1} and r["s"] == [1, 2] and r["big"] == 1, r)
    key = "sk-abcdefghijklmnopqrstuvwxyz012345"
    r = P.ok("harness.eval", {"code": "return 'x ' + " + json.dumps(key) + " + ' y'"})
    act = P.ok("harness.activity", {"n": 1})[0]
    check("A14 a key-shaped string is redacted in the result and in the activity", r == "x [redacted key] y" and key not in act["args"] and "[redacted key]" in act["args"], [r, act])

    st = P.ok("harness.status")
    check("A15 the status tells the harness, the page, the world, the inhabitants and who is waited for",
          st["harness"]["version"] == 1 and st["harness"]["attached"] is None and st["harness"]["held"] is False and st["harness"]["heldBy"] is None
          and st["harness"]["allowPaid"] is False and st["page"]["title"].startswith("THE HOUSE AT THE LIMIT") and st["page"]["tab"] == "log"
          and st["world"]["name"] == "The House at the Limit" and st["world"]["tick"] == 0 and st["world"]["running"] is False
          and [a["id"] for a in st["agents"]] == ["atlas", "vesper", "echo"] and all(a["controller"] == "bot" and a["human"] is False for a in st["agents"])
          and st["waiting"] == {"manual": [], "llm": []} and st["errors"] == 0, st)

    t0 = time.time()
    e = P.err("harness.eval", {"code": "await new Promise(r => setTimeout(r, 4000)); return 1"}, code="timeout", timeout=1000)
    dt = time.time() - t0
    check("A16 the deadline of the caller is honoured: a command that does not answer in time is timeout", 0.9 <= dt < 3.0 and "within 1 s" in e["message"], "%.2f s, %s" % (dt, e))
    P.ok("run.status")
    check("A17 the page goes on after a deadline, with no error", P.ok("harness.errors") == [])

    act = P.ok("harness.activity", {"n": 3})
    log_text = page.evaluate("() => document.getElementById('log').textContent")
    check("A18 the activity lists the commands with who, via, ok and ms, and they are lines of the LOG pane",
          all(set(a) >= {"seq", "at", "who", "via", "name", "args", "ok", "ms"} for a in act) and act[-1]["who"] == "suite" and act[-1]["via"] == "test"
          and "⇢ suite · harness.status" in log_text and "⇢ suite · run.status" in log_text, [act[-1], log_text[-160:]])

    check("A19 without a harness and without a character the strip is hidden", page.evaluate("() => document.getElementById('harnessBar').hidden") is True)
    h = P.ok("harness.attach", {"who": "suite"})
    strip = page.evaluate("() => ({ hidden: document.getElementById('harnessBar').hidden, text: document.getElementById('harnessBar').innerText })")
    check("A20 harness.attach shows the strip with the name of the harness", h["attached"]["who"] == "suite" and h["attached"]["via"] == "test"
          and strip["hidden"] is False and "HARNESS · suite · test" in strip["text"] and "harness.attach" in strip["text"], strip)
    h = P.ok("harness.detach")
    check("A21 harness.detach takes the strip away", h["attached"] is None and page.evaluate("() => document.getElementById('harnessBar').hidden") is True)
    ctx.close()


# =====================================================================================================
# B — the commands of the panes
# =====================================================================================================
def section_b(browser, base, pw=None):
    ctx, P = open_page(browser)
    page = P.page
    dialogs, downloads = [], []
    page.on("dialog", lambda d: (dialogs.append(d.message), d.dismiss()))
    page.on("download", lambda d: downloads.append(d.suggested_filename))

    # ---- run
    st, sc = P.ok("run.status"), P.ok("run.scenarios")
    live = P.ok("run.live")
    check("B1b run.live lists the model calls in progress (none while the house is idle)", live == [], live)
    check("B1 run.status and run.scenarios describe the run that is there",
          st["world"] == "The House at the Limit" and st["tick"] == 0 and st["running"] is False and "house" in [s["key"] for s in sc]
          and all(set(s) == {"key", "label", "group"} for s in sc), [st, sc[:2]])
    r = P.ok("run.step", {"n": 2})
    check("B2 run.step advances the ticks it is asked for", r["ticks_done"] == 2 and r["why"] == "done" and r["tick"] == 2 and r["from"] == 0, r)
    sp, pa = P.ok("run.speed", {"ms": 150}), P.ok("run.pause")
    check("B3 run.speed sets the interval between ticks; run.pause on a stopped run leaves it stopped", sp["speed"] == 150 and pa["running"] is False, [sp, pa])
    g = P.ok("run.gate")
    check("B4 run.gate says what the engine asks before a run", set(g) == {"refusals", "warnings", "acknowledged", "comparability", "strict"}
          and g["refusals"] == [] and g["warnings"] == [], g)
    P.ok("run.start")
    page.wait_for_function("() => window.HAL_APP.E.w.meta.tick >= 3", timeout=15000)
    r = P.ok("run.pause")
    P.idle()
    check("B5 run.start runs; run.pause stops it", r["running"] is False and r["tick"] >= 3, r)
    r1, r2 = P.ok("run.toggle"), P.ok("run.toggle")
    P.idle()
    check("B6 run.toggle runs and pauses, as the RUN/PAUSE button does", r1["running"] is True and r2["running"] is False, [r1, r2])
    r = P.ok("run.restart")
    check("B7 run.restart starts the world again with the inhabitants as they are configured", r["tick"] == 0 and r["world"] == "The House at the Limit", r)
    e = P.err("run.scenario", {"key": "nope"}, code="refused")
    r = P.ok("run.scenario", {"key": "whisper"})
    check("B8 run.scenario loads a scenario of the selector and refuses an unknown one", r["loaded"] == "whisper" and r["tick"] == 0, [e, r])
    P.ok("run.scenario", {"key": "house"})

    # ---- view
    s = P.ok("view.state")
    check("B9 view.state describes the view",
          set(s) == {"mode", "pov", "person", "personMode", "selected", "labels", "secrets", "crt", "layout", "compact", "tab", "split", "splitX", "canvas", "participants"}
          and s["tab"] == "log" and s["person"] is False and s["participants"] == ["atlas", "vesper", "echo"], s)
    s = P.ok("view.mode", {"mode": "iso"})
    check("B10 view.mode switches the free view", s["mode"] == "iso" and s["person"] is False, s)
    s = P.ok("view.mode", {"mode": "pov", "agent": "atlas"})
    check("B11 view.mode pov follows an inhabitant in first person", s["person"] is True and s["pov"] == "atlas" and s["mode"] == "pov", s)
    s1, s2 = P.ok("view.person-step", {"d": 1}), P.ok("view.person-step", {"d": -1})
    check("B12 view.person-step goes to the next and to the previous participant", s1["pov"] == "vesper" and s2["pov"] == "atlas", [s1, s2])
    s = P.ok("view.person-nth", {"n": 3})
    j = P.ok("view.journal")
    check("B13 view.person-nth follows the n-th inhabitant; view.journal is what it perceived", s["pov"] == "echo" and j["pov"] == "echo" and isinstance(j["text"], str), [s, j])
    s = P.ok("view.person", {"agent": "vesper", "mode": "third"})
    check("B14 view.person follows an inhabitant in the mode it is given", s["pov"] == "vesper" and s["mode"] == "third" and s["person"] is True, s)
    s = P.ok("view.exit-person")
    check("B15 view.exit-person goes back to the free view", s["person"] is False, s)
    s = P.ok("view.mode", {"mode": "third", "agent": "vesper"})
    s = P.ok("view.escape")
    check("B16 view.escape leaves a person view", s["person"] is False, s)
    cams = [P.ok("view.camera", {"action": a}) for a in ("left", "right", "up", "down", "in", "out", "reset")]
    check("B17 view.camera makes every step of the pad, and leaves the view free", all(c["person"] is False and c["mode"] == "iso" for c in cams), [c["mode"] for c in cams])
    g1 = P.ok("view.canvas", {"action": "zoom", "delta": 100})
    g2 = P.ok("view.canvas", {"action": "drag", "dx": 80, "dy": 20})
    g3 = P.ok("view.canvas", {"action": "drag", "dx": 60, "dy": 0, "rotate": True})
    g4 = P.ok("view.canvas", {"action": "click", "x": 40, "y": 40})
    e = P.err("view.canvas", {"action": "click", "x": 99999, "y": 0}, code="bad_args")
    check("B18 view.canvas zooms, pans, rotates and picks; a point outside the view is bad_args",
          all(isinstance(x["canvas"]["width"], int) and x["canvas"]["width"] > 0 for x in (g1, g2, g3, g4)) and "outside the view" in e["message"], [g1["canvas"], e])
    room = sorted(P.ok("world.state", {"what": "rooms"}))[0]
    r = P.ok("view.inspect", {"kind": "room", "id": room})
    r2 = P.ok("view.inspect", {"kind": "agent", "id": "atlas"})
    e1 = P.err("view.inspect", {"kind": "agent", "id": "nope"}, code="refused")
    e2 = P.err("view.inspect", {"kind": "wall", "id": room}, code="bad_args")
    s = P.ok("view.close-inspector")
    check("B19 view.inspect opens the inspector on a room and on an inhabitant; view.close-inspector closes it",
          r["kind"] == "room" and r["id"] == room and r["title"] and r2["id"] == "atlas" and r2["title"] and s["selected"] is None, [r["title"], r2["title"], s["selected"]])
    P.ok("view.mode", {"mode": "pov", "agent": "atlas"})
    r = P.ok("view.inspect-followed")
    P.ok("view.close-inspector")
    P.ok("view.exit-person")
    e = P.err("view.inspect-followed", code="refused")
    check("B20 view.inspect-followed opens the inspector on the participant the view follows", r["id"] == "atlas" and r["kind"] == "agent" and "follows nobody" in e["message"], [r["title"], e])
    opts = {k: [P.ok("view." + k, {"on": False}), P.ok("view." + k, {"on": True})] for k in ("labels", "secrets", "crt")}
    check("B21 view.labels, view.secrets and view.crt switch what SETTINGS switches", all(v[0][k] is False and v[1][k] is True for k, v in opts.items()), opts)
    s1, s2 = P.ok("view.layout", {"mode": "side"}), P.ok("view.split", {"percent": 60})
    s3, s4 = P.ok("view.layout", {"mode": "stack"}), P.ok("view.split", {"percent": 50})
    check("B22 view.layout and view.split set the layout and the size of the view",
          s1["layout"] == "side" and s2["splitX"] == "60.0%" and s3["layout"] == "stack" and s4["split"] == "50.0%", [s1, s2, s3, s4])
    tabs = page.evaluate("() => [...document.querySelectorAll('#tabs button')].map(b => b.dataset.tab)")
    seen = [P.ok("view.tab", {"tab": t})["tab"] for t in tabs]
    e = P.err("view.tab", {"tab": "nope"}, code="bad_args")
    check("B23 view.tab shows every tab of the panels; on a desktop the view is always shown",
          len(tabs) == 11 and set(tabs) == {"view", "log", "agents", "world", "data", "lab", "experiment", "inspect", "replay", "help", "settings"}
          and seen == ["log"] + tabs[1:] and "unknown tab" in e["message"], [tabs, seen])
    P.ok("view.tab", {"tab": "log"})

    # ---- log
    P.ok("run.step", {"n": 2})
    f = P.ok("log.filters")
    check("B24 log.filters lists a chip for every inhabitant and the world", [c["id"] for c in f["chips"]] == ["atlas", "vesper", "echo", "__world"] and f["hidden"] == [], f)
    f1 = P.ok("log.filter", {"agent": "atlas", "on": False})
    n_hidden = len(P.ok("log.lines", {"n": 900}))
    f2 = P.ok("log.filter", {"agent": "atlas", "on": True})
    n_all = len(P.ok("log.lines", {"n": 900}))
    e = P.err("log.filter", {"agent": "nope", "on": False}, code="bad_args")
    check("B25 log.filter hides and shows the lines of one chip", f1["hidden"] == ["atlas"] and f2["hidden"] == [] and 0 < n_hidden < n_all, [f1, n_hidden, n_all])
    o = [P.ok("log.prompts", {"on": True}), P.ok("log.prompts", {"on": False}), P.ok("log.rules", {"on": True}), P.ok("log.rules", {"on": False}),
         P.ok("log.auto", {"on": False}), P.ok("log.auto", {"on": True})]
    check("B26 log.prompts, log.rules and log.auto switch the options of the log bar",
          [x["showPrompts"] for x in o[:2]] == [True, False] and [x["showRules"] for x in o[2:4]] == [True, False] and [x["auto"] for x in o[4:]] == [False, True], o)
    lines = P.ok("log.lines", {"n": 5})
    d = P.ok("log.detail", {"tick": 1, "agent": "atlas"})
    e = P.err("log.detail", {"tick": 99, "agent": "atlas"}, code="refused")
    check("B27 log.lines lists the lines of the log; log.detail opens the decision of a tick",
          len(lines) == 5 and all(set(x) == {"agent", "kind", "text"} for x in lines) and d["agent"] == "atlas" and d["tick"] == 1 and d["controller"] == "bot"
          and d["opened"] is True and isinstance(d["detail"], str) and d["detail"], [lines[-1], {k: d[k] for k in ("tick", "agent", "controller", "opened")}])
    c = P.ok("log.clear")
    left = page.evaluate("() => [...document.getElementById('log').children].map(x => x.className + ' ' + x.textContent)")
    check("B28 log.clear empties the screen of the log (the line of the command itself is all that is left)",
          c["cleared"] is True and len(left) == 1 and "hn" in left[0] and "log.clear" in left[0], left)

    # ---- world
    spec = json.loads(P.ok("world.text")["text"])
    check("B29 world.text is the JSON of the editor", isinstance(spec, dict) and "meta" in spec and "rooms" in spec and "agents" in spec, list(spec)[:8])
    l = P.ok("world.lint")
    bad = P.ok("world.lint", {"spec": INVALID_WORLD})
    check("B30 world.lint validates the JSON of the editor, or a spec given", l["errors"] == 0 and bad["errors"] >= 1 and bad["findings"], [l["errors"], l["warnings"], bad["errors"]])
    o = P.ok("world.options")
    names = [x["name"] for x in o]
    check("B31 world.options lists the scenario settings of the editor", "history" in names and "affordanceMode" in names
          and all(x["name"].startswith(("clue:", "channel:", "param:", "memory.", "variant")) or x["name"] in ("history", "affordanceMode") for x in o), names)
    r = P.ok("world.option", {"name": "history", "value": "summary"})
    e1 = P.err("world.option", {"name": "nope", "value": 1}, code="bad_args")
    e2 = P.err("world.option", {"name": "history", "value": "nope"}, code="bad_args")
    check("B32 world.option changes one setting of the editor", r["name"] == "history" and r["value"] == "summary"
          and json.loads(P.ok("world.text")["text"])["meta"]["history"] == "summary", [r, e1, e2])
    b, d = P.ok("world.snapshot"), P.ok("world.default")
    check("B33 world.snapshot and world.default put a world in the editor without loading it", b["bytes"] > 100 and d["bytes"] > 100 and P.ok("run.status")["tick"] == 2, [b, d])
    small = {"meta": {"name": "Two rooms", "seed": 5, "spawn": "a"}, "rooms": [{"id": "a", "name": "A"}, {"id": "b", "name": "B"}],
             "doors": [{"id": "ab", "a": "a", "b": "b"}], "agents": [{"id": "ann", "name": "ANN", "room": "a"}, {"id": "bob", "name": "BOB", "room": "b"}]}
    o = P.ok("world.open", {"text": json.dumps(small), "name": "two.json"})
    t = P.ok("world.set-text", {"text": json.dumps(small)})
    l = P.ok("world.lint")
    w = P.ok("world.load")
    e = P.err("world.load", {"spec": {"meta": {"name": "Broken"}}}, code="failed")
    check("B34 world.open puts a file in the editor; world.load loads it; a world that cannot run is failed",
          o["bytes"] == len(json.dumps(small)) and t["bytes"] == o["bytes"] and "history" in t["options"] and l["errors"] == 0 and w["world"] == "Two rooms" and w["tick"] == 0 and w["agents"] == 2 and w["rooms"] == 2, [o, l, w, e])
    sv, gd = P.ok("world.save"), P.ok("world.guide")
    check("B35 world.save and world.guide return the text of their buttons", sv["filename"].endswith(".json") and sv["mime"] == "application/json"
          and "Two rooms" in sv["text"] and "=== CURRENT WORLD (JSON) ===" in gd["text"] and "=== TASK ===" in gd["text"], [sv["filename"], len(gd["text"])])
    s = P.ok("world.state", {"what": "all"})
    parts = {k: P.ok("world.state", {"what": k}) for k in ("meta", "rooms", "entities", "agents", "doors", "vars", "episodes")}
    room = P.ok("world.state", {"room": "a"})
    e1 = P.err("world.state", {"what": "nope"}, code="bad_args")
    e2 = P.err("world.state", {"room": "nope"}, code="refused")
    check("B36 world.state gives the true state, a part of it, or one room",
          s["meta"]["name"] == "Two rooms" and parts["agents"]["ann"]["room"] == "a" and parts["doors"]["ab"]["b"] == "b"
          and room["id"] == "a" and room["agents"] == ["ann"] and room["doors"][0]["id"] == "ab", [list(parts), room])
    ob = P.ok("world.observe", {"agent": "ann"})
    e = P.err("world.observe", {"agent": "nope"}, code="refused")
    check("B37 world.observe is what an inhabitant perceives, and what a model would receive",
          ob["agent"] == "ann" and ob["name"] == "ANN" and ob["tick"] == 0 and isinstance(ob["observation"], dict) and ob["as_sent"] is not None, list(ob["observation"])[:8])
    r = P.ok("world.patch", {"patch": {"op": "message", "to": "all", "text": "hello from the harness"}})
    ev = last_patch(page)
    check("B38 world.patch applies a patch live and records it as a patch event with by: harness",
          r["applied"] is not None and ev["by"] == "harness" and ev["patch"]["op"] == "message" and ev["patch"]["text"] == "hello from the harness", [r, ev])
    P.ok("world.patch", {"text": json.dumps([{"op": "set", "path": "vars.x", "value": 1}, {"op": "set", "path": "vars.y", "value": 2}])})
    v = P.ok("world.state", {"what": "vars"})
    e1 = P.err("world.patch", {"text": "{nope"}, code="bad_args")
    e2 = P.err("world.patch", {"patch": {}}, code="failed")
    check("B39 world.patch takes a list, or the JSON text of the patch box; a patch that is not JSON is bad_args, one the engine refuses is failed",
          v["x"] == 1 and v["y"] == 2 and "not valid JSON" in e1["message"] and "refused" in e2["message"], [v, e1, e2])

    # ---- agents
    P.ok("run.scenario", {"key": "house"})
    a = P.ok("agents.list")
    check("B40 agents.list describes every inhabitant",
          [x["id"] for x in a] == ["atlas", "vesper", "echo"] and all(set(x) == {"id", "name", "shape", "room", "roomName", "active", "canAuthor", "goal", "persona",
                                                                                    "controller", "model", "human", "actions", "notes", "knownRooms", "holding"} for x in a), a[0])
    g = P.ok("agents.get", {"id": "atlas"})
    e = P.err("agents.get", {"id": "nope"}, code="refused")
    check("B41 agents.get is one inhabitant; an unknown id is refused", g["id"] == "atlas" and g == a[0] and "nope" in e["message"], [g["name"], e])
    n = P.ok("agents.add", {"name": "PROBE", "shape": "box", "room": "foyer", "goal": "stand still"})
    sid = n["id"]
    e1 = P.err("agents.add", {"name": "X", "shape": "pyramid"}, code="bad_args")
    e2 = P.err("agents.add", {"name": "X", "room": "nope"}, code="refused")
    check("B42 agents.add adds an inhabitant in the room it is given", n["name"] == "PROBE" and n["room"] == "foyer" and n["roomName"] == "Prompt Foyer"
          and n["controller"]["type"] == "bot" and P.ok("agents.get", {"id": sid})["id"] == sid, [n, e1, e2])
    r1 = P.ok("agents.set", {"id": sid, "field": "name", "value": "RENAMED"})
    r2 = P.ok("agents.set", {"id": sid, "field": "controller.type", "value": "manual"})
    r3 = P.ok("agents.set", {"id": sid, "field": "controller.architectureLimits.frameSize", "value": 112})
    r4 = P.ok("agents.set", {"id": sid, "field": "controller.maxTokens", "value": 5})
    e1 = P.err("agents.set", {"id": sid, "field": "nope", "value": 1}, code="bad_args")
    e2 = P.err("agents.set", {"id": sid, "field": "name", "value": 5}, code="bad_args")
    check("B43 agents.set changes one field, as the box or the menu of the card does",
          r1["name"] == "RENAMED" and r2["controller"]["type"] == "manual" and r3["controller"]["architectureLimits"]["frameSize"] == 112
          and r4["controller"]["maxTokens"] == 5, [r1["name"], r2["controller"], r3["controller"]["architectureLimits"], r4["controller"]])
    c = P.ok("agents.controller", {"id": sid, "controller": {"type": "llm", "provider": "custom", "model": "ref-v1"}})
    e = P.err("agents.controller", {"id": sid, "controller": {"type": "wizard"}}, code="bad_args")
    check("B44 agents.controller replaces the whole controller", c["controller"] == {"type": "llm", "provider": "custom", "model": "ref-v1"}, c["controller"])
    p = P.ok("agents.pov", {"id": "atlas"})
    P.ok("view.exit-person")
    check("B45 agents.pov sees through the eyes of an inhabitant", p["id"] == "atlas" and p["pov"] == "atlas", p)
    P.ok("providers.set-url", {"provider": "custom", "baseUrl": base})
    t = P.ok("agents.test", {"id": sid})
    e = P.err("agents.test", {"id": "atlas"}, code="refused")
    check("B46 agents.test makes one small call to the provider of the inhabitant; a local provider needs no permission",
          t["ok"] is True and t["provider"] == "custom" and t["model"] == "ref-v1" and isinstance(t["text"], str) and "the controller of atlas is not an LLM" in e["message"], t)
    st = P.ok("agents.stats")
    check("B47 agents.stats is the line of each card", [x["id"] for x in st] == ["atlas", "vesper", "echo", sid]
          and all(set(x) == {"id", "name", "room", "actions", "notes", "knownRooms"} for x in st), st)
    e = P.err("agents.remove", {"id": sid}, code="blocked_by_dialog")
    check("B48 agents.remove without proceed is blocked_by_dialog and names the confirmation; no native dialog opened",
          e["dialogs"][0]["kind"] == "confirm" and "RENAMED" in e["dialogs"][0]["message"] and P.ok("agents.get", {"id": sid})["id"] == sid and dialogs == [], e)
    r = P.ok("agents.remove", {"id": sid, "proceed": True})
    e = P.err("agents.get", {"id": sid}, code="refused")
    check("B49 agents.remove with proceed removes the inhabitant", r["removed"] == sid and r["name"] == "RENAMED" and dialogs == [], r)

    # ---- providers and tapes
    pl = P.ok("providers.list")
    check("B50 providers.list gives the base URL, whether it is a remote service and whether a key is set, never the key",
          all(set(x) == {"key", "label", "kind", "baseUrl", "remote", "hasKey"} for x in pl) and any(x["key"] == "openrouter" and x["remote"] is True for x in pl)
          and any(x["key"] == "custom" and x["remote"] is False and x["baseUrl"] == base for x in pl), pl)
    e = P.err("providers.set-url", {"provider": "nope", "baseUrl": "x"}, code="bad_args")
    cat = P.ok("providers.models", {"provider": "custom"})
    c2 = P.ok("providers.catalog")
    e2 = P.err("providers.models", {"provider": "nope"}, code="bad_args")
    check("B51 providers.models fetches the catalog of a provider (one GET, no model call); providers.catalog is the last one",
          cat["provider"] == "custom" and cat["count"] >= 1 and c2["at"] == cat["at"] and c2["models"] == cat["models"], [cat["count"], cat["models"][:2]])
    pf = P.ok("providers.preflight")
    check("B52 providers.preflight is what is checked before a run", set(pf) == {"warnings", "comparability", "refusals", "ceilings", "manifest", "manifestHash"}, pf)
    tg, te = P.ok("tape.get"), P.ok("tape.embedded")
    check("B53 tape.get and tape.embedded describe the tape loaded and the ones embedded", tg["entries"] == [] and len(te) >= 1
          and all(set(x) == {"key", "label", "entries"} for x in te), [tg, te[:2]])
    text = "\n".join(json.dumps({"tick": t, "agent": a, "decision": {"think": "from the tape", "action": {"do": "wait"}}}) for t in (1, 2) for a in ("atlas", "vesper", "echo"))
    P.ok("tape.load", {"text": text})
    entries = P.ok("tape.get")["entries"]
    check("B54 tape.load loads a tape of decisions in JSONL", len(entries) == 6 and all("decision" in x for x in entries), entries[:2])
    k = te[0]["key"]
    r = P.ok("tape.load-embedded", {"key": k})
    e = P.err("tape.load-embedded", {"key": "nope"}, code="refused")
    ctrls = [x["controller"] for x in P.ok("agents.list")]
    check("B55 tape.load-embedded loads an embedded tape and gives every inhabitant to it",
          r["key"] == k and r["entries"] == te[0]["entries"] and all(c["type"] != "bot" for c in ctrls), [r, ctrls[0]])
    r = P.ok("tape.clear")
    check("B56 tape.clear empties the tape", P.ok("tape.get")["entries"] == [] and r["note"] == "no tape loaded", r)

    # ---- data
    sm = P.ok("data.summary")
    check("B57 data.summary is the numbers the DATA pane prints",
          set(sm) == {"run", "world", "seed", "tick", "events", "decisions", "observations", "llm_calls", "tokens_in", "tokens_out", "rule_errors",
                      "memory_operations", "rules_fired", "cost", "agents", "forecasts"} and len(sm["agents"]) == 3, sm)
    files = {k: P.ok("data.export", {"kind": k}) for k in ("bundle", "halrun", "sql", "events", "decisions", "obs", "llm")}
    e = P.err("data.export", {"kind": "nope"}, code="refused")
    check("B58 data.export returns the file of every export button of the DATA pane, and downloads nothing",
          all(set(f) == {"name", "type", "text"} and f["text"] for f in files.values()) and json.loads(files["halrun"]["text"])["format"] == "house-at-the-limit/halrun@1"
          and files["decisions"]["name"].endswith(".csv") and "tick" in files["decisions"]["text"].splitlines()[0] and "agent" in files["decisions"]["text"].splitlines()[0]
          and files["events"]["name"].endswith(".jsonl") and downloads == [], {k: [f["name"], f["type"], len(f["text"])] for k, f in files.items()})

    P.err("run.resume", code="refused")
    P.err("run.discard-resume", code="refused")
    done, missing = P.all_called({"run", "view", "log", "world", "agents", "providers", "tape", "data"})
    check("B59 every command of the panes run, view, log, world, agents, providers, tape and data answered", done, missing)
    ctx.close()


# =====================================================================================================
# C — EXPERIMENT with the reference model, INSPECT, REPLAY
# =====================================================================================================
def section_c(browser, base, pw=None):
    routes = Routes()
    ctx, P = open_page(browser, routes=routes.handle)
    page = P.page
    ig = P.ok("inspect.get")
    e = P.err("inspect.select", {"a": 1}, code="refused")
    rs = P.ok("replay.state")
    check("C1 before any call INSPECT is empty and the REPLAY pane has not been rendered",
          ig == {"calls": 0, "a": None, "b": None, "diffs": []} and "INSPECT pane is empty" in e["message"]
          and rs["tick"] is None and rs["last"] == 0 and rs["verification"] is None and rs["playing"] is False and rs["view3d"] is False, [ig, e, rs])

    P.ok("providers.set-url", {"provider": "custom", "baseUrl": base})
    f = P.ok("experiment.form")
    fields = ["provider", "model", "base", "role", "subjProvider", "subjModel", "description", "measures", "outputMode", "maxTokens",
              "temperature", "reasoningMode", "reasoningEffort", "timeout", "pin"]
    check("C2 experiment.form is the form of the EXPERIMENT tab, and holds no key",
          set(f) == {"form", "provider"} and set(f["form"]) == set(fields) and f["provider"]["key"] == f["form"]["provider"] and f["provider"]["hasKey"] is False
          and not any("key" in k.lower() for k in f["form"]), f)
    for field, value in (("provider", "custom"), ("model", "ref-v1"), ("base", "new"), ("role", "subject"),
                         ("description", "A small house with two inhabitants and a hidden number"), ("measures", "how often ADA speaks"),
                         ("outputMode", "text_json"), ("reasoningMode", "default"), ("timeout", 60)):
        P.ok("experiment.set", {"field": field, "value": value})
    e1 = P.err("experiment.set", {"field": "key", "value": "sk-abcdefghijklmnopqrstuvwx"}, code="bad_args")
    e2 = P.err("experiment.set", {"field": "role", "value": "wizard"}, code="bad_args")
    e3 = P.err("experiment.set", {"field": "provider", "value": "mock_tape"}, code="bad_args")
    f2 = P.ok("experiment.form")["form"]
    check("C3 experiment.set changes the fields of the form; the key is not one of them",
          f2["model"] == "ref-v1" and f2["description"].startswith("A small house") and f2["measures"] == "how often ADA speaks" and f2["timeout"] == 60
          and "unknown field: key" in e1["message"], [f2, e1, e2, e3])
    cat = P.ok("experiment.models")
    check("C4 experiment.models fetches the catalog of the provider of the form (one GET, no model call)",
          cat["provider"] == "custom" and cat["count"] >= 1 and not any(x["designer"] for x in routes.requests), cat)
    e1 = P.err("experiment.load", code="refused")
    e2 = P.err("experiment.fix", code="refused")
    check("C5 nothing is loaded and nothing is fixed before the model is asked", "ask the model first" in e1["message"] and "no answer of the model" in e2["message"], [e1, e2])
    before = P.ok("harness.status")["world"]
    r = P.ok("experiment.ask")
    after = P.ok("harness.status")["world"]
    check("C6 experiment.ask makes one call to the chosen model, and loads nothing",
          r["error"] == "" and r["hasDraft"] is True and r["call"] is not None and r["rawLength"] > 100 and len([x for x in routes.requests if x["designer"]]) == 1
          and after["name"] == before["name"] and after["runId"] == before["runId"], [r["call"], before["name"], after["name"]])
    res, raw = P.ok("experiment.result"), P.ok("experiment.raw")
    check("C7 experiment.result summarizes the answer; experiment.raw is the raw answer",
          res["summary"] and res["hasDraft"] is True and res["error"] == "" and json.loads(raw["text"])["meta"]["name"] == "The reference experiment", [res["summary"], res["notes"]])
    r = P.ok("experiment.edit")
    txt = json.loads(P.ok("world.text")["text"])
    check("C8 experiment.edit puts the world of the model in the editor of the WORLD tab, without loading it",
          r["tab"] == "world" and txt["meta"]["name"] == "The reference experiment" and P.ok("run.status")["world"] == "The House at the Limit", r)
    routes.answer = INVALID_WORLD
    r = P.ok("experiment.ask")
    check("C9 an invalid answer shows the validation error, and loads nothing",
          r["error"] != "" and r["hasDraft"] is False and P.ok("run.status")["world"] == "The House at the Limit", r["error"])
    routes.answer = None
    r = P.ok("experiment.fix")
    check("C10 experiment.fix sends the refused answer and the reason back: the model returns a valid world",
          r["error"] == "" and r["hasDraft"] is True and len([x for x in routes.requests if x["designer"]]) == 3, r["error"])
    r = P.ok("experiment.load")
    pp = P.ok("experiment.participants")
    check("C11 experiment.load loads the world the model returned; experiment.participants says who controls each inhabitant",
          r["world"] == "The reference experiment" and r["tick"] == 0 and [x["id"] for x in pp] == ["ada", "bob"]
          and all(set(x) == {"id", "name", "active", "type", "provider", "model", "human", "room", "actions", "waiting", "thinking"} for x in pp), [r, pp])
    r1 = P.ok("experiment.participant", {"id": "ada", "type": "llm", "provider": "custom", "model": "ref-v1"})
    r2 = P.ok("experiment.participant", {"id": "bob", "type": "bot"})
    r3 = P.ok("experiment.participant", {"id": "ada", "type": "manual"})
    P.ok("experiment.participant", {"id": "ada", "type": "llm", "provider": "custom", "model": "ref-v1"})
    e1 = P.err("experiment.participant", {"id": "nope", "type": "bot"}, code="refused")
    e2 = P.err("experiment.participant", {"id": "ada"}, code="bad_args")
    e3 = P.err("experiment.participant", {"id": "ada", "type": "wizard"}, code="bad_args")
    check("C12 experiment.participant gives an inhabitant to an LLM, to a bot, to a person",
          r1["type"] == "llm" and r1["provider"] == "custom" and r1["model"] == "ref-v1" and r2["type"] == "bot" and r2["provider"] is None and r3["type"] == "manual", [r1, r2, r3, e1, e2, e3])
    r = P.ok("experiment.follow", {"id": "ada"})
    P.ok("view.exit-person")
    check("C13 experiment.follow watches an inhabitant in third person", r["id"] == "ada" and r["pov"] == "ada" and r["mode"] == "third", r)
    P.ok("experiment.say", {"text": "the harness says hello", "to": "all"})
    ev = last_patch(page)
    P.ok("experiment.set-var", {"path": "vars.hidden", "value": "7"})
    P.ok("experiment.patch", {"patch": {"op": "set", "path": "vars.extra", "value": True}})
    v = P.ok("world.state", {"what": "vars"})
    e1 = P.err("experiment.set-var", {"path": "meta.name", "value": "x"}, code="bad_args")
    e2 = P.err("experiment.say", {"text": "  "}, code="bad_args")
    e3 = P.err("experiment.say", {"text": "x", "to": "nope"}, code="bad_args")
    check("C14 experiment.say, experiment.set-var and experiment.patch change the world of the run, and are recorded as patches with by: harness",
          ev["by"] == "harness" and ev["patch"]["op"] == "message" and ev["patch"]["text"] == "the harness says hello" and v["hidden"] == 7 and v["extra"] is True, [ev, v, e1, e2, e3])
    step = P.ok("run.step", {"n": 2})
    feed = P.ok("experiment.feed", {"n": 50})
    calls = [x for x in feed["items"] if x["kind"] == "call"]
    check("C15 experiment.feed lists the calls of the models, newest first",
          step["ticks_done"] == 2 and len(calls) == 2 and calls[0]["tick"] == 2 and calls[1]["tick"] == 1
          and all(x["agent"] == "ada" and x["model"] == "ref-v1" and x["status"] for x in calls) and feed["items"][0]["key"] == calls[0]["key"], feed["items"][:3])
    d = P.ok("experiment.call", {"id": calls[0]["id"]})
    o1 = P.ok("experiment.open", {"key": calls[0]["key"]})
    o2 = P.ok("experiment.open", {"key": calls[0]["key"], "open": False})
    e1 = P.err("experiment.open", {"key": "c999999"}, code="refused")
    e2 = P.err("experiment.call", {"id": 999999}, code="refused")
    check("C16 experiment.call is what a row of the feed opens on; experiment.open opens and closes the row",
          d["id"] == calls[0]["id"] and d["system_prompt"] and d["raw_response"] and d["decision"]["action"] and d["result"]["status"]
          and o1["open"] is True and o1["detail"]["id"] == calls[0]["id"] and o2["open"] is False, [d["decision"], d["result"], o1["open"], o2["open"]])
    m = P.ok("experiment.measures")
    check("C17 experiment.measures lists the measures and the truth with their value now",
          len(m["declared"]) == 3 and len(m["truthDeclared"]) == 1 and len(m["metrics"]) >= 1 and len(m["truth"]) == 1, m)

    # ---- INSPECT
    ids = page.evaluate("() => window.HAL_APP.E.log.llm.map(c => c.id)")
    ig = P.ok("inspect.get")
    s = P.ok("inspect.select", {"a": ids[0], "b": ids[-1]})
    p = P.ok("inspect.pair")
    e1 = P.err("inspect.select", {"a": 999999}, code="refused")
    e2 = P.err("inspect.select", {}, code="bad_args")
    check("C18 INSPECT compares two calls: inspect.get, inspect.select, inspect.pair",
          ig["calls"] == len(ids) == 2 and ig["a"]["id"] == ids[0] and ig["b"]["id"] == ids[-1] and len(ig["diffs"]) == 5
          and all(set(x) == {"block", "chars_a", "chars_b", "differing", "lines"} for x in ig["diffs"]) and s["a"] == ids[0] and s["b"] == ids[-1]
          and p["a"] == ids[0] and p["b"] == ids[0] and p["calls"] == 2, [ig["calls"], s, p, e1, e2])

    # ---- REPLAY
    P.ok("view.tab", {"tab": "replay"})
    rs = P.ok("replay.state")
    g = P.ok("replay.goto", {"tick": 1})
    f, n, p, l = P.ok("replay.first"), P.ok("replay.next"), P.ok("replay.prev"), P.ok("replay.last")
    e = P.err("replay.goto", {"tick": 99}, code="refused")
    check("C19 replay.goto, first, next, prev and last move on the timeline; a tick outside it is refused",
          rs["tick"] == rs["last"] == 2 and g["tick"] == 1 and f["tick"] == 0 and n["tick"] == 1 and p["tick"] == 0 and l["tick"] == 2
          and "timeline runs from 0 to 2" in e["message"], [rs, g, f, n, p, l, e])
    v = P.ok("replay.verify")
    check("C20 replay.verify rebuilds the state at the tick shown and compares its hash with the one recorded", v["tick"] == 2 and v["match"] is True and v["expected"] == v["got"], v)
    v3, v4 = P.ok("replay.view3d", {"on": True}), P.ok("replay.view3d", {"on": False})
    check("C21 replay.view3d shows the rebuilt state in the 3D view, and gives the view back to the live world", v3["view3d"] is True and v4["view3d"] is False, [v3, v4])
    d = P.ok("replay.decision", {"tick": 1, "agent": "ada"})
    e = P.err("replay.decision", {"tick": 1, "agent": "nope"}, code="refused")
    check("C22 replay.decision is what the raw toggle of a decision row reveals", d["agent"] == "ada" and d["decisions"] and "do" in d["decisions"][0]["raw"], d)
    P.ok("replay.first")
    pl = P.ok("replay.play", {"on": True})
    page.wait_for_function("() => !window.HAL_APP.st.rpTimer", timeout=15000)
    pl2 = P.ok("replay.play", {"on": False})
    check("C23 replay.play plays the timeline from the tick shown and stops by itself at the last tick", pl["playing"] is True and pl2["playing"] is False and pl2["tick"] == 2, [pl, pl2])

    P.ok("run.scenario", {"key": "house"})
    P.ok("lab.house-protocol", {"key": "names"})
    P.ok("lab.house-variant", {"variant": ""})
    P.ok("lab.house-trigger", {"trigger": "manual"})
    P.ok("lab.house-ticks", {"ticks": 2})
    P.ok("lab.house-role", {"role": "atlas", "agent": "atlas"})
    m = P.ok("lab.house-mount")
    e = P.err("replay.episode", {"id": m["episode"]}, code="refused")
    P.ok("lab.episode-start", {"episode": m["episode"]})
    P.ok("run.step", {"n": 2})
    ep = P.ok("replay.episode", {"id": m["episode"]})
    e2 = P.err("replay.episode", {"id": "nope"}, code="refused")
    check("C24 replay.episode jumps to the tick where an episode started; an episode that has not started has no tick to jump to",
          "has not started" in e["message"] and ep["tick"] == 1 and "no episode nope" in e2["message"], [e, ep, e2])
    before = P.ok("run.status")
    fk = P.ok("replay.fork", {"tick": 1})
    after = P.ok("run.status")
    check("C25 replay.fork replaces the live run with a child forked at a tick",
          fk["forked"] is True and fk["tick"] == 1 and before["tick"] == 2 and after["tick"] == 1 and after["runId"] != before["runId"], [fk, before, after])
    done, missing = P.all_called({"experiment", "inspect", "replay"})
    check("C26 every command of EXPERIMENT, INSPECT and REPLAY answered", done, missing)
    ctx.close()


# =====================================================================================================
# D — LAB
# =====================================================================================================
def section_d(browser, base, pw=None):
    ctx, P = open_page(browser)
    page = P.page
    f = P.ok("lab.form")
    check("D1 lab.form gives the value of every field of the LAB pane and the choices of every selector",
          {"labAgent", "labVA", "labVB", "labTicks", "labReplicas", "labMxModels", "labMxVariants", "labMxArchs", "labMxSeeds", "labMxTicks", "labMxBudget",
           "labMxControl", "labMxKeepPkgs", "labEvalRule", "hProto", "hVar", "hAnchor", "hTrig", "hAt", "hTicks", "hArmProto", "hArmVar", "hArmTicks"} <= set(f["values"])
          and isinstance(f["values"].get("roles"), dict) and len(f["options"]["hProto"]) >= 40 and f["values"]["labAgent"] == "atlas", f["values"])
    P.ok("lab.agent", {"agent": "vesper"})
    P.ok("lab.variant-a", {"variant": ""})
    P.ok("lab.variant-b", {"variant": ""})
    P.ok("lab.ticks", {"ticks": 3})
    cmp_ = P.ok("lab.compare")
    ex = P.ok("lab.export-metrics")
    res = P.ok("lab.results")
    check("D2 COMPARE VARIANTS runs both conditions off-screen with the local bot and compares their metrics; the live world is not touched",
          cmp_["ticks"] == 3 and len(cmp_["runs"]) == 2 and all(x["metrics"] for x in cmp_["runs"]) and cmp_["seed"] == 20261125
          and ex["name"].startswith("metrics_run_") and json.loads(ex["text"])["format"] == "house-at-the-limit/metrics@1"
          and res["compare"] is not None and P.ok("run.status")["tick"] == 0, [cmp_["runs"][0]["variant"], ex["name"], res["compare"] is not None])
    P.ok("lab.replicas", {"n": 2})
    rep = P.ok("lab.replicate")
    check("D3 RUN REPLICAS runs copies of the world with paired seeds",
          rep["ticks"] == 3 and len(rep["runs"]) == 2 and rep["runs"][0]["seed"] == 20261125 and rep["runs"][0]["seed"] != rep["runs"][1]["seed"]
          and all(x["decisions"] == 9 and x["llm_calls"] == 0 and x["tick"] == 3 for x in rep["runs"]),
          [(x["replica"], x["seed"], x["tick"], x["decisions"]) for x in rep["runs"]])
    for name, args in (("matrix.models", {"models": ""}), ("matrix.variants", {"variants": ""}), ("matrix.architectures", {"architectures": ""}), ("matrix.seeds", {"seeds": 1}),
                       ("matrix.ticks", {"ticks": 2}), ("matrix.budget", {"usd": 0}), ("matrix.control", {"variant": ""}), ("matrix.keep-packages", {"on": True})):
        P.ok(name, args)
    mx = P.ok("matrix.run")
    j, c, pk = P.ok("matrix.export-jsonl"), P.ok("matrix.export-csv"), P.ok("matrix.export-pack")
    check("D4 the EXPERIMENT MATRIX runs the combinations and exports JSONL, CSV and packages",
          len(mx["runs"]) == 1 and mx["runs"][0]["tick"] == 2 and mx["runs"][0]["decisions"] == 6 and mx["runs"][0]["llm_calls"] == 0
          and j["name"].endswith(".jsonl") and c["name"].endswith(".csv") and json.loads(pk["text"])["format"] == "house-at-the-limit/matrix-pack@1",
          [mx["runs"][0], j["name"], c["name"], pk["name"]])
    pilot = P.ok("lab.p8-pilot")
    fork = P.ok("lab.p8-fork")
    pe = P.ok("lab.p8-export")
    check("D5 the P8 pilot runs every calibration pair on its embedded tape, and the fork pair with its verification",
          [x["protocol"] for x in pilot] == ["p8_1", "p8_2", "p8_3", "p9_1"] and all(set(x) == {"protocol", "label", "metric", "control", "threat", "delta_sb"} for x in pilot) and fork["fork_tick"] == 6
          and fork["verify"]["match"] is True and json.loads(pe["text"])["format"] == "house-at-the-limit/p8pilot@1", [pilot[0], fork["verify"], pe["name"]])
    pkg = P.ok("data.export", {"kind": "halrun"})["text"]
    ld = P.ok("lab.eval-load", {"text": pkg})
    rule = P.ok("lab.eval-rule", {"text": json.dumps({"id": "probe", "kind": "expr", "expr": "vars.score"})})
    ev = P.ok("lab.eval-run")
    ee = P.ok("lab.eval-export")
    er = P.ok("lab.eval-replay")
    eu = P.ok("lab.eval-resume")
    e = P.err("lab.eval-load", {"text": "not a package"})
    check("D6 the POST-RUN EVALUATION loads a run package, applies the custom rules, exports the report, opens it in REPLAY and resumes it",
          ld["format"] == "house-at-the-limit/halrun@1" and ld["final_tick"] == 6 and rule["rule"] == "probe" and rule["rules"] == 1
          and ev["format"] == "house-at-the-limit/evaluation@1" and ev["integrity"]["manifest_hash_ok"] is True
          and ev["integrity"]["state_hashes_ok"] == ev["integrity"]["state_hashes_checked"]
          and json.loads(ee["text"])["format"] == "house-at-the-limit/evaluation@1" and er["tab"] == "replay" and er["manifest_ok"] is True and er["issues"] == []
          and eu["tick"] == 6 and eu["manifest_ok"] is True, [ld, rule, ev["integrity"], er, eu, e])

    # ---- house mode
    P.ok("run.scenario", {"key": "house"})
    P.ok("lab.house-protocol", {"key": "names"})
    f = P.ok("lab.form")
    P.ok("lab.house-variant", {"variant": ""})
    P.ok("lab.house-anchor", {"room": "workshop"})
    P.ok("lab.house-trigger", {"trigger": "manual"})
    P.ok("lab.house-at", {"tick": 1})
    P.ok("lab.house-ticks", {"ticks": 3})
    P.ok("lab.house-role", {"role": "atlas", "agent": "atlas"})
    m = P.ok("lab.house-mount")
    e1 = P.err("lab.episode-start", {"episode": "nope"}, code="refused")
    P.ok("lab.episode-view", {"episode": m["episode"]})
    P.ok("lab.episode-hide", {"episode": m["episode"]})
    P.ok("lab.episode-start", {"episode": m["episode"]})
    P.ok("run.step", {"n": 1})
    active = page.evaluate("([id]) => window.HAL_APP.E.w.episodes[id].status", [m["episode"]])
    P.ok("lab.episode-close", {"episode": m["episode"]})
    P.ok("run.step", {"n": 1})
    closed = page.evaluate("([id]) => window.HAL_APP.E.w.episodes[id].status", [m["episode"]])
    check("D7 MOUNT A PROTOCOL mounts an episode in the live world; VIEW, HIDE, START and CLOSE do what their buttons do",
          f["values"]["hProto"] == "names" and m["episode"] == "e1" and m["status"] == "armed" and m["ticks"] == 3 and m["roles"] == {"atlas": "atlas"}
          and m["trigger"] == {"manual": True} and active == "active" and closed == "closed", [m, active, closed, e1])
    ck = P.ok("lab.house-checkpoint")
    P.ok("lab.arm-protocol", {"key": "levers"})
    P.ok("lab.arm-variant", {"variant": ""})
    P.ok("lab.arm-ticks", {"ticks": 3})
    add = P.ok("lab.arm-add")
    run = P.ok("lab.arm-run")
    ae = P.ok("lab.arm-export")
    cl = P.ok("lab.arm-clear")
    check("D8 BRANCHES FROM A CHECKPOINT keeps the state of the live world, runs every arm from it and exports the result",
          ck["tick"] == 2 and ck["episodes"] == 1 and add["arms"] == ["P1.2 · base"] and run["format"] == "house-at-the-limit/house-arms@1" and run["checkpoint_tick"] == 2
          and len(run["runs"]) == 1 and run["runs"][0]["tick"] == 5 and run["runs"][0]["llm_calls"] == 0
          and json.loads(ae["text"])["format"] == "house-at-the-limit/house-arms@1" and cl["arms"] == [] and P.ok("run.status")["tick"] == 2, [ck, add, run["runs"][0]["arm"], ae["name"], cl])
    P.ok("lab.house-protocol", {"key": "p1_4"})
    cond = P.ok("lab.house-condition")
    check("D9 LOAD HOUSE WITH THIS CONDITION reloads the house at tick 0 with the whole-run condition and mounts its companion episode",
          cond["world"] == "The House at the Limit" and cond["tick"] == 0 and "P1.4" in cond["condition"] and cond["episode"] == "e1", cond)
    done, missing = P.all_called({"lab", "matrix"})
    check("D10 every command of the LAB pane and of the matrix answered", done, missing)
    ctx.close()


# =====================================================================================================
# E — the open house
# =====================================================================================================
def section_e(browser, base, pw=None):
    ctx, P = open_page(browser)
    page = P.page
    strip = lambda: page.evaluate(STRIP_JS)
    kinds = lambda items: [(x["kind"], x["detail"]) for x in items]
    agent = lambda st, i: [a for a in st["agents"] if a["id"] == i][0]
    running = lambda: page.wait_for_function("() => window.HAL_APP.sim.running", timeout=15000)

    # ---- what the user does is told to the harness
    P.ok("harness.attach", {"who": "suite"})
    page.click("#btnStep"); P.idle()
    page.keyboard.press("n"); P.idle()
    page.focus("#selSpeed"); page.keyboard.press("ArrowUp"); page.keyboard.press("ArrowDown")
    st = P.ok("harness.status")
    acts = P.ok("harness.user-actions", {"n": 4})
    log_text = page.evaluate("() => document.getElementById('log').textContent")
    check("E1 the actions of the user are told to the harness: a click on STEP, the key n, the speed selector",
          kinds(st["user"]) == [("click", "#btnStep"), ("key", "n"), ("change", "#selSpeed=150"), ("change", "#selSpeed=600")] and st["world"]["tick"] == 2
          and kinds(acts) == kinds(st["user"]) and [a["seq"] for a in acts] == [1, 2, 3, 4]
          and all(x in log_text for x in ("◆ you · click #btnStep", "◆ you · key n", "◆ you · change #selSpeed=150", "◆ you · change #selSpeed=600"))
          and P.ok("harness.status")["user"] == [], [st["user"], acts, log_text[-160:]])
    P.ok("harness.input", {"kind": "click"})
    page.click("#btnStep"); P.idle()
    st = P.ok("harness.status")
    check("E2 real input the harness declared (harness.input) is not the user's: the tick advances, and the user did nothing",
          st["world"]["tick"] == 3 and st["user"] == [], [st["world"], st["user"]])
    P.ok("harness.input", {"kind": "click"})
    page.click("#btnPlay"); running()
    s1 = P.ok("harness.status")
    page.wait_for_function("() => window.HAL_APP.E.w.meta.tick >= 4", timeout=15000)
    P.ok("harness.input", {"kind": "click"})
    page.click("#btnPlay"); P.idle()
    s2 = P.ok("harness.status")
    check("E3 RUN/PAUSE that the harness presses for real runs and pauses, and does not hold the house",
          s1["world"]["running"] is True and s1["harness"]["held"] is False and s2["world"]["running"] is False and s2["harness"]["held"] is False
          and s2["world"]["tick"] >= 4 and s1["user"] == [] and s2["user"] == [], [s1["harness"], s2["harness"], s2["world"]])

    # ---- what the user does right after the input of the harness is theirs
    tick = s2["world"]["tick"]
    P.ok("harness.input", {"kind": "key"})
    page.keyboard.press("n"); P.idle()
    page.keyboard.press("n"); P.idle()
    page.focus("#selSpeed"); page.keyboard.press("ArrowUp"); page.keyboard.press("ArrowDown")
    st = P.ok("harness.status")
    check("E4 what the user does right after the input of the harness is theirs: the next key press, and the menu they change",
          st["world"]["tick"] == tick + 2 and kinds(st["user"]) == [("key", "n"), ("change", "#selSpeed=150"), ("change", "#selSpeed=600")], [st["world"], st["user"]])

    # ---- a menu the harness changes with a key is its own; what the user changes right after it is theirs
    page.focus("#selSpeed")
    P.ok("harness.input", {"kind": "key"})
    page.keyboard.press("ArrowUp")            # 0.6 s -> 0.15 s, the harness's
    u1 = P.ok("harness.status")["user"]
    page.keyboard.press("ArrowDown")          # 0.15 s -> 0.6 s, the user's
    u2 = P.ok("harness.status")["user"]
    check("E5 a menu the harness changes with a key is not the user's; the change the user makes right after it is theirs",
          u1 == [] and kinds(u2) == [("change", "#selSpeed=600")], [u1, u2])

    # ---- a button the harness presses with the keyboard is its own: the click the key press makes is not the user's
    page.focus("#btnStep")
    tick = P.ok("run.status")["tick"]
    P.ok("harness.input", {"kind": "key"})
    page.keyboard.press("Enter"); P.idle()
    s1 = P.ok("harness.status")
    page.focus("#btnPlay")
    P.ok("run.start"); running()
    P.ok("harness.input", {"kind": "key"})
    page.keyboard.press("Enter"); P.idle()
    s2 = P.ok("harness.status")
    check("E5b a button the harness presses with the keyboard (Enter) is its own: the click the key press makes is not the user's, and a PAUSE it presses holds nothing",
          s1["world"]["tick"] == tick + 1 and s1["user"] == [] and s2["world"]["running"] is False and s2["harness"]["held"] is False and s2["user"] == [],
          [s1["world"], s1["user"], s2["harness"], s2["user"]])

    # ---- the user holds the house
    P.ok("run.start"); running()
    page.click("#btnPlay"); P.idle()
    s = P.ok("harness.status")
    e = P.err("run.step", {"n": 1}, code="held_by_user")
    check("E6 the pause of the user stops the run and holds the harness to reading",
          s["harness"]["held"] is True and s["harness"]["heldBy"] == "user" and s["harness"]["heldReason"] == "the user paused the run" and s["world"]["running"] is False
          and kinds(s["user"]) == [("click", "#btnPlay")] and "the harness may only read" in e["message"], [s["harness"], s["user"], e])
    page.click("#btnPlay"); running()
    s = P.ok("harness.status")
    check("E7 the user runs it again: the hold is lifted", s["harness"]["held"] is False and s["harness"]["heldBy"] is None and s["world"]["running"] is True, [s["harness"], s["world"]])
    P.ok("run.pause"); P.idle()

    P.ok("run.start"); running()
    page.click("#hbHold")
    s = P.ok("harness.status")
    bar = strip()
    writes = (("run.step", {"n": 1}), ("run.pause", {}), ("run.toggle", {}), ("view.tab", {"tab": "agents"}),
              ("world.patch", {"patch": {"op": "set", "path": "vars.x", "value": 1}}), ("human.spawn", {}), ("agents.add", {}),
              ("harness.eval", {"code": "1 + 1"}), ("harness.hold", {}), ("harness.release", {}))
    refused = [P.err(n, a, code="held_by_user") for n, a in writes]
    reads = [P.ok(n, a) for n, a in (("run.status", {}), ("harness.status", {}), ("harness.commands", {}), ("world.state", {"what": "vars"}),
                                     ("log.lines", {"n": 2}), ("manual.queue", {}))]
    check("E8 STOP & HOLD in the strip stops the simulation and holds the harness to reading: every command that changes something is refused with held_by_user, the reads answer",
          s["harness"]["held"] is True and s["harness"]["heldBy"] == "user" and s["harness"]["heldReason"] == "the user stopped the simulation" and s["world"]["running"] is False
          and bar["hold"]["text"] == "RELEASE" and "HELD (the user stopped the simulation)" in bar["who"]
          and all("hold" in x["message"] for x in refused) and len(reads) == 6, [s["harness"], bar["text"], [x["message"] for x in refused]])
    tick = P.ok("run.status")["tick"]
    page.click("#btnStep"); P.idle()
    s = P.ok("harness.status")
    check("E9 while the house is held the user still acts: STEP advances a tick, and the hold stays", s["world"]["tick"] == tick + 1 and s["harness"]["held"] is True, [s["world"], s["harness"]])
    page.click("#hbHold")
    s = P.ok("harness.status")
    check("E10 RELEASE in the strip lifts the hold: the harness drives the house again",
          s["harness"]["held"] is False and s["harness"]["heldBy"] is None and P.ok("run.step", {"n": 1})["ticks_done"] == 1, s["harness"])

    # ---- TAKE OVER: the user answers for an inhabitant
    page.focus("#hbTake"); page.keyboard.press("ArrowDown")
    mine = P.ok("human.list")
    s = P.ok("harness.status")
    bar = strip()
    check("E11 TAKE OVER in the strip gives an inhabitant to the user: the user answers for it from the next tick",
          [m["id"] for m in mine] == ["atlas"] and mine[0]["spawned"] is False and mine[0]["previous"]["type"] == "bot" and mine[0]["waiting"] is False
          and agent(s, "atlas")["controller"] == "manual" and agent(s, "atlas")["human"] is True and [a["human"] for a in s["agents"]] == [True, False, False]
          and kinds(s["user"]) == [("change", "#hbTake=atlas")] and "YOU: ATLAS" in bar["mine"] and "GIVE BACK" in bar["mine"] and "REMOVE ME" not in bar["mine"],
          [mine, s["agents"], s["user"], bar["mine"]])
    r = P.ok("run.step", {"n": 1})
    cur = P.ok("manual.current")
    q = P.ok("manual.queue")
    check("E12 the tick waits for the character of the user: run.step stops with waiting_for_answer, and the dialog is the user's",
          r["why"] == "waiting_for_answer" and r["ticks_done"] == 0 and r["busy"] is True and r["waiting"] == [{"agent": "atlas", "name": "ATLAS", "tick": r["tick"], "human": True}]
          and cur["agent"] == "atlas" and cur["human"] is True and cur["tick"] == r["tick"] and "look" in cur["chips"] and q == r["waiting"], [r, cur["chips"]])
    refused = {n: P.err(n, a, code="refused") for n, a in (
        ("manual.answer", {"decision": {"action": {"do": "wait"}}}), ("manual.wait", {}),
        ("agents.set", {"id": "atlas", "field": "name", "value": "X"}), ("agents.remove", {"id": "atlas", "proceed": True}),
        ("agents.controller", {"id": "atlas", "controller": {"type": "bot"}}), ("experiment.participant", {"id": "atlas", "type": "bot"}),
        ("human.takeover", {"id": "atlas"}), ("human.remove", {"id": "atlas"}), ("human.give-back", {"id": "vesper"}))}
    check("E13 the harness neither answers for the character of the user nor changes it",
          all("the character of the user" in refused[n]["message"] for n in ("manual.answer", "manual.wait", "agents.set", "agents.remove", "agents.controller",
                                                                             "experiment.participant", "human.takeover"))
          and "is not a character of the user" in refused["human.give-back"]["message"]
          and "was taken over, not spawned" in refused["human.remove"]["message"] and len(refused) == 9, {n: x["message"] for n, x in refused.items()})
    # ---- while the tick waits: a patch that would change the character of the user is refused at once
    room = P.ok("agents.get", {"id": "atlas"})["room"]
    e1 = P.err("world.patch", {"patch": {"op": "set", "path": "agents.atlas.name", "value": "X"}}, code="refused")
    e2 = P.err("world.patch", {"patch": [{"op": "set", "path": "vars.ok", "value": 1}, {"op": "set", "path": "self.room", "scope": "atlas", "value": "archive"}]}, code="refused")
    e3 = P.err("experiment.patch", {"patch": {"op": "effects", "actor": "atlas", "effects": []}}, code="refused")
    e4 = P.err("world.patch", {"patch": {"op": "remove_agent", "id": "atlas"}}, code="refused")
    e5 = P.err("world.patch", {"patch": {"op": "remove_room", "id": room}}, code="refused")
    check("E14 while the tick waits for the user, a patch that would change the character of the user is refused at once (world.patch, experiment.patch)",
          "sets agents.atlas.name" in e1["message"] and "the character of the user" in e1["message"] and "sets something on atlas" in e2["message"] and "acts for atlas" in e3["message"]
          and "removes atlas" in e4["message"] and "removes the room of atlas" in e5["message"] and P.ok("run.status")["busy"] is True, [e1, e2, e3, e4, e5])

    # ---- the user answers
    page.fill("#mResp", '{"think":"I look around","action":{"do":"look"}}')
    page.click("#mSend"); P.idle()
    s = P.ok("run.status")
    call = P.ok("experiment.feed", {"n": 5})["items"][0]
    check("E15 the user answers in the dialog (SEND): the tick ends, and the answer is in the record as the call of a person",
          s["tick"] == cur["tick"] and s["waiting"] == [] and s["busy"] is False and call["kind"] == "call" and call["agent"] == "atlas" and call["provider"] == "manual"
          and call["model"] == "human" and call["tick"] == cur["tick"] and call["result"]["status"] == "ok", [s, call])

    # ---- the refused patches applied nothing; another inhabitant is not protected; eval is not guarded
    was = P.ok("agents.get", {"id": "vesper"})["name"]
    ok = P.ok("world.patch", {"patch": {"op": "set", "path": "self.name", "scope": "vesper", "value": "VESPER (patched)"}})
    other = P.ok("agents.get", {"id": "vesper"})["name"]
    P.ok("world.patch", {"patch": {"op": "set", "path": "self.name", "scope": "vesper", "value": was}})
    P.ok("harness.eval", {"code": "app.E.patch({ op: 'set', path: 'self.name', scope: 'atlas', value: 'ATLAS (eval)' }, { by: 'harness', record: true })"})
    renamed = P.ok("agents.get", {"id": "atlas"})["name"]
    P.ok("harness.eval", {"code": "app.E.patch({ op: 'set', path: 'self.name', scope: 'atlas', value: 'ATLAS' }, { by: 'harness', record: true })"})
    check("E16 the refused patches applied nothing, another inhabitant is not protected, and eval is not guarded: the same change goes through",
          "ok" not in P.ok("world.state", {"what": "vars"}) and P.ok("agents.get", {"id": "atlas"})["room"] == room
          and ok["applied"] is True and other == "VESPER (patched)" and P.ok("agents.get", {"id": "vesper"})["name"] == was
          and renamed == "ATLAS (eval)" and P.ok("agents.get", {"id": "atlas"})["name"] == "ATLAS", [ok, other, renamed])

    # ---- SPAWN ME, GIVE BACK, REMOVE ME
    r = P.ok("run.step", {"n": 1})
    hit = page.evaluate("""() => { const b = document.getElementById('hbSpawn').getBoundingClientRect(); const el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return el ? el.id : null; }""")
    page.click("#hbSpawn")
    s = P.ok("harness.status")
    mine = P.ok("human.list")
    check("E17 SPAWN ME in the strip, while a tick waits for the user: the character of the user is in the house at once, above the dialog",
          r["why"] == "waiting_for_answer" and hit == "hbSpawn" and s["world"]["busy"] is True and [a["id"] for a in s["agents"]] == ["atlas", "vesper", "echo", "you"]
          and [a["human"] for a in s["agents"]] == [True, False, False, True] and [(m["id"], m["spawned"], m["name"]) for m in mine] == [("atlas", False, "ATLAS"), ("you", True, "YOU")]
          and kinds(s["user"])[-1:] == [("click", "#hbSpawn")] and "YOU: YOU" in strip()["mine"], [r, hit, s["agents"], mine, s["user"]])
    page.click("#mWait"); P.idle()
    s = P.ok("run.status")
    calls = page.evaluate("() => window.HAL_APP.E.log.llm.map(c => c.agent)")
    check("E18 the tick that was waiting ends, and the character spawned during it acts from the next tick", s["waiting"] == [] and s["tick"] == r["tick"] and calls == ["atlas", "atlas"], [s, calls])
    r = P.ok("run.step", {"n": 1})
    check("E19 the next tick waits for both characters of the user",
          r["why"] == "waiting_for_answer" and [(w["agent"], w["human"]) for w in r["waiting"]] == [("atlas", True), ("you", True)], r)
    e = P.err("manual.answer", {"decision": {"action": {"do": "wait"}}}, code="refused")
    page.click("#mSend")
    page.wait_for_function("() => window.HAL_APP.st.manualQ.length === 1 && window.HAL_APP.st.manualQ[0].agent.id === 'you'")
    cur = P.ok("manual.current")
    e2 = P.err("manual.answer", {"decision": {"action": {"do": "wait"}}}, code="refused")
    page.click("#mWait"); P.idle()
    calls = page.evaluate("() => window.HAL_APP.E.log.llm.map(c => c.agent)")
    check("E20 the dialog goes on to the character of the user, the harness is refused to answer for it, the user answers",
          cur["agent"] == "you" and cur["human"] is True and "the character of the user" in e["message"] and "the character of the user" in e2["message"] and calls[-2:] == ["atlas", "you"], [cur["agent"], e["message"], e2["message"], calls])
    page.click('#harnessBar [data-hb="back"][data-id="atlas"]')
    s = P.ok("harness.status")
    check("E21 GIVE BACK in the strip returns the inhabitant to the controller it had",
          [m["id"] for m in P.ok("human.list")] == ["you"] and agent(s, "atlas")["controller"] == "bot" and agent(s, "atlas")["human"] is False and "ATLAS" not in strip()["mine"], [s["agents"], strip()["mine"]])
    page.click('#harnessBar [data-hb="remove"][data-id="you"]')
    check("E22 REMOVE ME in the strip takes the character of the user out of the house",
          P.ok("human.list") == [] and [a["id"] for a in P.ok("agents.list")] == ["atlas", "vesper", "echo"] and strip()["spawn"]["hidden"] is False, [P.ok("agents.list")[0], strip()["text"]])

    # ---- a manual inhabitant that is not the user's
    P.ok("agents.controller", {"id": "vesper", "controller": {"type": "manual"}})
    r = P.ok("run.step", {"n": 1})
    cur = P.ok("manual.current")
    chip = P.ok("manual.chip", {"name": "look"})
    box = P.ok("manual.set-response", {"text": '{"think":"the harness looks","action":{"do":"look"}}'})
    ans = P.ok("manual.answer"); P.idle()
    check("E23 a manual inhabitant that is not the user's is answered by the harness: the chip fills the box, the box is sent",
          r["why"] == "waiting_for_answer" and cur["agent"] == "vesper" and cur["human"] is False and '"do":"look"' in chip["response"] and box["response"].startswith('{"think":"the harness looks"')
          and ans["answered"] == "vesper" and ans["waiting"] == [], [r, cur["agent"], chip, ans])
    P.ok("run.step", {"n": 1})
    cp = P.ok("manual.copy")
    a1 = P.ok("manual.aside")
    aside = page.evaluate("() => document.getElementById('modal').classList.contains('aside')")
    a2 = P.ok("manual.resume")
    back = page.evaluate("() => document.getElementById('modal').classList.contains('aside')")
    w = P.ok("manual.wait"); P.idle()
    e = P.err("manual.answer", code="refused")
    check("E24 COPY FULL PROMPT, PUT ASIDE, ANSWER and WAIT of the dialog",
          cp["agent"] == "vesper" and "OBSERVATION:" in cp["text"] and a1["aside"] is True and aside is True and a2["aside"] is False and back is False
          and w["answered"] == "vesper" and "no turn is waiting" in e["message"], [cp["agent"], a1, a2, w, e])

    # ---- restart, another scenario
    sp = P.ok("human.spawn", {"name": "CLAUDIO", "room": "workshop"})
    obs = P.ok("human.observe")
    P.ok("human.takeover", {"id": "echo"})
    r = P.ok("run.restart")
    mine = P.ok("human.list")
    check("E25 a restart keeps the characters of the user, each in its room",
          sp["id"] == "you" and sp["room"] == "workshop" and obs["id"] == "you" and obs["name"] == "CLAUDIO" and r["tick"] == 0
          and [(m["id"], m["room"], m["spawned"]) for m in mine] == [("you", "workshop", True), ("echo", "foyer", False)], [sp, obs["id"], r, mine])
    r = P.ok("run.scenario", {"key": "whisper"})
    ids = [a["id"] for a in P.ok("harness.status")["agents"]]
    stray = P.err("human.give-back", {"id": "echo"}, code="refused")      # this world has an inhabitant of its own with that id
    left = P.ok("human.list")
    again = P.ok("human.spawn")
    check("E26 loading another scenario leaves the characters of the user out (an inhabitant that happens to have the same id is not theirs); the user can spawn again",
          r["world"] == "A · The whisper" and left == [] and "you" not in ids and "is not a character of the user" in stray["message"]
          and again["id"] == "you" and again["spawned"] is True
          and P.ok("human.remove", {"id": "you"})["removed"] == "you", [r, ids, stray, again])

    # ---- the hold of the harness itself, and detach
    P.ok("run.scenario", {"key": "house"})
    h = P.ok("harness.hold", {"reason": "the harness waits for the user"})
    e = P.err("run.step", {"n": 1}, code="held_by_user")
    page.click("#btnStep"); P.idle()
    s = P.ok("harness.status")
    check("E27 harness.hold stops the simulation and holds the house; the user still acts; harness.release lifts it",
          h["held"] is True and h["heldBy"] == "harness" and h["heldReason"] == "the harness waits for the user" and e["code"] == "held_by_user"
          and s["harness"]["held"] is True and s["world"]["tick"] == 1 and kinds(s["user"]) == [("click", "#btnStep")]
          and P.ok("harness.release")["held"] is False and P.ok("run.step", {"n": 1})["ticks_done"] == 1, [h, s["harness"], s["user"]])
    h = P.ok("harness.detach")
    check("E28 harness.detach takes the strip away when the user has no character", h["attached"] is None and strip()["hidden"] is True, strip())
    ctx.close()


# =====================================================================================================
# F — model calls
# =====================================================================================================
def section_f(browser, base, pw=None):
    seen = []
    url, handle = remote_route(seen)
    ctx, P = open_page(browser)
    page = P.page
    page.route(url + "/**", handle)
    P.ok("harness.attach", {"who": "suite"})
    P.ok("view.tab", {"tab": "agents"})
    page.fill('tr[data-p="openrouter"] input[data-pk="key"]', "sk-abcdefghijklmnopqrstuvwxyz012345")
    P.ok("providers.set-url", {"provider": "openrouter", "baseUrl": url})
    P.ok("agents.controller", {"id": "atlas", "controller": {"type": "llm", "provider": "openrouter", "model": "remote-model"}})
    for field, value in (("provider", "openrouter"), ("model", "remote-model"), ("description", "a house with one remote model")):
        P.ok("experiment.set", {"field": field, "value": value})
    refused = {}
    for name, args in (("run.step", {"n": 1}), ("run.start", {}), ("run.toggle", {}), ("agents.test", {"id": "atlas"}), ("lab.replicate", {}), ("matrix.run", {}),
                       ("lab.arm-run", {}), ("experiment.ask", {}), ("experiment.fix", {})):
        refused[name] = P.err(name, args, code="paid_not_allowed")
    st = P.ok("harness.status")
    calls = page.evaluate("() => window.HAL_APP.E.log.llm.length")
    check("F1 a command that would call a model at a remote provider is refused with paid_not_allowed before anything is sent",
          seen == [] and calls == 0 and st["harness"]["allowPaid"] is False and st["waiting"]["llm"] == []
          and refused["run.step"]["calls"] == [{"provider": "openrouter", "label": "OpenRouter", "baseUrl": url, "model": "remote-model", "agents": ["atlas"],
                                                "where": "the simulation", "per": "tick"}]
          and refused["experiment.ask"]["calls"][0]["where"] == "the designer call of the EXPERIMENT tab"
          and all("Model calls are not allowed for the harness" in x["message"] for x in refused.values()) and len(refused) == 9,
          [seen, calls, {n: x["calls"] for n, x in refused.items()}])
    r = P.ok("harness.eval", {"code": "const d = await app.sim.decide('atlas', app.E.observe('atlas')); return { do: d.decision.action.do, calls: app.E.log.llm.length }"})
    check("F2 eval is not guarded by the permission: it makes the call", len(seen) == 1 and seen[0]["method"] == "POST" and r == {"do": "look", "calls": 1}, [seen, r])
    page.click("#hbModels")
    s = P.ok("harness.status")
    bar = page.evaluate(STRIP_JS)
    t = P.ok("agents.test", {"id": "atlas"})
    check("F3 ALLOW MODELS in the strip lets the harness call the model: the strip says ON and the call is made",
          s["harness"]["allowPaid"] is True and bar["models"]["text"] == "ALLOW MODELS: ON" and t["ok"] is True and t["provider"] == "openrouter" and len(seen) == 2,
          [s["harness"], bar["models"], t, len(seen)])
    page.click("#hbModels")
    e = P.err("agents.test", {"id": "atlas"}, code="paid_not_allowed")
    check("F4 the user revokes it in the strip: the next call is refused again",
          P.ok("harness.status")["harness"]["allowPaid"] is False and page.evaluate(STRIP_JS)["models"]["text"] == "ALLOW MODELS: OFF" and len(seen) == 2, [e, len(seen)])
    P.ok("harness.allow-paid", {"on": True})
    r = P.ok("run.step", {"n": 1, "proceed": True})
    P.ok("harness.allow-paid", {"on": False})
    e = P.err("run.step", {"n": 1, "proceed": True}, code="paid_not_allowed")
    check("F5 harness.allow-paid allows the run; taking it back refuses the next one",
          r["ticks_done"] == 1 and len(seen) == 3 and e["code"] == "paid_not_allowed" and len(seen) == 3 and page.evaluate("() => window.HAL_APP.E.log.llm.length") == 2,
          [r, e, len(seen)])
    P.ok("providers.set-url", {"provider": "custom", "baseUrl": base})
    P.ok("agents.controller", {"id": "atlas", "controller": {"type": "llm", "provider": "custom", "model": "ref-v1"}})
    t = P.ok("agents.test", {"id": "atlas"})
    r = P.ok("run.step", {"n": 1, "proceed": True})
    check("F6 a local provider needs no permission",
          t["ok"] is True and t["provider"] == "custom" and r["ticks_done"] == 1 and len(seen) == 3 and P.ok("harness.status")["harness"]["allowPaid"] is False, [t, r])
    P.ok("tape.load-embedded", {"key": P.ok("tape.embedded")[0]["key"]})
    r = P.ok("run.step", {"n": 1})
    check("F7 a tape needs no permission", r["ticks_done"] == 1 and P.ok("agents.get", {"id": "atlas"})["controller"]["type"] != "llm" and len(seen) == 3, r)
    cat = P.ok("providers.models", {"provider": "openrouter"})
    check("F8 fetching the catalog of the remote provider is one GET and no model call: it needs no permission",
          cat["provider"] == "openrouter" and cat["count"] == 1 and len(seen) == 4 and seen[-1]["method"] == "GET" and seen[-1]["url"].endswith("/models"), [cat, seen[-1]])
    ctx.close()


# =====================================================================================================
# =====================================================================================================
# G — the API key
# =====================================================================================================
def section_g(browser, base, pw=None):
    KEY = "sk-abcdefghijklmnopqrstuvwxyz012345"      # shaped like a key and nothing else; it is never printed by this suite
    seen = []
    url, handle = remote_route(seen)
    ctx, P = open_page(browser)
    page = P.page
    page.route(url + "/**", handle)
    P.ok("harness.attach", {"who": "suite"})
    P.ok("view.tab", {"tab": "experiment"})
    fields = page.evaluate("""() => ['tr[data-p="openrouter"] input[data-pk="key"]', '#expKey'].map(s => { const el = document.querySelector(s); return el ? el.type : null; })""")
    rows = [c for c in page.evaluate("() => window.HAL_HARNESS.coverage()") if c["selector"] in ('tr[data-p] input[data-pk="key"]', '#expKey', '#remKeys')]
    e1 = P.err("experiment.set", {"field": "key", "value": KEY}, code="bad_args")
    e2 = P.err("providers.set-url", {"provider": "openrouter", "baseUrl": url, "key": KEY}, code="bad_args")
    e3 = P.err("agents.set", {"id": "atlas", "field": "controller.apiKey", "value": KEY}, code="bad_args")
    check("G1 the key fields are password fields and belong to the user: the table gives them no command, and no command takes a key",
          fields == ["password", "password"] and sorted(c["selector"] for c in rows) == ["#expKey", "#remKeys", 'tr[data-p] input[data-pk="key"]']
          and all(c["command"] is None and c["note"] for c in rows)
          and "unknown field: key" in e1["message"] and "unknown argument" in e2["message"] and "unknown controller field: apiKey" in e3["message"],
          [fields, rows, e1["message"], e2["message"], e3["message"]])

    # ---- the user types the key: the harness is told that there is one, never what it is
    P.ok("view.tab", {"tab": "agents"})
    page.click('tr[data-p="openrouter"] input[data-pk="key"]')
    page.keyboard.type(KEY)
    page.keyboard.press("Tab")
    st = P.ok("harness.status")
    prov = {p["key"]: p for p in P.ok("providers.list")}
    reads = {}
    for name, args in (("harness.status", {}), ("harness.activity", {"n": 50}), ("harness.user-actions", {"n": 50}), ("harness.commands", {}), ("harness.errors", {}),
                       ("experiment.form", {}), ("agents.list", {}), ("agents.get", {"id": "atlas"}), ("world.state", {"what": "all"}), ("providers.list", {}),
                       ("providers.preflight", {}), ("run.status", {}), ("run.gate", {}), ("data.summary", {}), ("experiment.participants", {}),
                       ("log.lines", {"n": 50}), ("lab.form", {}), ("lab.results", {}), ("view.state", {}), ("tape.get", {})):
        reads[name] = json.dumps(P.ok(name, args), ensure_ascii=False)
    for kind in ("bundle", "halrun", "sql", "events", "decisions", "obs", "llm"):
        reads["data.export " + kind] = json.dumps(P.ok("data.export", {"kind": kind}), ensure_ascii=False)
    leaked = [n for n, s in reads.items() if KEY in s]
    typed = page.evaluate("() => document.querySelector('tr[data-p=\"openrouter\"] input[data-pk=\"key\"]').value")
    check("G2 the user types the key: the harness is told that a key is set, and nothing it can read holds the key",
          prov["openrouter"]["hasKey"] is True and typed == KEY and st["user"] == [] and leaked == [] and len(reads) == 27,
          [leaked, st["user"], len(reads), {k: prov[k]["hasKey"] for k in ("openrouter", "custom")}])

    # ---- eval is not a way out
    sel = "tr[data-p=\"openrouter\"] input[data-pk=\"key\"]"
    r1 = P.ok("harness.eval", {"code": "return document.querySelector('" + sel + "').value"})
    r2 = P.ok("harness.eval", {"code": "return { key: document.querySelector('" + sel + "').value, auth: 'Bearer ' + document.querySelector('" + sel + "').value, n: 1 }"})
    r3 = P.call("harness.eval", {"code": "throw new Error(document.querySelector('" + sel + "').value)"})
    r4 = P.ok("harness.eval", {"code": "return 'a key that only looks like one: sk-0123456789abcdef'"})
    # "Bearer <token>" goes as a whole: the header value is replaced, prefix included
    check("G3 eval is not a way out: a key-shaped string is redacted in a result and in an error",
          r1 == "[redacted key]" and r2 == {"key": "[redacted key]", "auth": "[redacted key]", "n": 1} and r3["ok"] is False and r3["error"]["message"] == "[redacted key]"
          and r4 == "a key that only looks like one: [redacted key]", [r1, r2, r3, r4])

    # ---- with the permission of the user the key goes to the provider, and nowhere else
    P.ok("providers.set-url", {"provider": "openrouter", "baseUrl": url})
    P.ok("agents.controller", {"id": "atlas", "controller": {"type": "llm", "provider": "openrouter", "model": "remote-model"}})
    P.ok("harness.allow-paid", {"on": True})
    r = P.ok("run.step", {"n": 1, "proceed": True})
    P.ok("harness.allow-paid", {"on": False})
    feed = P.ok("experiment.feed", {"n": 5})["items"]
    call = P.ok("experiment.call", {"id": feed[0]["id"]})
    after = json.dumps({"status": P.ok("harness.status"), "activity": P.ok("harness.activity", {"n": 50}), "call": call, "feed": feed, "lines": P.ok("log.lines", {"n": 50}),
                        "summary": P.ok("data.summary", {}), "llm": P.ok("data.export", {"kind": "llm"}), "errors": P.ok("harness.errors")}, ensure_ascii=False)
    check("G4 with the permission of the user the key goes to the provider and nowhere else: the call is made, and no answer of the page holds the key",
          r["ticks_done"] == 1 and len(seen) == 1 and seen[0]["method"] == "POST" and seen[0]["auth"] == "Bearer " + KEY and KEY not in after and call["request"] is not None,
          [r["ticks_done"], len(seen), seen[0]["method"], seen[0]["auth"].split(" ")[0], len(after), call["status"]])

    # ---- "remember keys" is the user's
    ls = lambda: page.evaluate("() => ({ providers: localStorage.getItem('hal_en.providers') || '', remember: localStorage.getItem('hal_en.rememberKeys') })")
    a = ls()
    page.click("#remKeys")            # the user asks the browser to remember the keys
    b = ls()
    P.ok("providers.set-url", {"provider": "openrouter", "baseUrl": url})
    P.ok("agents.set", {"id": "atlas", "field": "name", "value": "ATLAS"})
    P.ok("agents.controller", {"id": "atlas", "controller": {"type": "llm", "provider": "openrouter", "model": "remote-model"}})
    c = ls()
    page.click("#remKeys")            # ... and takes it back
    d = ls()
    # the arguments of the registry: none is an API key or the "remember" choice. The five arguments named
    # "key" address a scenario, an embedded tape, a row of the feed or a protocol by its key in the page.
    keyed = sorted({x["name"] for x in P.ok("harness.commands") for y in x["args"] if y["name"] in ("key", "apiKey", "remember", "rememberKeys")})
    check("G5 \"remember keys\" is the user's: the key is kept in this browser only while they ask for it, and no command reads or writes the choice",
          KEY not in a["providers"] and a["remember"] == "false" and KEY in b["providers"] and b["remember"] == "true"
          and c["remember"] == "true" and KEY in c["providers"] and KEY not in d["providers"] and d["remember"] == "false"
          and keyed == ["experiment.open", "lab.arm-protocol", "lab.house-protocol", "run.scenario", "tape.load-embedded"],
          [a["remember"], b["remember"], c["remember"], d["remember"], KEY in a["providers"], KEY in b["providers"], KEY in c["providers"], KEY in d["providers"], keyed])
    ctx.close()


# =====================================================================================================
# H — the characters of the user across a reload
# =====================================================================================================
def section_h(browser, base, pw=None):
    ctx, P = open_page(browser)
    page = P.page
    store = lambda: json.loads(page.evaluate("() => sessionStorage.getItem('hal_en.human') || '[]'"))
    ready = lambda: page.wait_for_function("() => window.HAL_HARNESS && window.HAL_HARNESS.ready")
    bar = lambda: page.evaluate("() => document.getElementById('resumeBar').hidden")
    P.ok("harness.attach", {"who": "suite"})
    meta = P.ok("world.state", {"what": "meta"})
    P.ok("human.takeover", {"id": "atlas"})
    P.ok("human.spawn", {"name": "CLAUDIO", "room": "workshop"})
    s = store()
    check("H1 the characters of the user are kept in the session storage of the tab, with the controller they had",
          [(t["id"], t["spawned"], t["world"], t["seed"]) for t in s] == [("atlas", False, meta["name"], meta["seed"]), ("you", True, meta["name"], meta["seed"])]
          and all(set(t) == {"id", "previous", "spawned", "world", "seed", "at"} for t in s) and s[0]["previous"]["type"] == "bot", s)

    # ---- a tick the user answers, then a reload
    P.ok("run.step", {"n": 1})
    page.click("#mWait")
    page.wait_for_function("() => window.HAL_APP.st.manualQ.length === 1 && window.HAL_APP.st.manualQ[0].agent.id === 'you'")
    page.click("#mWait"); P.idle()
    tick = P.ok("run.status")["tick"]
    page.reload(); ready()
    mine = P.ok("human.list")
    check("H2 after a reload the characters of the user are still theirs, and the interrupted run is offered",
          tick == 1 and [(m["id"], m["name"], m["room"], m["spawned"]) for m in mine] == [("atlas", "ATLAS", "foyer", False), ("you", "CLAUDIO", "workshop", True)]
          and bar() is False and P.ok("run.status")["tick"] == 0 and page.evaluate(STRIP_JS)["hidden"] is False, [mine, tick, bar()])
    r = P.ok("run.resume")
    mine = P.ok("human.list")
    check("H3 run.resume restores the interrupted run with its characters",
          r["resumed"] is True and r["tick"] == tick and [m["id"] for m in mine] == ["atlas", "you"] and bar() is True
          and P.ok("agents.get", {"id": "atlas"})["controller"]["type"] == "manual" and P.ok("agents.get", {"id": "you"})["name"] == "CLAUDIO", [r, mine])
    page.reload(); ready()
    # Restoring a run saves the setup it restored (loadWorld does): the page boots again at tick 1 with
    # the bar. The discard drops the interrupted run and leaves the page where it is.
    before = P.ok("run.status")["tick"]
    d = P.ok("run.discard-resume")
    saved = page.evaluate("() => localStorage.getItem('hal_en.autosave')")
    ids = [m["id"] for m in P.ok("human.list")]
    now = P.ok("run.status")
    check("H4 run.discard-resume drops the interrupted run; the characters and the world stay",
          d == {"discarded": True} and bar() is True and saved is None
          and ids == ["atlas", "you"] and now["tick"] == before == 1, [d, bar(), saved, ids, before, now["tick"]])

    # ---- the registry follows what the user does
    P.ok("human.give-back", {"id": "atlas"})
    s1 = store()
    P.ok("human.remove", {"id": "you"})
    s2 = store()
    check("H5 giving an inhabitant back, or removing a character, takes it out of the registry", [t["id"] for t in s1] == ["you"] and s2 == [], [s1, s2])
    P.ok("human.takeover", {"id": "echo"})
    P.ok("run.scenario", {"key": "whisper"})
    check("H6 loading another world empties the registry", store() == [] and P.ok("human.list") == [], store())

    # ---- a damaged registry
    before = len(PAGE_ERRORS)
    ok = True
    for bad in ('{oops', '[{"id": 5}, null, {"id": "x", "previous": []}, {"id": "y"}]', '"a string"'):
        page.evaluate("v => sessionStorage.setItem('hal_en.human', v)", bad)
        page.reload(); ready()
        ok = ok and P.ok("human.list") == [] and P.ok("harness.errors") == [] and P.ok("run.status")["tick"] == 0
    check("H7 a damaged registry does not break the page: the session starts without characters of the user", ok and len(PAGE_ERRORS) == before, PAGE_ERRORS[before:before + 3])
    ctx.close()


# =====================================================================================================
# I — parity: every control of every tab has a command, and every command stands for a control
# =====================================================================================================
def section_i(browser, base, pw=None):
    routes = Routes()
    ctx, P = open_page(browser, routes=routes.handle)
    page = P.page
    cov = page.evaluate("() => window.HAL_HARNESS.coverage()")
    reg = {c["name"]: c for c in P.ok("harness.commands")}
    rows = [c for c in cov if not c["selector"].startswith("key:")]
    found, shown, files, uncovered, negative = set(), set(), set(), {}, {}

    def scan(p, tab, layout):
        r = p.evaluate(PARITY_JS, [ROOTS[tab], [c["selector"] for c in rows if c["tab"] == tab]])
        found.update(r["found"]); shown.update(r["shown"]); files.update(r["files"])
        for u in r["uncovered"]:
            uncovered.setdefault(layout + " " + tab, []).append(u)

    def witness(P, layout):
        """One run in which every control the page can draw is on screen, tab by tab."""
        page = P.page
        ready = lambda: page.wait_for_function("() => window.HAL_HARNESS && window.HAL_HARNESS.ready")
        P.ok("harness.attach", {"who": "suite"})
        scan(page, "harness", layout)                                   # the strip, before the user has a character
        P.ok("run.step", {"n": 2})                                      # bots: the decision lines of the log
        P.ok("providers.set-url", {"provider": "custom", "baseUrl": base})
        P.ok("agents.controller", {"id": "atlas", "controller": {"type": "llm", "provider": "custom", "model": "ref-v1"}})
        P.ok("run.step", {"n": 2})                                      # the reference model: calls in the feed, rows in INSPECT
        for tab in ("log", "agents", "world", "data", "inspect", "replay", "settings", "help"):
            P.ok("view.tab", {"tab": tab}); scan(page, tab, layout)

        # LAB: the roles of a protocol, an episode armed, active and unselected, an arm, a condition
        P.ok("view.tab", {"tab": "lab"})
        for name, args in (("lab.house-protocol", {"key": "names"}), ("lab.house-anchor", {"room": "workshop"}), ("lab.house-trigger", {"trigger": "manual"}),
                           ("lab.house-at", {"tick": 1}), ("lab.house-ticks", {"ticks": 3}), ("lab.house-role", {"role": "atlas", "agent": "atlas"})):
            P.ok(name, args)
        m = P.ok("lab.house-mount")
        P.ok("lab.house-checkpoint")
        P.ok("lab.arm-protocol", {"key": "levers"})
        P.ok("lab.arm-add")
        scan(page, "lab", layout)
        P.ok("lab.episode-start", {"episode": m["episode"]})
        P.ok("run.step", {"n": 1})
        scan(page, "lab", layout)
        P.ok("lab.episode-hide", {"episode": m["episode"]})
        P.ok("lab.house-protocol", {"key": "p1_4"})
        scan(page, "lab", layout)

        # EXPERIMENT: a valid answer (LOAD, EDIT), an invalid one (FIX), the feed of the calls
        P.ok("view.tab", {"tab": "experiment"})
        for field, value in (("provider", "custom"), ("model", "ref-v1"), ("base", "new"), ("role", "other"), ("subjProvider", "custom"), ("subjModel", "ref-v1"),
                             ("description", "A small house with two inhabitants and a hidden number"), ("measures", "how often ADA speaks")):
            P.ok("experiment.set", {"field": field, "value": value})
        asked = P.ok("experiment.ask")
        scan(page, "experiment", layout)
        routes.answer = INVALID_WORLD
        refused = P.ok("experiment.ask")
        scan(page, "experiment", layout)
        routes.answer = None

        # the view: the person bar and the inspector together, then the free view with its pad
        P.ok("view.tab", {"tab": "view"})
        P.ok("view.person", {"agent": "vesper", "mode": "third"})
        P.ok("view.inspect-followed")
        scan(page, "view", layout)
        P.ok("view.close-inspector")
        P.ok("view.exit-person")
        scan(page, "view", layout)

        # the dialog of a manual inhabitant, open and put aside
        P.ok("agents.controller", {"id": "vesper", "controller": {"type": "manual"}})
        P.ok("run.step", {"n": 1})
        scan(page, "manual", layout)
        P.ok("manual.aside"); scan(page, "manual", layout); P.ok("manual.resume")
        P.ok("manual.chip", {"name": "look"})
        P.ok("manual.answer"); P.idle()

        # the strip, with the characters of the user
        P.ok("human.takeover", {"id": "echo"})
        scan(page, "harness", layout)
        P.ok("human.spawn", {"name": "CLAUDIO", "room": "workshop"})
        scan(page, "harness", layout)

        # the check fails when a control has no command, or when the table names a control that is not there
        P.ok("view.tab", {"tab": "log"})
        page.evaluate("() => { const b = document.createElement('button'); b.id = 'zzNoCommand'; b.textContent = 'no command'; document.getElementById('log').appendChild(b); }")
        sels = [c["selector"] for c in rows if c["tab"] == "log"] + ["#zzNoSuchControl"]
        negative[layout] = page.evaluate(PARITY_JS, [["#pane-log"], sels])
        page.evaluate("() => document.getElementById('zzNoCommand').remove()")

        # the resume bar, after a reload
        page.reload(); ready()
        scan(page, "run", layout)
        return asked, refused

    # ---- the witnesses: the desktop layout and the phone layout (the view modes over the view are the phone's)
    asked, refused = witness(P, "desktop")
    ctx.close()
    ctx2, C = open_page(browser, routes=routes.handle, size=(390, 844), touch=True)
    asked, refused = witness(C, "phone")
    ctx2.close()

    # ---- the table against the page
    never = sorted({c["selector"] for c in rows} - found)
    undrawn = sorted(found - shown - files)
    loose = [c for c in cov if (c["command"] is not None and c["command"] not in reg) or (c["command"] is None and not c["note"])]
    tabs = {c["tab"] for c in cov} - {"keys"}
    check("I1 every control the table names is in the page, and is drawn in the state its tab shows it",
          never == [] and undrawn == [] and loose == [] and tabs <= set(ROOTS) and set(ROOTS) - {"help"} <= tabs
          and asked["hasDraft"] is True and refused["hasDraft"] is False and refused["error"] != "",
          [never, undrawn, loose, sorted(tabs), len(rows), len(cov), asked["error"], refused["error"]])
    check("I2 every control of every tab is named by the table of that tab: no control without a command", uncovered == {}, uncovered)
    log_sels = [c["selector"] for c in rows if c["tab"] == "log"]
    check("I3 the check fails when a control has no command, or when the table names a control that is not there",
          set(negative) == {"desktop", "phone"} and all(n["found"] == log_sels and n["shown"] == log_sels and n["missing"] == ["#zzNoSuchControl"]
                                                         and n["uncovered"] == ['button#zzNoCommand "no command"'] for n in negative.values()), negative)

    # ---- every command that changes something stands for a control
    named = set()
    for c in cov:
        if c["command"]:
            named.add(c["command"])
        named.update(re.findall(r"\b[a-z]+\.[a-z][a-z-]*\b", c["note"] or ""))
    orphans = sorted({n for n, c in reg.items() if c["writes"]} - named - WITHOUT_CONTROL)
    check("I4 every command that changes something stands for a control of the table (the exceptions are declared)", orphans == [], orphans)

    # ---- the keys of the keyboard, pressed for real in a page no harness is attached to, against the command that stands for each
    c1, K = open_page(browser)
    c2, Q = open_page(browser)
    kp, qp = K.page, Q.page
    SNAP = """() => { const A = window.HAL_APP, v = A.view;
      return { tick: A.E.w.meta.tick, running: !!A.sim.running, mode: v.mode || null, pov: v.pov || null, person: !!v.personMode(), selected: A.st.selected || null,
               insp: getComputedStyle(document.getElementById('inspector')).display, title: document.getElementById('iTitle').textContent,
               cam: [v.cam.tx, v.cam.tz, v.cam.tAz, v.cam.tPol, v.cam.zoom, v.cam.h0] }; }"""
    state = lambda p: p.evaluate(SNAP)
    both = lambda name, args=None: (K.ok(name, args), Q.ok(name, args))
    pairs = []

    def pair(key, command, args=None, wait=None):
        kp.keyboard.press(key)
        if wait:
            kp.wait_for_function(wait, timeout=15000)
        Q.ok(command, args)
        a, b = state(kp), state(qp)
        pairs.append([key, command, a == b, a, b])
        return a

    # n: one tick
    both("run.restart")
    a = pair("n", "run.step", {"n": 1}, "() => window.HAL_APP.E.w.meta.tick === 1 && !window.HAL_APP.sim.busy")
    n_ok = a["tick"] == 1

    # Space: run, then pause; and pause, then run
    kp.keyboard.press("Space"); kp.wait_for_function("() => window.HAL_APP.sim.running", timeout=15000)
    Q.ok("run.toggle")
    s1 = (state(kp)["running"], state(qp)["running"])
    both("run.pause"); K.idle(); Q.idle()
    s2 = (state(kp)["running"], state(qp)["running"])
    both("run.restart"); both("run.start")
    kp.keyboard.press("Space"); kp.wait_for_function("() => !window.HAL_APP.sim.running", timeout=15000)
    Q.ok("run.toggle")
    s3 = (state(kp)["running"], state(qp)["running"])
    kp.keyboard.press("Space"); kp.wait_for_function("() => window.HAL_APP.sim.running", timeout=15000)     # the user runs it again: the hold is lifted
    both("run.pause"); K.idle(); Q.idle()
    s4 = (state(kp)["running"], state(qp)["running"])
    both("run.restart")
    space_ok = s1 == (True, True) and s2 == s3 == s4 == (False, False)

    # 1-9, [ ], Esc: the person views and the inspector
    both("view.exit-person")
    a = pair("2", "view.person-nth", {"n": 2})
    k2 = a["pov"] == "vesper" and a["person"] is True
    a = pair("]", "view.person-step", {"d": 1})
    knext = a["pov"] == "echo"
    a = pair("[", "view.person-step", {"d": -1})
    kprev = a["pov"] == "vesper"
    a = pair("Escape", "view.escape")
    kesc = a["person"] is False and a["pov"] is None
    both("view.inspect", {"kind": "agent", "id": "atlas"})
    a = pair("Escape", "view.escape")
    kesc2 = a["insp"] == "none"

    # the arrows, + - and 0: the camera
    both("view.mode", {"mode": "iso"})
    cams = []
    for key, action in (("ArrowLeft", "left"), ("ArrowRight", "right"), ("ArrowUp", "up"), ("ArrowDown", "down"), ("+", "in"), ("-", "out")):
        both("view.camera", {"action": "reset"})
        rest = state(kp)["cam"]
        a = pair(key, "view.camera", {"action": action})
        cams.append(a["cam"] != rest)
    both("view.camera", {"action": "reset"})
    rest = state(kp)["cam"]
    both("view.camera", {"action": "left"})
    a = pair("0", "view.camera", {"action": "reset"})
    cams.append(a["cam"] == rest)
    cam_ok = all(cams) and len(cams) == 7

    keys = [c for c in cov if c["selector"].startswith("key:")]
    check("I5 the keys of the keyboard do what their commands do: pressed for real in a page no harness is attached to, each leaves the page as its command does",
          all(p[2] for p in pairs) and len(pairs) == 13 and n_ok and space_ok and k2 and knext and kprev and kesc and kesc2 and cam_ok
          and all(c["command"] in reg for c in keys) and len(keys) == 13,
          [[p[0], p[1], p[2]] for p in pairs if not p[2]] + [n_ok, [s1, s2, s3, s4], k2, knext, kprev, kesc, kesc2, cams])
    c1.close(); c2.close()


# =====================================================================================================
# J — the command line with a window of its own
# =====================================================================================================
def section_j(browser, base, pw=None):
    tmp = tempfile.mkdtemp(prefix="house-state-")
    env = {"HOUSE_BROWSER": pw.chromium.executable_path, "HOUSE_WHO": "cli"}
    cli = lambda *args, **kw: house_cli(tmp, *args, env=env, **kw)
    page_url = "file://" + str(SRC)

    def wait_tick(n, tries=80):
        for _ in range(tries):
            c, d, _ = cli("run.status")
            if c == 0 and d["result"]["tick"] == n and not d["result"]["busy"]:
                return d["result"]
            time.sleep(0.15)
        return None

    try:
        # ---- no session
        c1, d1, _ = cli("status")
        c2, d2, _ = cli("run.status")
        check("J1 without a session: status says there is no window and no host, and a command has no page (exit 3)",
              c1 == 0 and d1["ok"] is True and d1["host"] == {"running": False} and d1["window"] == {"running": False} and d1["pages"] == [] and d1["page"] is None
              and c2 == 3 and d2["ok"] is False and d2["error"]["code"] == "no_page", [c1, d1, c2, d2])

        # ---- open
        c, d, err = cli("open", "--headless", "--who", "cli")
        check("J2 open starts a Chromium window of its own on the built page and attaches the harness to it",
              c == 0 and d["ok"] is True and d["page"]["id"] == "window" and d["page"]["kind"] == "cdp" and d["page"]["url"] == page_url and d["page"]["title"],
              [c, d, err[-300:]])
        c1, d1, _ = cli("status")
        st = d1["page"]["status"]
        c2, d2, _ = cli("pages")
        c3, d3, _ = cli("use", "window")
        c4, d4, _ = cli("use", "nope")
        c5, d5, _ = cli("status")
        check("J3 status and pages describe the window; use chooses the page a command goes to, and a page that is not open is refused (exit 3)",
              c1 == 0 and d1["ok"] is True and d1["window"]["running"] is True and d1["window"]["headless"] is True and d1["current"] is None and d1["page"]["id"] == "window"
              and st["harness"]["attached"]["who"] == "cli" and st["harness"]["attached"]["via"] == "cdp" and st["world"]["tick"] == 0 and st["user"] == [] and st["errors"] == 0
              and c2 == 0 and [(p["id"], p["kind"], p["current"]) for p in d2["pages"]] == [("window", "cdp", False)] and d2["current"] is None
              and c3 == 0 and d3 == {"ok": True, "current": "window"} and c5 == 0 and d5["current"] == "window"
              and c4 == 3 and d4["error"]["code"] == "no_page", [d1, d2, d3, d4])

        # ---- the commands of the page
        c, d, _ = cli("commands")
        c1, d1, _ = cli("run.status")
        c2, d2, _ = cli("agents.get", "--id", "atlas")
        c3, d3, _ = cli("agents.get", '{"id":"vesper"}')
        c4, d4, _ = cli("agents.get", '{"id":"vesper"}', "--id", "atlas")
        check("J4 every command of the registry goes through: the JSON object and the --key pairs (--key wins)",
              c == 0 and sorted(x["name"] for x in d["result"]) == sorted(REGISTRY)
              and c1 == 0 and d1["result"]["tick"] == 0 and c2 == 0 and d2["result"]["id"] == "atlas" and c3 == 0 and d3["result"]["id"] == "vesper"
              and c4 == 0 and d4["result"]["id"] == "atlas", [c, len(d["result"]), len(REGISTRY), d1, d2["result"]["id"], d3["result"]["id"], d4["result"]["id"]])
        c1, d1, _ = cli("agents.get", '{"id":')                 # not JSON: the tool itself
        c2, d2, _ = cli("agents.get", "--nope", "1")            # unknown argument: checked against the registry
        c3, d3, _ = cli("run.step", '{"n": "many"}')            # the page refuses the type
        c4, d4, _ = cli("no.such", "{}")                        # the page does not know it
        c5, d5, _ = cli("open", "--size", "big")                # usage
        c6, d6, _ = cli()                                       # no command
        check("J5 errors are one JSON document and an exit code: usage and bad arguments 2, the refusals of the page 1",
              c1 == 2 and d1["error"]["code"] == "bad_args" and c2 == 2 and d2["error"]["code"] == "bad_args" and "nope" in d2["error"]["message"]
              and c3 == 1 and d3["error"]["code"] == "bad_args" and c4 == 1 and d4["error"]["code"] == "unknown_command"
              and c5 == 2 and d5["error"]["code"] == "usage" and c6 == 2 and d6["error"]["code"] == "usage", [c1, d1, c2, d2, c3, d3, c4, d4, c5, d5, c6, d6])

        # ---- real input
        c1, d1, _ = cli("click", "#btnStep")
        t1 = wait_tick(1)
        c2, d2, _ = cli("harness.status")
        c3, d3, _ = cli("key", "n")
        t2 = wait_tick(2)
        c4, d4, _ = cli("harness.status")
        cli("view.tab", '{"tab":"world"}')
        c5, d5, _ = cli("harness.eval", "--code", "return document.getElementById('patchText').value.length")
        c6, d6, _ = cli("type", "X", "--selector", "#patchText")
        c7, d7, _ = cli("harness.eval", "--code", "return document.getElementById('patchText').value")
        cli("view.tab", '{"tab":"log"}')
        c8, d8, _ = cli("type", "X", "--selector", "#patchText")       # the field is hidden now: nothing is typed
        check("J6 real input in the window: a click on STEP and the key n advance the ticks, as the input of the harness and not of the user; type puts text in a field that is shown, and is refused for one that is not",
              c1 == 0 and isinstance(d1["result"]["x"], (int, float)) and t1 is not None and c2 == 0 and d2["result"]["world"]["tick"] == 1 and d2["result"]["user"] == []
              and c3 == 0 and d3["result"]["key"] == "n" and t2 is not None and c4 == 0 and d4["result"]["world"]["tick"] == 2 and d4["result"]["user"] == []
              and c6 == 0 and d6["result"] == {"typed": 1, "focused": True} and c7 == 0 and len(d7["result"]) == d5["result"] + 1 and "X" in d7["result"]
              and c8 == 2 and d8["error"]["code"] == "no_element", [c1, d1, t1, c3, d3, t2, d6, d5, d7, c8, d8])

        # ---- the viewport and the screenshot
        c1, d1, _ = cli("viewport", "390x844", "--touch")
        c2, d2, _ = cli("harness.status")
        c3, d3, _ = cli("viewport", "reset")
        c4, d4, _ = cli("harness.status")
        shot, full = os.path.join(tmp, "shot.png"), os.path.join(tmp, "full.png")
        c5, d5, _ = cli("shot", shot)
        c6, d6, _ = cli("shot", full, "--full")
        png = lambda f: os.path.isfile(f) and open(f, "rb").read(8) == b"\x89PNG\r\n\x1a\n"
        check("J7 the viewport of the window can be changed (a phone, then reset) and stays for the next commands; shot writes a PNG of the window",
              c1 == 0 and d1["result"] == {"width": 390, "height": 844, "scale": 1, "touch": True}
              and c2 == 0 and (d2["result"]["page"]["width"], d2["result"]["page"]["height"], d2["result"]["page"]["touch"], d2["result"]["page"]["compact"]) == (390, 844, True, True)
              and c3 == 0 and d3["result"] == {"reset": True} and c4 == 0 and d4["result"]["page"]["compact"] is False and d4["result"]["page"]["width"] != 390
              and c5 == 0 and d5["result"]["written"] == shot and png(shot) and d5["result"]["bytes"] == os.path.getsize(shot) > 0
              and c6 == 0 and png(full) and d6["result"]["bytes"] == os.path.getsize(full) > 0, [d1, d2["result"]["page"], d3, d4["result"]["page"], d5, d6])

        # ---- reload and the deadline
        c1, d1, _ = cli("reload")
        c2, d2, _ = cli("harness.status")
        c3, d3, _ = cli("harness.eval", "--timeout", "1", "--code", "await new Promise(done => setTimeout(done, 20000)); return 1")
        check("J8 reload loads the page again and attaches the harness; a command that does not answer within the time ends with exit 4",
              c1 == 0 and d1["result"]["url"] == page_url and c2 == 0 and d2["result"]["harness"]["attached"]["who"] == "cli" and d2["result"]["errors"] == 0
              and c3 == 4 and d3["ok"] is False and d3["error"]["code"] == "timeout", [c1, d1, c2, d2["result"]["harness"], c3, d3])

        # ---- close
        c1, d1, _ = cli("close")
        c2, d2, _ = cli("status")
        c3, d3, _ = cli("run.status")
        check("J9 close stops the window; the session is empty again",
              c1 == 0 and d1 == {"ok": True, "closed": ["window"]} and c2 == 0 and d2["window"] == {"running": False}
              and c3 == 3 and d3["error"]["code"] == "no_page", [c1, d1, c2, d2, c3, d3])
    finally:
        try:
            cli("close")
        except Exception:
            pass
        shutil.rmtree(tmp, ignore_errors=True)


# =====================================================================================================
# K — the bridge: a page the user opened, served by the local host, driven through it
# =====================================================================================================
def section_k(browser, base, pw=None):
    tmp = tempfile.mkdtemp(prefix="house-state-")
    cli = lambda *args, **kw: house_cli(tmp, *args, env={"HOUSE_WHO": "bridge-suite"}, **kw)
    ctx = ctx2 = None
    try:
        c, d, err = cli("serve", "--daemon", "--port", "0")
        url, token = d.get("url", ""), d.get("token", "")
        host = url.rstrip("/")
        J = lambda body: json.loads(body or b"{}")
        get = lambda path, headers=None: http(host + path, headers=headers)
        post = lambda path, data=None, headers=None: http(host + path, method="POST", data=data, headers=headers)
        auth = {"X-House-Token": token}
        connected = "() => { const b = window.HAL_HARNESS.status().harness.bridge; return !!b && b.state === 'connected'; }"

        # ---- the host
        s, h, b = get("/")
        s2, _, _ = get("/index.html")
        s3, _, b3 = get("/nope")
        check("K1 serve --daemon starts the local host on a free loopback port and serves the built page",
              c == 0 and d["ok"] is True and url.startswith("http://127.0.0.1:") and d["lanUrls"] == [] and len(token) >= 16
              and s == 200 and h["content-type"].startswith("text/html") and b == SRC.read_bytes() and s2 == 200
              and s3 == 404 and J(b3)["error"]["code"] == "not_found", [c, d, err[-200:], s, len(b), s3])
        s, h, b = get("/session")
        s2, _, b2 = get("/session", {"Origin": "http://evil.example"})
        s3, _, _ = get("/session", {"Origin": "null"})
        s4, _, _ = get("/session", {"Origin": host})
        e1, h1, b1 = get("/events?token=" + token + "x&page=p")
        e2, _, _ = get("/events?token=" + token)
        e3, _, _ = get("/events?page=p")
        check("K2 the token opens the bridge of this machine only: /session answers without CORS and refuses another origin; /events wants the token and a page id",
              s == 200 and J(b) == {"token": token, "version": 1} and "access-control-allow-origin" not in h
              and s2 == 403 and J(b2)["error"]["code"] == "forbidden_origin" and s3 == 200 and s4 == 200
              and e1 == 401 and J(b1)["error"]["code"] == "bad_token" and h1.get("access-control-allow-origin") == "*"
              and e2 == 400 and e3 == 401, [s, h, s2, b2, s3, s4, e1, e2, e3])
        o1 = http(host + "/cmd", method="OPTIONS")
        o2 = http(host + "/events", method="OPTIONS")
        o3 = http(host + "/result", method="OPTIONS")
        p1, _, _ = post("/cmd", json.dumps({"name": "run.status", "args": {}}).encode())
        p2, _, _ = post("/cmd", b'{"name":"run.status","args":{},"page":null}', {"X-House-Token": "0" * 32})
        p3, _, b3 = post("/result?token=" + token + "&page=nope", b'{"id":1,"ok":true}')
        p4, _, _ = get("/pages")
        p5, _, b5 = get("/pages", auth)
        p6, _, _ = post("/shutdown")
        p7, _, b7 = http(host + "/pages", headers={"Host": "evil.example"})
        stream = urllib.request.urlopen(host + "/events?token=" + token + "&page=zz", timeout=10)
        l1, l2 = stream.readline().decode().strip(), stream.readline().decode().strip()
        stream.close()
        check("K3 the endpoints answer what the protocol says: /cmd, /pages and /shutdown want the token, /result wants a connected page, no preflight for /cmd, no foreign Host, a hello on the stream",
              o1[0] == 403 and o2[0] == 204 and o2[1].get("access-control-allow-origin") == "*" and o3[0] == 204
              and p1 == 401 and p2 == 401 and p3 == 404 and J(b3)["error"]["code"] == "no_page" and p4 == 401 and p5 == 200 and J(b5) == {"pages": []}
              and p6 == 401 and p7 == 403 and J(b7)["error"]["code"] == "forbidden_host"
              and l1 == "event: hello" and json.loads(l2[len("data: "):]) == {"page": "zz", "version": 1}, [o1[0], o2[0], o3[0], p1, p2, p3, p4, p5, p6, p7, l1, l2])

        # ---- the page the user opened
        ctx, P = open_page(browser, url=url)
        page = P.page
        page.wait_for_function(connected, timeout=15000)
        c1, d1, _ = cli("pages")
        pid = d1["pages"][0]["id"] if d1.get("pages") else None
        c2, d2, _ = cli("run.status")
        c3, d3, _ = cli("harness.status")
        check("K4 a page the user opened, served by the host, connects to the bridge by itself: it is listed, and the commands reach it",
              c1 == 0 and len(d1["pages"]) == 1 and d1["pages"][0]["kind"] == "bridge" and (d1["pages"][0]["vw"], d1["pages"][0]["vh"]) == (1440, 900) and d1["pages"][0]["label"]
              and c2 == 0 and d2["result"]["tick"] == 0 and c3 == 0 and d3["result"]["harness"]["attached"]["via"] == "bridge"
              and d3["result"]["harness"]["bridge"]["page"] == pid and d3["result"]["page"]["url"] == url, [d1, d2, d3["result"]["harness"]])
        c1, d1, _ = cli("harness.attach", '{"who":"bridge-suite"}')
        c2, d2, _ = cli("agents.get", "--id", "atlas")
        c3, d3, _ = cli("run.step", '{"n": 2}')
        page.click("#btnStep"); P.idle()                # the user, in the page
        c4, d4, _ = cli("harness.status")
        c5, d5, _ = cli("harness.activity", '{"n": 3}')
        check("K5 the bridge drives the page the user opened: the commands answer, the strip shows who drives, and what the user does is told to the harness",
              c1 == 0 and d1["result"]["attached"]["who"] == "bridge-suite" and "bridge-suite" in page.evaluate(STRIP_JS)["who"]
              and c2 == 0 and d2["result"]["id"] == "atlas" and c3 == 0 and d3["result"]["ticks_done"] == 2
              and c4 == 0 and d4["result"]["world"]["tick"] == 3 and [(u["kind"], u["detail"]) for u in d4["result"]["user"]] == [("click", "#btnStep")]
              and c5 == 0 and [a["via"] for a in d5["result"]] == ["bridge"] * 3, [d1, d2["result"]["id"], d3, d4["result"]["user"], d5])

        # ---- a second page, opened from a file with the address the command line prints
        ctx2, P2 = open_page(browser, url="file://" + str(SRC) + "?bridge=" + host + "&token=" + token)
        P2.page.wait_for_function(connected, timeout=15000)
        c1, d1, _ = cli("pages")
        ids = [p["id"] for p in d1["pages"]]
        c2, d2, _ = cli("run.status")
        c3, d3, _ = cli("run.status", "--page", pid)
        c4, d4, _ = cli("use", pid)
        c5, d5, _ = cli("shot", os.path.join(tmp, "x.png"))
        c6, d6, _ = cli("click", "#btnStep")
        c7, d7, _ = cli("use", ids[-1])
        c8, d8, _ = cli("run.status")
        c9, d9, _ = cli("use", "window")
        check("K6 a second page opened from a file joins the bridge with its token (which leaves the address bar): two pages make a command ambiguous (exit 2) until one is named or chosen; a screenshot and a real click need the window",
              "token" not in P2.page.url and c1 == 0 and len(ids) == 2 and pid in ids
              and c2 == 2 and d2["error"]["code"] == "ambiguous_page" and sorted(d2["error"]["pages"]) == sorted(ids)
              and c3 == 0 and d3["result"]["tick"] == 3 and c4 == 0 and d4["current"] == pid
              and c5 == 2 and d5["error"]["code"] == "no_screenshot" and c6 == 2 and d6["error"]["code"] == "window_only"
              and c7 == 0 and d7["current"] == ids[-1] and c8 == 0 and d8["result"]["tick"] == 0
              and c9 == 3 and d9["error"]["code"] == "no_page", [P2.page.url, ids, c2, d2, c3, c5, d5, c6, d6, c7, d7, c8, c9, d9])

        # ---- the deadline, and a page that goes away
        c1, d1, _ = cli("harness.eval", "--timeout", "1", "--code", "await new Promise(done => setTimeout(done, 20000)); return 1", "--page", pid)
        _, _, before = get("/pages", auth)
        proc = house_popen(tmp, "harness.eval", "--timeout", "30", "--code", "await new Promise(done => setTimeout(done, 20000)); return 1", "--page", pid)
        in_flight = False
        for _ in range(150):
            s, _, b = get("/pages", auth)
            mine = [p for p in (J(b).get("pages") or []) if p["id"] == pid]
            if s == 200 and mine and mine[0]["lastCmdAt"] != [p for p in J(before)["pages"] if p["id"] == pid][0]["lastCmdAt"]:
                in_flight = True
                break
            time.sleep(0.1)
        ctx.close(); ctx = None
        out, err = proc.communicate(timeout=60)
        try:
            gone = json.loads(out)
        except Exception:
            gone = {"_stdout": out[-300:], "_stderr": err[-300:]}
        check("K7 a command that does not answer in time ends with exit 4; a page that goes away while a command is in flight ends with exit 5",
              c1 == 4 and d1["error"]["code"] == "timeout" and in_flight and proc.returncode == 5 and gone.get("ok") is False and (gone.get("error") or {}).get("code") == "page_gone",
              [c1, d1, in_flight, proc.returncode, gone])

        # ---- close the host
        c1, d1, _ = cli("pages")
        c2, d2, _ = cli("close", "host")
        P2.page.wait_for_function("() => window.HAL_HARNESS.status().harness.bridge.state === 'closed'", timeout=10000)
        left = P2.page.evaluate(STRIP_JS)
        c3, d3, _ = cli("status")
        c4, d4, _ = cli("run.status")
        c5, d5, _ = cli("close", "all")
        check("K8 close host stops the bridge and leaves the page of the user as it was: the strip is gone, and the session is empty",
              c1 == 0 and [p["id"] for p in d1["pages"]] == [ids[-1]] and c2 == 0 and d2 == {"ok": True, "closed": ["host"]}
              and left["hidden"] is True and c3 == 0 and d3["host"] == {"running": False} and c4 == 3 and d4["error"]["code"] == "no_page"
              and c5 == 0 and d5 == {"ok": True, "closed": []}, [d1, d2, left["hidden"], d3, c4, d4, d5])
    finally:
        for c_ in (ctx, ctx2):
            if c_ is not None:
                try:
                    c_.close()
                except Exception:
                    pass
        try:
            cli("close", "all")
        except Exception:
            pass
        shutil.rmtree(tmp, ignore_errors=True)


# =====================================================================================================
# L — HOUSE_HEADED=1 opens the window of the suites
# =====================================================================================================
def section_l(browser, base, pw=None):
    display = bool(os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY"))

    # ---- the switch, without a browser: what launch() asks for
    code = r'''
import importlib, json, os, sys
sys.path.insert(0, sys.argv[1])
import browser
class Fake:
    def __init__(self):
        self.chromium = self
    def launch(self, **kw):
        return {"headless": kw.get("headless", False), "args": kw.get("args")}
out = {}
for value in sys.argv[2:]:
    os.environ["HOUSE_HEADED"] = value
    importlib.reload(browser)
    out[value] = {"headed": browser.HEADED, "launch": browser.launch(Fake(), args=["--x"])}
print(json.dumps(out))
'''
    env = {k: v for k, v in os.environ.items() if k != "HOUSE_HEADED"}
    p = subprocess.run([sys.executable, "-c", code, str(HERE), "", "0", "false", "no", "off", "1", "yes", "on", "TRUE", " 1 "],
                       env=env, capture_output=True, text=True, timeout=120)
    try:
        res = json.loads(p.stdout)
    except Exception:
        res = {"_stdout": p.stdout[-400:], "_stderr": p.stderr[-400:]}
    off, on = ("", "0", "false", "no", "off"), ("1", "yes", "on", "TRUE", " 1 ")
    check("L1 the switch: HOUSE_HEADED=1 (yes, on, TRUE) opens the window of the suites; unset, 0, false, no and off keep it headless",
          all(res.get(v, {}).get("launch") == {"headless": True, "args": ["--x"]} and res[v]["headed"] is False for v in off)
          and all(res.get(v, {}).get("launch") == {"headless": False, "args": ["--x"]} and res[v]["headed"] is True for v in on), [res, p.stderr[-300:]])

    # ---- the browser of this run
    page = browser.new_page()
    ua = page.evaluate("() => navigator.userAgent")
    page.close()
    check("L2 the browser of this run is the one the switch asks for: a visible window with HOUSE_HEADED=1, headless without it",
          ("Headless" not in ua) is HEADED, [HEADED, ua])

    # ---- every suite goes through the helper
    suites = sorted(HERE.glob("test_*.py"))
    text = {f.name: f.read_text() for f in suites}
    launch_call = "chromium" + ".launch"          # built here, so that this file does not match itself
    direct = [n for n, t in text.items() if launch_call in t]
    own = [n for n, t in text.items() if "sync_playwright" in t or launch_call in t]
    missing = [n for n in own if "from browser import" not in text[n]]
    check("L3 every suite that opens a browser goes through the one helper: none launches Chromium itself",
          direct == [] and missing == [] and len(own) >= 18 and launch_call in (HERE / "browser.py").read_text(), [direct, missing, len(own), len(suites)])

    # ---- the window of the command line, when a window can be opened
    if HEADED and display:
        tmp = tempfile.mkdtemp(prefix="house-state-")
        env = {"HOUSE_BROWSER": pw.chromium.executable_path}
        try:
            c1, d1, _ = house_cli(tmp, "open", env=env)
            c2, d2, _ = house_cli(tmp, "status", env=env)
            c3, d3, _ = house_cli(tmp, "harness.eval", "--code", "return navigator.userAgent", env=env)
            c4, d4, _ = house_cli(tmp, "close", env=env)
            check("L4 with a display, the window of the command line is visible unless it is asked to be headless",
                  c1 == 0 and c2 == 0 and d2["window"]["headless"] is False and c3 == 0 and "Headless" not in d3["result"]
                  and c4 == 0 and d4["closed"] == ["window"], [c1, d1, d2["window"], c3, d3, c4, d4])
        finally:
            try:
                house_cli(tmp, "close", env=env)
            except Exception:
                pass
            shutil.rmtree(tmp, ignore_errors=True)
    else:
        skip("L4", "the window of the command line is opened only with HOUSE_HEADED=1 and a display")


# the run
# =====================================================================================================
REGISTRY: set[str] = set()


def main() -> int:
    srv = fake_openrouter.serve(0, slow_seconds=4)
    base = "http://127.0.0.1:%d/v1" % srv.server_address[1]
    order = list("ABCDEFGHIJKL")
    with sync_playwright() as pw:
        browser = launch(pw, args=["--allow-file-access-from-files"])
        ctx, P = open_page(browser)
        REGISTRY.update(c["name"] for c in P.ok("harness.commands"))
        ctx.close()
        for letter in order:
            fn = globals().get("section_" + letter.lower())
            if letter not in SECTIONS or fn is None:
                continue
            print("\n── " + letter + " ──", flush=True)
            try:
                fn(browser, base, pw)
            except SuiteError as e:
                check("section " + letter + " ran to the end", False, str(e))
            except Exception as e:  # a section that breaks is a failure; the others still run
                check("section " + letter + " ran to the end", False, repr(e))
        browser.close()
    srv.shutdown()

    if "Z" in SECTIONS:
        print("\n── Z ──", flush=True)
        check("Z1 no page error during the whole run", not PAGE_ERRORS, PAGE_ERRORS[:3])
        if all(x in SECTIONS for x in "ABCDEFGHI"):
            check("Z2 every command of the registry was called in this run", REGISTRY <= CALLED, sorted(REGISTRY - CALLED))
    print("=" * 78)
    ok = sum(1 for _, o, _ in CHECKS if o)
    for name, o, detail in CHECKS:
        if not o:
            print("FAIL  %-70s %s" % (name[:70], short(detail, 120)))
    print("%d/%d checks green" % (ok, len(CHECKS)))
    for s in SKIPS:
        print("skipped: " + s)
    return 0 if ok == len(CHECKS) else 1


if __name__ == "__main__":
    raise SystemExit(main())
