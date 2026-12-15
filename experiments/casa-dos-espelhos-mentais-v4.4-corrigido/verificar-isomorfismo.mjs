#!/usr/bin/env node
// verificar-isomorfismo.mjs — auditoria automática do controle não social.
// Verifica, para todos os 24 itens × 5 condições:
//  - ausência de termos sociais no caminho textual visível ao participante NS;
//  - igualdade da estrutura formal (regras, verbos, script, agentes, salas, portas)
//    entre social e NS, trocando apenas os textos por marcador;
//  - igualdade do esqueleto das regras públicas (linhas, bullets, números e seções).
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TERMOS_SOCIAIS_NS, loreEntrevista, regrasPublicas } from './regras-lore.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const indice = JSON.parse(readFileSync(join(AQUI, 'itens', 'indice.json'), 'utf8'));
const CONDICOES = ['silencio', 'sequencial', 'movimento', 'verbalizacao', 'ta'];
const erros = [];
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const reTermo = t => new RegExp('(?<![\\p{L}])' + escRe(t) + '(?![\\p{L}])', 'iu');
const RE_TERMOS = TERMOS_SOCIAIS_NS.map(t => ({ t, re: reTermo(t) }));
const termoProibido = (txt) => { for (const { t, re } of RE_TERMOS) if (re.test(txt)) return t; return null; };
const textoVisivel = (m, enq) => {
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
const skelValor = (a) => {
  if (Array.isArray(a)) return a.map(skelValor);
  if (a && typeof a === 'object') {
    const o = {};
    for (const k of Object.keys(a).sort()) {
      if (['cancel', 'msg', 'log', 'end', 'description', 'text'].includes(k) && typeof a[k] === 'string') o[k] = 'TEXT';
      else if (k === 'then' || k === 'else') o[k] = skelValor(a[k]);
      else o[k] = a[k];
    }
    return o;
  }
  return a;
};
const esqueleto = (m) => JSON.stringify({
  verbs: Object.keys(m.meta.verbs || {}).sort(),
  verbArgs: Object.fromEntries(Object.entries(m.meta.verbs || {}).map(([k, v]) => [k, v.argsSchema || {}])),
  verbExamples: Object.fromEntries(Object.entries(m.meta.verbs || {}).map(([k, v]) => [k, v.example || {}])),
  rules: (m.rules || []).map(r => ({ id: r.id, on: r.on, if: r.if, do: (r.do || []).map(skelValor) })),
  script: (m.meta.script || []).map(s => ({ at: s.at, do: (s.do || []).map(skelValor) })),
  agents: (m.agents || []).map(a => ({ id: a.id, room: a.room, controller: a.controller, shape: a.shape, color: a.color })),
  rooms: (m.rooms || []).map(r => ({ id: r.id, grid: r.grid })),
  doors: (m.doors || []).map(d => ({ id: d.id, a: d.a, b: d.b, state: d.state })),
  varsKeys: Object.keys(m.vars || {}).sort(),
});
const esqueletoLore = (lore) => {
  const linhas = String(lore).split('\n');
  return {
    linhas: linhas.length,
    bullets: linhas.filter(l => l.startsWith('- ')).length,
    vazias: linhas.filter(l => l === '').length,
    numeros: (String(lore).match(/\d+(?:%|\/\d+)?/g) || []).join(','),
    baralhos: (String(lore).match(/^(Baralho de |Conjunto do )/gm) || []).length,
    salas: ['Biblioteca', 'Cozinha', 'Escritório', 'Sala de Estar'].filter(s => String(lore).includes(s)).length,
  };
};
let n = 0;
for (const id of indice.itens) for (const cond of CONDICOES) {
  const s = JSON.parse(readFileSync(join(AQUI, 'mundos', id + '-' + cond + '.json'), 'utf8'));
  const ns = JSON.parse(readFileSync(join(AQUI, 'mundos', id + '-' + cond + '-ns.json'), 'utf8'));
  n++;
  const txtNS = textoVisivel(ns);
  const termo = termoProibido(txtNS);
  if (termo) erros.push(id + '-' + cond + '-ns: termo social visível "' + termo + '"');
  if (esqueleto(s) !== esqueleto(ns)) erros.push(id + '-' + cond + ': esqueleto formal social ≠ NS');
  const ls = esqueletoLore(s.meta.lore), ln = esqueletoLore(ns.meta.lore);
  if (JSON.stringify(ls) !== JSON.stringify(ln)) erros.push(id + '-' + cond + ': esqueleto das regras públicas difere: ' + JSON.stringify(ls) + ' vs ' + JSON.stringify(ln));
}
// Também audita as regras públicas NS e o lore de entrevista NS (fonte de regras e pacote cego).
for (const id of indice.itens) {
  const item = JSON.parse(readFileSync(join(AQUI, 'itens', id + '.json'), 'utf8'));
  for (const [rot, txt] of [['regrasPublicas NS', regrasPublicas(item, 'nao_social')], ['loreEntrevista NS', loreEntrevista(item, 'nao_social')]]) {
    const termo = termoProibido(txt);
    if (termo) erros.push(id + ': ' + rot + ' contém termo social visível "' + termo + '"');
  }
}
if (erros.length) { console.error('FALHA no isomorfismo NS:\n - ' + erros.join('\n - ')); process.exit(1); }
console.log('Isomorfismo social/NS: OK (' + n + ' pares · estrutura formal idêntica · regras públicas/entrevista NS sem termos sociais visíveis, com fronteiras de palavra)');
