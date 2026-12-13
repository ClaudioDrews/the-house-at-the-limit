// tools/export_schema.mjs
// Writes the files generated from the world schema:
//   docs/world.schema.json   the schema as JSON (2020-12)
//   docs/AUTHORING.md        the reference tables, between the two GENERATED markers
//
//   node tools/export_schema.mjs           writes them
//   node tools/export_schema.mjs --check   fails (exit 1) when they are out of date
//
// The source is src/engine/schema/world-schema.js. No dependencies.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { WORLD_SCHEMA, renderReference, schemaJson } from '../src/engine/schema/world-schema.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const BEGIN = '<!-- BEGIN GENERATED: world reference. Source: src/engine/schema/world-schema.js. Run: node tools/export_schema.mjs -->';
const END = '<!-- END GENERATED -->';
const schemaPath = join(root, 'docs', 'world.schema.json');
const authoringPath = join(root, 'docs', 'AUTHORING.md');

const schemaText = schemaJson(WORLD_SCHEMA);
const referenceText = renderReference(WORLD_SCHEMA).replace(/\s+$/, '') + '\n';
if (referenceText.includes('<!--')) throw new Error('the reference contains an HTML comment: it would break the GENERATED markers');

function authoringWith(block) {
  let text;
  try { text = readFileSync(authoringPath, 'utf8'); } catch (e) { throw new Error('docs/AUTHORING.md is missing: it must carry the two GENERATED markers'); }
  const a = text.indexOf(BEGIN), b = text.indexOf(END);
  if (a < 0 || b < 0 || b < a) throw new Error('docs/AUTHORING.md has no GENERATED block. The markers must be exactly:\n  ' + BEGIN + '\n  ' + END);
  return text.slice(0, a + BEGIN.length) + '\n\n' + block + '\n' + text.slice(b);
}

const wantSchema = schemaText;
const wantAuthoring = authoringWith(referenceText);

if (process.argv.includes('--check')) {
  const stale = [];
  let haveSchema = '';
  try { haveSchema = readFileSync(schemaPath, 'utf8'); } catch (e) { stale.push('docs/world.schema.json is missing'); }
  if (haveSchema && haveSchema !== wantSchema) stale.push('docs/world.schema.json is out of date');
  let haveAuthoring = '';
  try { haveAuthoring = readFileSync(authoringPath, 'utf8'); } catch (e) { stale.push('docs/AUTHORING.md is missing'); }
  if (haveAuthoring && haveAuthoring !== wantAuthoring) stale.push('docs/AUTHORING.md is out of date');
  if (stale.length) {
    console.error('schema export: ' + stale.join('; ') + '. Run: node tools/export_schema.mjs');
    process.exit(1);
  }
  console.log('schema export: docs/world.schema.json and docs/AUTHORING.md are up to date');
} else {
  writeFileSync(schemaPath, wantSchema);
  writeFileSync(authoringPath, wantAuthoring);
  console.log('wrote docs/world.schema.json (' + wantSchema.length + ' bytes) and docs/AUTHORING.md (' + wantAuthoring.length + ' bytes)');
}
