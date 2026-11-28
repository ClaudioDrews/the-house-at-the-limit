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

import { bundle } from './bundle.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const SRC = join(ROOT, 'src');

const args = process.argv.slice(2);
const outArg = args.indexOf('--out');
const OUT = outArg >= 0 ? resolve(ROOT, args[outArg + 1]) : join(ROOT, 'index.html');
const CHECK_ONLY = args.includes('--check');

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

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
const shell = readShell();
const three = readFileSync(join(SRC, 'vendor', 'three.min.js'), 'utf8');

const banner = `/*!
 * ${pkg.name} — ${pkg.version}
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
