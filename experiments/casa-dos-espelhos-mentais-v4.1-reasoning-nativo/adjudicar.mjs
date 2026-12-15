#!/usr/bin/env node
// adjudicar.mjs — consenso das células em que os codificadores A e B divergem.
//
// Uso: node adjudicar.mjs [--saida <dir>]
//
// Entradas: <saida>/codificacao/codificador-A.jsonl, codificador-B.jsonl e codificador-C.jsonl
// (uma célula por linha). C é o terceiro codificador, cego como A e B, e só codifica as células
// em que A e B divergem.
// Saída: <saida>/codificacao/consenso.json — mapa célula → { ordem_falada, ordem_reconstruida, nota }.
//
// Regra: para cada medida em que A e B divergem, o consenso é o valor marcado por pelo menos dois
// dos três. Se os três valores são diferentes, não há maioria: vale a menor ordem, como manda a
// rubrica ("na dúvida entre duas ordens, marque a menor"), e a nota registra isso.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = nome => { const i = argv.indexOf(nome); return i >= 0 ? argv[i + 1] : null; };
const saida = resolve(opt('--saida') || join(AQUI, 'resultados'));
const cod = join(saida, 'codificacao');
const lerLinhas = arq => (existsSync(arq) ? readFileSync(arq, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
const mapa = lista => Object.fromEntries(lista.map(c => [c.celula, c]));
const a = mapa(lerLinhas(join(cod, 'codificador-A.jsonl')));
const b = mapa(lerLinhas(join(cod, 'codificador-B.jsonl')));
const c = mapa(lerLinhas(join(cod, 'codificador-C.jsonl')));
const MEDIDAS = ['ordem_falada', 'ordem_reconstruida'];

function maioria(valores) {
  const [x, y, z] = valores;
  if (x === y || x === z) return { valor: x, regra: 'maioria' };
  if (y === z) return { valor: y, regra: 'maioria' };
  return { valor: Math.min(x, y, z), regra: 'sem maioria: menor ordem' };
}

const consenso = {};
const relatorio = [];
let faltou = 0;
for (const celula of Object.keys(a)) {
  if (!b[celula]) continue;
  if (!MEDIDAS.some(m => a[celula][m] !== b[celula][m])) continue;
  if (!c[celula]) { console.error('sem codificação C para ' + celula); faltou++; continue; }
  const partes = [];
  const item = { nota: '' };
  for (const m of MEDIDAS) {
    const x = a[celula][m], y = b[celula][m], z = c[celula][m];
    if (x === y) { item[m] = x; continue; }
    const r = maioria([x, y, z]);
    item[m] = r.valor;
    partes.push(m.replace('ordem_', '') + ' ' + x + '/' + y + '/' + z + ' → ' + r.valor + ' (' + r.regra + ')');
  }
  item.nota = 'A/B/C; ' + partes.join('; ');
  consenso[celula] = item;
  relatorio.push(celula + ': ' + item.nota);
}
writeFileSync(join(cod, 'consenso.json'), JSON.stringify(consenso, null, 2) + '\n');
for (const l of relatorio) console.log(l);
console.log('células adjudicadas: ' + relatorio.length + (faltou ? ' · sem C: ' + faltou : ''));
if (faltou) process.exitCode = 1;
