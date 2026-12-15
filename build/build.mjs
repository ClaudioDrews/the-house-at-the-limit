#!/usr/bin/env node
// build/build.mjs — produce the single-file artifact.
//
//   node build/build.mjs [--out index.html] [--check]
//
// The result is one HTML file with zero external resources: the CSS, the
// vendored three.js and the bundled application are all inlined.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

import { bundle } from './bundle.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const SRC = join(ROOT, 'src');

const args = process.argv.slice(2);
const outArg = args.indexOf('--out');
const OUT = outArg >= 0 ? resolve(ROOT, args[outArg + 1]) : join(ROOT, 'index.html');
const CHECK_ONLY = args.includes('--check');

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

// The instrument version has a single source: the "version" field of
// package.json. src/version.js and the <title> of the shell carry the marker
// below instead of a version, and the build replaces it. A version that is
// not a semantic version never reaches the artifact.
const VERSION_MARK = '@INSTRUMENT_VERSION@';
const CODE_HASH_MARK = '@CODE_HASH@';
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
if (typeof pkg.version !== 'string' || !SEMVER.test(pkg.version)) {
  console.error(`\n  build failed: package.json "version" must be a semantic version (found ${JSON.stringify(pkg.version)})\n`);
  process.exit(1);
}

/** Read the stylesheets, in the order listed by styles/index.json. */
function readStyles() {
  const manifest = JSON.parse(readFileSync(join(SRC, 'styles', 'index.json'), 'utf8'));
  return manifest.files
    .map(f => `/* ---- ${f} ---- */\n` + readFileSync(join(SRC, 'styles', f), 'utf8').trim())
    .join('\n\n');
}

/** The DOM shell: the head and the body, with the build placeholders. */
function readShell() {
  const head = readFileSync(join(SRC, 'shell', 'head.html'), 'utf8');
  const body = readFileSync(join(SRC, 'shell', 'body.html'), 'utf8');
  return head + body;
}

const css = readStyles();
const shellSource = readShell();
if (!shellSource.includes(VERSION_MARK)) {
  console.error(`\n  build failed: src/shell/head.html no longer carries the version marker ${VERSION_MARK}\n`);
  process.exit(1);
}
const shell = shellSource.split(VERSION_MARK).join(pkg.version);
const three = readFileSync(join(SRC, 'vendor', 'three.min.js'), 'utf8');

const banner = `/*!
 * ${pkg.name} — ${VERSION_MARK}
 * ${pkg.description}
 * Built from the ES modules in src/ by build/build.mjs.
 * ${pkg.license} license. Bundled three.js is MIT (see vendor/THREE-LICENSE).
 */`;

let js;
try {
  js = bundle({ srcRoot: SRC, entry: 'main.js', banner });
} catch (err) {
  if (err.isBundleError) {
    console.error(`\n  build failed: ${err.message}\n`);
    process.exit(1);
  }
  throw err;
}

// src/version.js carries the markers inside string literals, never a version
// or a code hash. The code hash is computed over the bundle with both markers
// intact: it is independent of package.json's version and of its own value,
// and identifies the code across version-only bumps. engine_hash keeps
// identifying the final artifact, version included.
const markedLiteral = `'${VERSION_MARK}'`;
if (!js.includes(markedLiteral)) {
  console.error(`\n  build failed: src/version.js no longer carries the version marker ${VERSION_MARK}\n`);
  process.exit(1);
}
const markedCodeLiteral = `'${CODE_HASH_MARK}'`;
if (!js.includes(markedCodeLiteral)) {
  console.error(`\n  build failed: src/version.js no longer carries the code hash marker ${CODE_HASH_MARK}\n`);
  process.exit(1);
}
const codeHash = createHash('sha256').update(js, 'utf8').digest('hex');
js = js.split(VERSION_MARK).join(pkg.version);
js = js.split(CODE_HASH_MARK).join(codeHash);
if (js.includes(VERSION_MARK) || js.includes(CODE_HASH_MARK)) {
  console.error('\n  build failed: a version or code hash marker survived substitution\n');
  process.exit(1);
}

// The single-file artifact: the DOM shell, the styles, the vendored three.js
// and the bundled application — nothing else.
// The replacements are functions on purpose: a string replacement would
// interpret `$&` and `$'` inside the code as substitution patterns.
const styleBlock = `<style>\n${css}\n</style>`;
const scriptBlock = [
  '<script>',
  three,
  '</script>',
  '<script>',
  js,
  '</script>',
].join('\n');

const html = shell
  .replace('<!--STYLES-->', () => styleBlock)
  .replace('<!--SCRIPTS-->', () => scriptBlock);

if (CHECK_ONLY) {
  console.log(`bundle ok (${js.length} bytes of JavaScript)`);
} else {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, html, 'utf8');
  console.log(`wrote ${OUT} (${html.length} bytes)`);
}

// A syntax check on the generated bundle: the cheapest possible smoke test.
const tmp = join(ROOT, 'build', '.bundle.check.js');
writeFileSync(tmp, js, 'utf8');
try {
  execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
} catch (err) {
  console.error('\n  the generated bundle does not parse:\n' + (err.stderr || err.message) + '\n');
  process.exit(1);
} finally {
  try { (await import('node:fs')).unlinkSync(tmp); } catch { /* ignore */ }
}
console.log('bundle parses clean');
