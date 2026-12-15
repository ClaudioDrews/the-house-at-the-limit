#!/usr/bin/env node
/**
 * The test runner: `npm test`.
 *
 * It runs, in order:
 *   1. the build (so the tests always exercise a fresh index.html)
 *   2. the P8 matrix over real HTTP  -> produces packages/matrix-http/
 *   3. every verification suite in tests/, in the order of the release notes:
 *
 *      suite                            checks   comes from
 *      tests/test_bundler.py               12    Phase 1: the bundler's guardrails
 *      tests/test_schema.py                27    Phase 1: the world schema
 *      tests/test_provenance.py             5    build provenance: code_hash and engine_hash
 *      tests/test_mouldability.py         208    Phase 1: patches, the linter, fuzz, round trip, permissive defaults, immersion, spatial truth, no drift; Phase 1b: controller architecture limits; Phase 1c: the declarations the engine needs or warns about, the ceilings that used to be the engine's, the behaviour hash
 *      tests/test_regression_core.py       26    EN-10.2.3a regression
 *      tests/test_regression_resume.py     20    EN-10.2.3a regression
 *      tests/test_regression_capabilities.py 21  EN-10.2.3a regression
 *      tests/test_regression_limits.py     29    EN-10.2.3a regression
 *      tests/test_regression_turnmode.py   19    EN-10.2.3a regression
 *      tests/test_regression_matrix_runner.py 10 EN-10.2.3a regression
 *      tests/test_openrouter.py            48    EN-10.2.4 regression
 *      tests/test_invariance.py            13    invariance
 *      tests/test_views.py                 43    Phase 1d: the free camera (mouse, keyboard, pad, two fingers), first person and third person
 *      tests/test_layout.py                98    Phase 1e: phones and desktops (one bar, touch targets, SETTINGS, side by side)
 *      tests/test_experiment.py            52    Phase 1f: the model configures the world, the participants, the world control by a person, the live feed, the measures
 *      tests/test_harness.py              193    Phase 1g: control by the harness with the house open (the command API, the open house, the user's control, the key, parity with every tab, the command line, the bridge)
 *      tests/test_streaming.py             11    streaming of model calls (server-sent events): live view, stalled streams, partial traces
 *      tests/test_features.py              44    EN-10.2.4 features
 *      tests/test_p8.py                    94    the P8 suite and P9
 *      tests/test_matrix_http.py           83    the matrix over HTTP
 *      tests/test_ui_matrix.py             28    the matrix cycle through the UI
 *                                           ---
 *                                          1084
 *
 * `--quick` runs only the last two (111 checks): the fast loop while editing.
 *
 * The heavy equivalence suite (tests/test_equivalence.py, which runs the whole
 * matrix twice and compares the packages byte for byte) is NOT part of `npm
 * test`: run it with `npm run test:equivalence`. It is historical and no
 * longer a gate (decision D2 in docs/WORK-PLAN.md).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PACKAGES = join(ROOT, 'packages', 'matrix-http');
const QUICK = process.argv.includes('--quick');

function run(label, cmd, args, opts = {}) {
  process.stdout.write(`\n\x1b[1m── ${label}\x1b[0m\n`);
  const proc = spawnSync(cmd, args, { stdio: 'inherit', cwd: ROOT, ...opts });
  if (proc.error) {
    console.error(`${label}: ${proc.error.message}`);
    return 1;
  }
  return proc.status === 0 ? 0 : 1;
}

function python() {
  for (const c of ['python3', 'python']) {
    const probe = spawnSync(c, ['--version'], { stdio: 'ignore' });
    if (probe.status === 0) return c;
  }
  return null;
}

// --- preflight -------------------------------------------------------------
const py = python();
if (!py) {
  console.error('python3 is required to run the test suite.');
  process.exit(1);
}
try {
  spawnSync(py, ['-c', 'import playwright'], { stdio: 'ignore' });
} catch {
  /* handled below */
}
const hasPlaywright = spawnSync(py, ['-c', 'import playwright'], { stdio: 'ignore' }).status === 0;
if (!hasPlaywright) {
  console.error(
    '\nThe test suite needs Playwright:\n' +
    '    python3 -m pip install -r tests/requirements.txt\n' +
    '    python3 -m playwright install chromium\n',
  );
  process.exit(1);
}

// --- 1. build --------------------------------------------------------------
let failed = run('build', process.execPath, [join(ROOT, 'build', 'build.mjs')]);
if (failed) process.exit(failed);

const html = join(ROOT, 'index.html');
if (!existsSync(html)) {
  console.error('the build did not produce index.html');
  process.exit(1);
}

// --- 2. the P8 matrix over real HTTP ---------------------------------------
mkdirSync(PACKAGES, { recursive: true });
failed = run('P8 matrix over real HTTP', py, [join(ROOT, 'tools', 'run_p8_matrix.py'), html, '--out', PACKAGES]);
if (failed) process.exit(failed);

// --- 3. the suites ----------------------------------------------------------
// The regression suites first (they are the oldest and the fastest), then the
// matrix suites, which need the packages produced in step 2.
const regression = [
  'tests/test_bundler.py',
  'tests/test_schema.py',
  'tests/test_provenance.py',
  'tests/test_mouldability.py',
  'tests/test_regression_core.py',
  'tests/test_regression_resume.py',
  'tests/test_regression_capabilities.py',
  'tests/test_regression_limits.py',
  'tests/test_regression_turnmode.py',
  'tests/test_regression_matrix_runner.py',
  'tests/test_openrouter.py',
  'tests/test_invariance.py',
  'tests/test_views.py',
  'tests/test_layout.py',
  'tests/test_experiment.py',
  'tests/test_harness.py',
  'tests/test_streaming.py',
  'tests/test_features.py',
  'tests/test_p8.py',
];
const matrix = ['tests/test_matrix_http.py', 'tests/test_ui_matrix.py'];

const suites = QUICK ? matrix : [...regression, ...matrix];
for (const file of suites) {
  failed = run(file, py, [join(ROOT, file)]);
  if (failed) {
    console.error(`\n${file} FAILED`);
    process.exit(failed);
  }
}

console.log('\n\x1b[32mall suites green\x1b[0m');
