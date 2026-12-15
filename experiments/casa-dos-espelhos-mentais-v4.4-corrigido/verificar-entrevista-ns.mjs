#!/usr/bin/env node
// verificar-entrevista-ns.mjs — auditoria do mundo de entrevista efetivamente gerado.
// Gera o mundo para cada item, nos modos cega/assistida, em nao_social (léxico NS)
// e em social (sem "sensor"/"sensores"), e aplica TERMOS_SOCIAIS_NS ao texto visível.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TERMOS_SOCIAIS_NS } from './regras-lore.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const tmp = join(AQUI, 'resultados', '_entrevista-audit-tmp');
mkdirSync(tmp, { recursive: true });
const indice = JSON.parse(readFileSync(join(AQUI, 'itens', 'indice.json'), 'utf8'));
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const reTermo = t => new RegExp('(?<![\\p{L}])' + escRe(t) + '(?![\\p{L}])', 'iu');
const RE_TERMOS = TERMOS_SOCIAIS_NS.map(t => ({ t, re: reTermo(t) }));
const termoProibido = (txt) => { for (const { t, re } of RE_TERMOS) if (re.test(txt)) return t; return null; };
const textoVisivel = (m) => {
  const out = [];
  out.push(m.meta.lore || ''); out.push(m.meta.name || ''); out.push(m.meta.agentWorldName || '');
  for (const v of Object.values(m.meta.verbs || {})) { out.push(v.description || ''); out.push(JSON.stringify(v.example || {})); }
  for (const s of m.meta.script || []) for (const a of s.do || []) if (a && typeof a.msg === 'string') out.push(a.msg);
  for (const a of m.agents || []) { out.push(a.name || ''); out.push(a.persona || ''); out.push(a.goal || ''); }
  for (const r of m.rules || []) for (const a of r.do || []) if (a && typeof a === 'object') for (const k of ['cancel', 'msg', 'log', 'end']) if (typeof a[k] === 'string') out.push(a[k]);
  for (const r of m.rooms || []) { out.push(r.name || ''); out.push(r.desc || ''); }
  for (const d of m.doors || []) out.push(d.name || '');
  return out.join('\n');
};
const erros = [];
let n = 0;
for (const id of indice.itens) for (const modo of ['cega', 'assistida']) for (const enq of ['nao_social', 'social']) {
  const bundlePath = join(tmp, 'bundle-' + id + '-' + modo + '-' + enq + '.json');
  const outPath = join(tmp, 'world-' + id + '-' + modo + '-' + enq + '.json');
  const bundle = {
    final_state: {
      meta: { ended: true },
      vars: { item_id: id, enquadramento: enq, reg: 0 },
      minds: { diana: { chat: [] } },
      agents: [{ id: 'diana', controller: {} }],
    },
    observations: [], decisions: [], llm_calls: [],
  };
  writeFileSync(bundlePath, JSON.stringify(bundle));
  const r = spawnSync(process.execPath, ['entrevista.mjs', bundlePath, '--saida', outPath, '--modo', modo, '--enquadramento', enq, '--permitir-incompleto'], { cwd: AQUI, encoding: 'utf8' });
  if (r.status !== 0) { erros.push(id + '-' + modo + '-' + enq + ': entrevista.mjs falhou: ' + String(r.stderr || '').slice(0, 200)); continue; }
  const w = JSON.parse(readFileSync(outPath, 'utf8'));
  const txt = textoVisivel(w);
  n++;
  if (enq === 'nao_social') {
    const termo = termoProibido(txt);
    if (termo) erros.push(id + '-' + modo + '-nao_social: termo social visível "' + termo + '"');
  } else if (/\bsensores?\b/iu.test(txt)) {
    erros.push(id + '-' + modo + '-social: termo "sensor/sensores" no braço social');
  }
}
if (erros.length) { console.error('FALHA na auditoria do mundo de entrevista:\n - ' + erros.join('\n - ')); process.exit(1); }
console.log('Auditoria do mundo de entrevista: OK (' + n + ' mundos gerados · NS sem termos sociais visíveis · social sem sensor/sensores)');
