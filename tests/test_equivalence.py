#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Equivalence proof: the REBUILT single file must behave like the ORIGINAL one.

The repo keeps the original EN-10.3.1 single-file build under `reference/`.
This script runs the same P8 matrix against both files and compares the
resulting .halrun.json packages byte for byte.

What MUST be identical
----------------------
  * the canonical payload, once the volatile leaves are removed:
      - engine_hash   the engine code changed: that IS the refactor
      - code_hash     present only on the rebuild (normalized away)
      - run_id        wall clock
      - started_at    wall clock
  * every other field of the package

What is checked on both sides
----------------------------
  * sha256(canonical_payload) == manifest_hash  (the engine's own integrity
    guarantee still holds after the refactor)

For a fork package (P8.4) the parent manifest hash and the parent run id are
normalised too: they embed the parent's engine hash. The fork's state content
and its deltas are compared separately and must be identical.

Usage: python3 tests/test_equivalence.py [--html index.html] [--reference reference/....html]

Status (2026-12-13)
-------------------
Historical, no longer a gate (decision D2 in docs/WORK-PLAN.md): reference/
stays as a baseline of record and this suite can be run on demand, but the
engine is now expected to change. The regression suites are the gate.
"""
from __future__ import annotations

import hashlib
import json
import pathlib
import subprocess
import sys

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
TOOLS = ROOT / "tools"

sys.path.insert(0, str(TOOLS))


def _pick(*cands):
    for c in cands:
        p = pathlib.Path(c)
        if p.exists():
            return p
    return pathlib.Path(cands[0])


DEFAULT_HTML = _pick(ROOT / "index.html")
DEFAULT_REF = _pick(ROOT / "reference" / "house-at-the-limit-EN-10.3.1.html")
WORK = ROOT / "packages" / "equivalence"

VOLATILE_PAYLOAD = ("engine_hash", "code_hash", "run_id", "started_at", "instrument_version", "engine_version")
VOLATILE_PKG = ("run_id", "started_at", "exported_at", "instrument_version", "engine_version")

CHECKS: list[tuple[str, bool, str]] = []


def check(name, ok, detail=""):
    CHECKS.append((name, bool(ok), str(detail)))


def strip(obj, keys):
    if isinstance(obj, dict):
        return {k: ("<volatile>" if k in keys else strip(v, keys)) for k, v in obj.items()}
    if isinstance(obj, list):
        return [strip(v, keys) for v in obj]
    return obj


def strip_timing(obj):
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            if k in ("latency_ms", "t", "cost", "duration_ms", "created"):
                out[k] = "<volatile>"
            elif k == "id" and str(v).startswith("chatcmpl"):
                out[k] = "<volatile>"
            elif k == "endpoint" and isinstance(v, str):
                out[k] = v.rsplit(":", 1)[0] + ":<port>" if ":" in v else v
            else:
                out[k] = strip_timing(v)
        return out
    if isinstance(obj, list):
        return [strip_timing(v) for v in obj]
    return obj


def strip_fork_hash(obj):
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            if k == "fork_of" and isinstance(v, dict):
                v = dict(v)
                v["manifest_hash"] = "<volatile>"
                v["run_id"] = "<volatile>"
            out[k] = strip_fork_hash(v)
        return out
    if isinstance(obj, list):
        return [strip_fork_hash(v) for v in obj]
    return obj


def diff_paths(x, y, path="", out=None, limit=15):
    out = [] if out is None else out
    if len(out) >= limit:
        return out
    if type(x) is not type(y):
        out.append("%s: %s vs %s" % (path, str(x)[:60], str(y)[:60]))
        return out
    if isinstance(x, dict):
        for k in sorted(set(x) | set(y)):
            if k not in x:
                out.append("%s.%s: only in the rebuild" % (path, k))
            elif k not in y:
                out.append("%s.%s: only in the reference" % (path, k))
            else:
                diff_paths(x[k], y[k], "%s.%s" % (path, k), out, limit)
    elif isinstance(x, list):
        if len(x) != len(y):
            out.append("%s: length %d vs %d" % (path, len(x), len(y)))
            return out
        for i, (u, v) in enumerate(zip(x, y)):
            diff_paths(u, v, "%s[%d]" % (path, i), out, limit)
    elif x != y:
        out.append("%s: %r vs %r" % (path, str(x)[:70], str(y)[:70]))
    return out


def run_matrix(html, out_dir):
    """Run the P8 matrix against `html` with the local reference model."""
    out_dir.mkdir(parents=True, exist_ok=True)
    runner = TOOLS / "run_p8_matrix.py"
    proc = subprocess.run(
        [sys.executable, str(runner), str(html), "--out", str(out_dir)],
        capture_output=True, text=True, timeout=1800,
    )
    if proc.returncode != 0:
        print(proc.stdout[-3000:])
        print(proc.stderr[-3000:], file=sys.stderr)
    return proc.returncode == 0


def main() -> int:
    args = sys.argv[1:]
    html = DEFAULT_HTML
    ref = DEFAULT_REF
    if "--html" in args:
        html = pathlib.Path(args[args.index("--html") + 1])
    if "--reference" in args:
        ref = pathlib.Path(args[args.index("--reference") + 1])

    print("reference build:", ref)
    print("rebuilt  build:", html)
    print()
    if not ref.exists():
        print("missing the reference build:", ref)
        return 1
    if not html.exists():
        print("missing the rebuilt artifact:", html, "(run `npm run build` first)")
        return 1

    ref_dir = WORK / "reference"
    new_dir = WORK / "rebuilt"
    print("running the matrix against the reference build ...")
    check("A1 the matrix runs against the reference build", run_matrix(ref, ref_dir))
    print("running the matrix against the rebuilt build ...")
    check("A2 the matrix runs against the rebuilt build", run_matrix(html, new_dir))

    names = sorted(p.name for p in ref_dir.glob("*.halrun.json"))
    check("A3 the reference run produced the 9 packages", len(names) == 9, len(names))
    if len(names) != 9:
        for name, o, detail in CHECKS:
            print("%s %-70s %s" % ("OK  " if o else "FAIL", name[:70], str(detail)[:90]))
        return 1

    for name in names:
        a = json.loads((ref_dir / name).read_text(encoding="utf-8"))
        b = json.loads((new_dir / name).read_text(encoding="utf-8"))

        ia = hashlib.sha256(a["canonical_payload"].encode("utf-8")).hexdigest() == a["manifest_hash"]
        ib = hashlib.sha256(b["canonical_payload"].encode("utf-8")).hexdigest() == b["manifest_hash"]
        check("%s · the manifest integrity holds on both sides" % name.split("__")[0], ia and ib)

        pa = strip(json.loads(a["canonical_payload"]), VOLATILE_PAYLOAD)
        pb = strip(json.loads(b["canonical_payload"]), VOLATILE_PAYLOAD)
        for p in (pa, pb):
            p.pop("code_hash", None)
        check("%s · the canonical payload is identical" % name.split("__")[0], pa == pb)

        na = strip_fork_hash(strip_timing(strip(a, VOLATILE_PKG)))
        nb = strip_fork_hash(strip_timing(strip(b, VOLATILE_PKG)))
        for d in (na, nb):
            d.pop("canonical_payload", None)
            d.pop("manifest_hash", None)
            if isinstance(d.get("run_manifest"), dict):
                d["run_manifest"].pop("engine_hash", None)
                d["run_manifest"].pop("code_hash", None)
        is_fork = bool((a.get("final_state") or {}).get("meta", {}).get("fork_of"))
        if is_fork:
            # the fork's state hashes cover the parent manifest hash, which
            # carries the engine hash; the state CONTENT must still match.
            na.pop("state_hashes", None)
            nb.pop("state_hashes", None)
            check("%s · the fork state and deltas are identical" % name.split("__")[0],
                  strip_fork_hash(a.get("final_state")) == strip_fork_hash(b.get("final_state"))
                  and strip_fork_hash(a.get("deltas")) == strip_fork_hash(b.get("deltas")))
        diffs = diff_paths(na, nb)
        check("%s · the whole package is identical" % name.split("__")[0], not diffs, diffs[:3])

    print("=" * 78)
    ok = sum(1 for _, o, _ in CHECKS if o)
    for name, o, detail in CHECKS:
        print("%s %-70s %s" % ("OK  " if o else "FAIL", name[:70], str(detail)[:90]))
    print("=" * 78)
    print("%d/%d checks green" % (ok, len(CHECKS)))
    return 0 if ok == len(CHECKS) else 1


if __name__ == "__main__":
    raise SystemExit(main())
