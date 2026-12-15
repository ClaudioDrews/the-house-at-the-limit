#!/usr/bin/env python3
"""Build provenance: code_hash is stable across version-only bumps.

Builds the artifact in a temporary tree (copy of src/, build/ and package.json)
with the current version and then with a different package.json version:
engine_hash must change and code_hash must stay the same. A missing
@CODE_HASH@ marker must fail the build.

Usage: python3 tests/test_provenance.py
"""
import hashlib
import json
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
CHECKS: list[tuple[str, bool, str]] = []


def check(name, ok, detail=""):
    CHECKS.append((name, bool(ok), str(detail)))
    print(("PASS  " if ok else "FAIL  ") + name + (("  ::  " + str(detail)) if detail != "" else ""), flush=True)


def script_of(html):
    blocks = re.findall(r"<script>(.*?)</script>", html, re.S)
    candidates = [b for b in blocks if "class Engine" in b]
    return max(candidates, key=len) if candidates else ""


def engine_hash_of(html):
    script = script_of(html)
    return hashlib.sha256(script.encode("utf-8")).hexdigest() if script else None


def code_hash_of(html):
    m = re.search(r"CODE_HASH\s*=\s*'([0-9a-f]{64})'", html)
    return m.group(1) if m else None


def version_of(html):
    m = re.search(r"INSTRUMENT_VERSION\s*=\s*'([^']+)'", script_of(html))
    return m.group(1) if m else None


def copy_tree(tmp):
    shutil.copytree(ROOT / "src", tmp / "src")
    shutil.copytree(ROOT / "build", tmp / "build")
    shutil.copy2(ROOT / "package.json", tmp / "package.json")


def build(tmp):
    proc = subprocess.run(["node", str(tmp / "build" / "build.mjs")], cwd=str(tmp),
                          capture_output=True, text=True, timeout=120)
    return proc, (tmp / "index.html")


def main():
    with tempfile.TemporaryDirectory(prefix="hal-provenance-") as td:
        tmp = pathlib.Path(td)
        copy_tree(tmp)
        proc, html_path = build(tmp)
        html1 = html_path.read_text(encoding="utf-8") if html_path.exists() else ""
        c1, v1, e1 = code_hash_of(html1), version_of(html1), engine_hash_of(html1)
        check("P1 the build produces code_hash in the artifact and in the manifest",
              proc.returncode == 0 and c1 is not None and "code_hash: CODE_HASH" in script_of(html1),
              proc.stderr[-200:] if proc.returncode else (c1 or "missing"))
        check("P2 the artifact carries the package.json version",
              v1 == json.loads((tmp / "package.json").read_text(encoding="utf-8"))["version"],
              "%r" % v1)

        pkg_path = tmp / "package.json"
        pkg = json.loads(pkg_path.read_text(encoding="utf-8"))
        pkg["version"] = "99.9.9"
        pkg_path.write_text(json.dumps(pkg, indent=2) + "\n", encoding="utf-8")
        proc2, html2_path = build(tmp)
        html2 = html2_path.read_text(encoding="utf-8") if html2_path.exists() else ""
        c2, v2, e2 = code_hash_of(html2), version_of(html2), engine_hash_of(html2)
        check("P3 the code_hash stays the same across a version-only bump",
              proc2.returncode == 0 and c1 is not None and c1 == c2,
              json.dumps({"first": c1, "second": c2}))
        check("P4 engine_hash still identifies the bundle and changes with the version",
              e1 is not None and e2 is not None and e1 != e2 and v2 == "99.9.9",
              json.dumps({"first": e1, "second": e2, "version": v2}))

        version_js = (tmp / "src" / "version.js").read_text(encoding="utf-8")
        version_js = version_js.replace("export const CODE_HASH = '@CODE_HASH@';",
                                        "export const CODE_HASH = 'fixed';")
        (tmp / "src" / "version.js").write_text(version_js, encoding="utf-8")
        proc3, _ = build(tmp)
        check("P5 a missing @CODE_HASH@ marker fails the build",
              proc3.returncode != 0 and "code hash marker" in (proc3.stderr + proc3.stdout),
              (proc3.stderr or proc3.stdout)[-300:])

    print("=" * 78)
    ok = sum(1 for _, o, _ in CHECKS if o)
    for name, o, detail in CHECKS:
        print("%s %-70s %s" % ("OK  " if o else "FAIL", name[:70], detail[:90]))
    print("=" * 78)
    print("%d/%d checks green" % (ok, len(CHECKS)))
    return 0 if ok == len(CHECKS) else 1


if __name__ == "__main__":
    sys.exit(main())
