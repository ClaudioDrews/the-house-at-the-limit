#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
State hashes of every shipped world, for before/after comparisons.

Loads each world in the instrument (headless Chromium), runs it with its own
controllers (bots, scripted extras, mock tapes), and records:

  hash          sha256 of the canonical state (what Engine.stateHash() returns)
  hash_no_meta  HL.behaviourHash of the state without meta: the behaviour, without
                the declarations a migration may add
  hash_behaviour  HL.behaviourHash of the state: without meta and without the ceilings
                a migration may declare on a controller (controller.architectureLimits)
  meta          the whole meta object, to see exactly which declarations changed

Worlds covered:
  catalog   every protocol of CATALOG_INDEX
  scenario  the standalone scenarios of the pilot module (house, whisper, ...)
  pilot     every arm of the P8 calibration pilot, with its tape
  episode   every house-mode protocol mounted in the default house

Usage:
  python3 tools/catalog_state.py --label before
  python3 tools/catalog_state.py --label after --compare .venv/logs/catalog-state-before.json

The default output is .venv/logs/catalog-state-<label>.json (not committed).
No network, no credential: bots and embedded tapes only.
"""
from __future__ import annotations

import argparse
import json
import pathlib
import sys

from playwright.sync_api import sync_playwright

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent

EXTRA_SCENARIOS = ['house', 'whisper', 'die', 'meeting', 'names', 'levers', 'inversion']

# Runs one world in the page and returns its record.
RUN_ONE = """
async (job) => {
  const app = window.HAL_APP, HW = window.HL_WORLD, HL = window.HL;
  const out = { key: job.key, kind: job.kind, variant: job.variant || null, arm: job.arm || null, error: null };
  try {
    app.mockTape = [];
    if (job.kind === 'pilot') {
      app.loadWorld(app.p8Spec(job.key, job.variant), true);
      app.mockTape = app.p8Tape(job.tape);
      for (const a of Object.values(app.E.w.agents)) app.E.setController(a.id, { type: 'mock', provider: 'mock://tape' });
    } else {
      // an episode is a protocol mounted in the default house
      app.loadWorld(HW.scenario(job.kind === 'episode' ? 'house' : job.key), true);
    }
    const E = app.E;
    let n = job.ticks;
    if (job.kind === 'episode') {
      const src = job.arm ? HW.houseSource(job.key, { arm: job.arm }) : HW.houseSource(job.key);
      E.mountEpisode(src, {});
      if (!n) n = Math.min(80, Number(src.adapter && src.adapter.ticks) || 40);
    }
    if (!n) n = Math.min(60, Math.max(20, Number(E.w.meta.ticks) || 30));
    for (let t = 0; t < n; t++) { if (E.w.meta.ended) break; await app.sim.step(); }
    const snap = E.snapshot(true);
    out.ticks = E.w.meta.tick;
    out.ended = !!E.w.meta.ended;
    out.hash = E.stateHash();
    // The behaviour hashes come from the engine (HL.behaviourHash, decision D9). An artifact that
    // predates it falls back to the same computation here.
    if (typeof HL.behaviourHash === 'function') {
      out.hash_no_meta = HL.behaviourHash(snap, { ignore: ['meta'] });
      out.hash_behaviour = HL.behaviourHash(snap);
    } else {
      const bare = Object.assign({}, snap); delete bare.meta;
      out.hash_no_meta = HL.sha256(HL.canonicalSerialize(bare));
      // The same value as HL.behaviourHash(snap): the agents stay the list the snapshot holds
      // (an object with numeric keys serialises differently and would never compare equal).
      const beh = Object.assign({}, bare, { agents: (bare.agents || []).map(ag => {
        if (!ag || !ag.controller || !Object.prototype.hasOwnProperty.call(ag.controller, 'architectureLimits')) return ag;
        const c = Object.assign({}, ag.controller); delete c.architectureLimits;
        return Object.assign({}, ag, { controller: c });
      }) });
      out.hash_behaviour = HL.sha256(HL.canonicalSerialize(beh));
    }
    out.meta = snap.meta;
    out.counts = {
      rooms: Object.keys(snap.rooms || {}).length, entities: Object.keys(snap.entities || {}).length,
      agents: Object.keys(snap.agents || {}).length, rules: (snap.rules || []).length,
      decisions: (E.log.decisions || []).length, llm: (E.log.llm || []).length
    };
  } catch (e) { out.error = String(e && e.message || e); }
  return out;
}
"""

LIST_JOBS = """
(extra) => {
  const HW = window.HL_WORLD, jobs = [];
  for (const x of HW.CATALOG_INDEX || []) jobs.push({ key: x.key, kind: 'catalog' });
  for (const k of extra) jobs.push({ key: k, kind: 'scenario' });
  for (const row of HW.P8_PILOT || []) {
    jobs.push({ key: row.protocol, kind: 'pilot', variant: row.control, tape: row.tapeControl });
    jobs.push({ key: row.protocol, kind: 'pilot', variant: row.threat, tape: row.tapeThreat });
  }
  for (const x of HW.ALL_HOUSE_INDEX || []) jobs.push({ key: x.key, kind: 'episode', arm: x.arms ? x.arms[0] : null });
  return jobs;
}
"""


def name_of(job: dict) -> str:
    parts = [job['kind'], job['key']]
    if job.get('variant'):
        parts.append(str(job['variant']))
    if job.get('arm'):
        parts.append(str(job['arm']))
    return '/'.join(parts)


def record(html: pathlib.Path, ticks: int | None) -> dict:
    jobs_out = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_page()
        errs: list[str] = []
        page.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
        page.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' else None)
        page.goto(html.as_uri())
        page.wait_for_function('window.HAL_APP && window.HL && window.HL_WORLD', timeout=30000)
        jobs = page.evaluate(LIST_JOBS, EXTRA_SCENARIOS)
        for job in jobs:
            if ticks:
                job['ticks'] = ticks
            errs.clear()
            rec = page.evaluate(RUN_ONE, job)
            rec['name'] = name_of(job)
            rec['page_errors'] = list(errs)
            jobs_out.append(rec)
            flag = 'ERR ' if rec.get('error') else ('warn' if errs else 'ok  ')
            print(f"{flag} {rec['name']:<44} ticks={rec.get('ticks')} "
                  f"hash={str(rec.get('hash'))[:16]} no_meta={str(rec.get('hash_no_meta'))[:16]}"
                  + (f"  :: {rec['error']}" if rec.get('error') else '')
                  + (f"  :: {errs[:2]}" if errs else ''), flush=True)
        b.close()
    return {'html': str(html), 'worlds': jobs_out}


def compare(before: dict, after: dict) -> int:
    """The behaviour (state without meta and without controller declarations) must be identical; meta and the declarations on a controller may differ."""
    b = {w['name']: w for w in before['worlds']}
    a = {w['name']: w for w in after['worlds']}
    bad = 0
    for name in sorted(set(b) | set(a)):
        if name not in b or name not in a:
            print(f'DIFF {name}: present in only one recording'); bad += 1; continue
        x, y = b[name], a[name]
        if x.get('error') != y.get('error'):
            print(f'DIFF {name}: error {x.get("error")!r} -> {y.get("error")!r}'); bad += 1
        if x.get('ticks') != y.get('ticks') or x.get('ended') != y.get('ended'):
            print(f'DIFF {name}: ticks/ended {x.get("ticks")}/{x.get("ended")} -> {y.get("ticks")}/{y.get("ended")}'); bad += 1
        xb, yb = x.get('hash_behaviour'), y.get('hash_behaviour')
        if xb is not None and yb is not None:
            if xb != yb:
                print(f'DIFF {name}: behaviour changed (state without meta and without controller declarations differs)'); bad += 1
            elif x.get('hash_no_meta') != y.get('hash_no_meta'):
                print(f'     {name}: declaration changed on a controller (state without meta differs, behaviour does not)')
        elif x.get('hash_no_meta') != y.get('hash_no_meta'):
            print(f'DIFF {name}: behaviour changed (state without meta differs)'); bad += 1
        bm, am = x.get('meta') or {}, y.get('meta') or {}
        for k in sorted(set(bm) | set(am)):
            if bm.get(k) != am.get(k):
                print(f'     {name}: meta.{k}: {json.dumps(bm.get(k))[:90]} -> {json.dumps(am.get(k))[:90]}')
    print(f'\n{len(b)} worlds before, {len(a)} after, {bad} behaviour difference(s).')
    return 1 if bad else 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('html', nargs='?', default=str(ROOT / 'index.html'))
    ap.add_argument('--label', default='run')
    ap.add_argument('--out', default=None)
    ap.add_argument('--ticks', type=int, default=None, help='fixed number of ticks per world')
    ap.add_argument('--compare', default=None, help='a previous recording to compare with')
    args = ap.parse_args()
    html = pathlib.Path(args.html).resolve()
    out = pathlib.Path(args.out) if args.out else (ROOT / '.venv' / 'logs' / f'catalog-state-{args.label}.json')
    out.parent.mkdir(parents=True, exist_ok=True)
    rec = record(html, args.ticks)
    rec['label'] = args.label
    out.write_text(json.dumps(rec, indent=1, sort_keys=True, ensure_ascii=False), encoding='utf-8')
    n_err = sum(1 for w in rec['worlds'] if w.get('error'))
    print(f'\n{len(rec["worlds"])} worlds recorded, {n_err} with an error -> {out}')
    if args.compare:
        return compare(json.loads(pathlib.Path(args.compare).read_text(encoding='utf-8')), rec)
    return 1 if n_err else 0


if __name__ == '__main__':
    sys.exit(main())
