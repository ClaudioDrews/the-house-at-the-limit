#!/usr/bin/env python3
"""
The bundler's guardrails (Phase 1, item 1): layering and unused imports.

It runs build/bundle.mjs over small fixture trees in a temporary directory and
checks what the build accepts and what it refuses. No browser, no network.
Usage: python3 tests/test_bundler.py
"""
import json
import pathlib
import subprocess
import sys
import tempfile

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
BUNDLE = (ROOT / 'build' / 'bundle.mjs').as_uri()
RESULTS = []

HARNESS = """
import { bundle } from BUNDLE_URL;
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const cases = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const out = cases.map(files => {
  const root = mkdtempSync(join(tmpdir(), 'hal-bundle-'));
  try {
    for (const [rel, src] of Object.entries(files)) {
      mkdirSync(dirname(join(root, rel)), { recursive: true });
      writeFileSync(join(root, rel), src);
    }
    const js = bundle({ srcRoot: root, entry: 'main.js' });
    return { ok: true, bytes: js.length };
  } catch (e) {
    return { ok: false, message: String(e.message) };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
process.stdout.write(JSON.stringify(out));
""".replace('BUNDLE_URL', json.dumps(BUNDLE))

# (name, files, expected to bundle, text expected in the failure)
CASES = [
    ("a clean tree bundles", {
     "main.js": "import { a } from './engine/a.js';\nimport { w } from './world/w.js';\nconsole.log(a, w);\n",
     "engine/a.js": "export const a = 1;\nexport const b = 2;\n",
     "world/w.js": "import { b } from './../engine/a.js';\nexport const w = b;\n"
    }, True, None),
    ("engine/ importing app/ is refused", {
     "main.js": "import { a } from './engine/a.js';\nconsole.log(a);\n",
     "engine/a.js": "import { x } from './../app/x.js';\nexport const a = x;\n",
     "app/x.js": "export const x = 1;\n"
    }, False, "engine/a.js imports app/"),
    ("world/ importing app/ is refused", {
     "main.js": "import { w } from './world/w.js';\nconsole.log(w);\n",
     "world/w.js": "import { x } from './../app/x.js';\nexport const w = x;\n",
     "app/x.js": "export const x = 1;\n"
    }, False, "world/w.js imports app/"),
    ("app/ importing engine/ is allowed", {
     "main.js": "import { a } from './app/x.js';\nconsole.log(a);\n",
     "app/x.js": "import { a } from './../engine/a.js';\nexport const x = a;\n",
     "engine/a.js": "export const a = 1;\nexport const b = 2;\n"
    }, True, None),
    ("an unused named import is refused", {
     "main.js": "import { a, b } from './engine/a.js';\nconsole.log(a);\n",
     "engine/a.js": "export const a = 1;\nexport const b = 2;\n"
    }, False, "unused import(s)"),
    ("an unused namespace import is refused", {
     "main.js": "import * as ns from './engine/a.js';\nconsole.log('ok');\n",
     "engine/a.js": "export const a = 1;\nexport const b = 2;\n"
    }, False, "\"ns\""),
    ("a name used inside a template literal counts as used", {
     "main.js": "import { a } from './engine/a.js';\nconsole.log(`value ${a}`);\n",
     "engine/a.js": "export const a = 1;\nexport const b = 2;\n"
    }, True, None),
    ("a name re-exported in an export list counts as used", {
     "main.js": "import { a } from './engine/a.js';\nexport { a };\n",
     "engine/a.js": "export const a = 1;\nexport const b = 2;\n"
    }, True, None),
    ("a name that only appears in a comment or a string is unused", {
     "main.js": "import { a } from './engine/a.js';\n// a is mentioned here\nconst s = 'a';\nconsole.log(s);\n",
     "engine/a.js": "export const a = 1;\nexport const b = 2;\n"
    }, False, "\"a\""),
    ("a property access with the same name is not a use", {
     "main.js": "import { a } from './engine/a.js';\nconst o = { x: 1 };\nconsole.log(o.a);\n",
     "engine/a.js": "export const a = 1;\nexport const b = 2;\n"
    }, False, "\"a\""),
    ("a name that only appears as a property key is tolerated", {
     "main.js": "import { a } from './engine/a.js';\nconst o = { a: 1 };\nconsole.log(o.a);\n",
     "engine/a.js": "export const a = 1;\nexport const b = 2;\n"
    }, True, None),
    ("an import shadowed by a local declaration is not reported", {
     "main.js": "import { esc } from './engine/a.js';\nfunction f() { let esc = false; esc = true; return esc; }\nconsole.log(f());\n",
     "engine/a.js": "export const esc = 1;\n"
    }, True, None),
]


def check(name, ok, detail=''):
    RESULTS.append({'name': name, 'ok': bool(ok), 'detail': str(detail)})
    print(('PASS  ' if ok else 'FAIL  ') + name + (('  ::  ' + str(detail)) if detail != '' else ''), flush=True)


def main():
    with tempfile.TemporaryDirectory(prefix='hal-bundler-') as tmp:
        d = pathlib.Path(tmp)
        (d / 'harness.mjs').write_text(HARNESS, encoding='utf-8')
        (d / 'cases.json').write_text(json.dumps([c[1] for c in CASES]), encoding='utf-8')
        proc = subprocess.run(['node', str(d / 'harness.mjs'), str(d / 'cases.json')],
                              capture_output=True, text=True, cwd=tmp)
    if proc.returncode != 0:
        print(proc.stdout[-2000:]); print(proc.stderr[-4000:])
        check('the bundler harness runs', False, 'node exited with %d' % proc.returncode)
        return 1
    out = json.loads(proc.stdout)
    for (name, _files, want_ok, needle), got in zip(CASES, out):
        if want_ok:
            check(name, got['ok'] is True, got.get('message', '')[:200])
        else:
            check(name, got['ok'] is False and needle in got.get('message', ''), got.get('message', '')[:200])
    ok = sum(1 for r in RESULTS if r['ok'])
    print('\n=== %d/%d checks OK ===' % (ok, len(RESULTS)))
    return 0 if ok == len(RESULTS) else 1


if __name__ == '__main__':
    sys.exit(main())
