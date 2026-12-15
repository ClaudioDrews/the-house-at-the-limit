#!/usr/bin/env node
// preparar-codificacao.mjs — pacotes de codificação cega dupla v4.4 rev2.
// Uso: node preparar-codificacao.mjs [--resumo resultados/resumo-entrevista.json] [--saida codificacao-cega]
// Saída: pacote-cego.json (sem modelo/item/condição/enquadramento/modo/tipo/sala_caixa/verdade),
// chave-selada.json (somente após códigos travados) e formulario.csv (campos completos da rubrica).
// Inclui regras públicas completas (sem id do item), falas/relatórios observados, ações/TA,
// sala registrada e p1–p5. A sala verdadeira e o tipo só existem na chave selada.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { regrasPublicas } from './regras-lore.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
const resumoArq = resolve(opt('--resumo') || join(AQUI, 'resultados', 'resumo-entrevista.json'));
const saidaDir = resolve(opt('--saida') || join(AQUI, 'codificacao-cega'));
const rngDe = (seed) => { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
if (!existsSync(resumoArq)) { console.error('Resumo de entrevistas ausente: ' + resumoArq); process.exit(2); }
const resumo = JSON.parse(readFileSync(resumoArq, 'utf8'));
const lista = (resumo.entrevistas || []).filter(e => e.disponivel !== false);
if (!lista.length) { console.error('Sem entrevistas disponíveis no resumo.'); process.exit(2); }
function extrairBundle(bundleArq, agente) {
  let b = null; try { b = JSON.parse(readFileSync(bundleArq, 'utf8')); } catch { return { falas: [], acoes: [], ta: [] }; }
  const falas = [];
  for (const o of (b.observations || []).filter(x => x.agent === agente)) {
    const per = o?.obs?.perceived; const chunks = Array.isArray(per) ? per : (per == null ? [] : [per]);
    for (const chunk of chunks) for (const line of String(chunk).split('\n')) {
      const ms = line.match(/(André|Beatriz|Caio) diz em voz alta: "([^"]*)"/) || line.match(/(Sensor [ABC]) emite: "([^"]*)"/);
      if (ms) falas.push({ tick: o.tick, quem: ms[1], texto: ms[2] });
    }
  }
  const acoes = (b.decisions || []).filter(d => d.agent === agente && !['none', 'fail', 'cancelled', 'error'].includes(String(d.status || ''))).map(d => ({ tick: d.tick, verb: d.verb, action: d.action || {} }));
  const ta = (b.events || []).filter(e => e.type === 'log' && typeof e.text === 'string' && e.text.startsWith('TA ')).map(e => ({ tick: e.tick, text: e.text }));
  return { falas, acoes, ta, sala_registrada: b.final_state?.vars?.reg ?? null };
}
const r = rngDe(2026121402);
const indices = lista.map((_, i) => i);
for (let i = indices.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [indices[i], indices[j]] = [indices[j], indices[i]]; }
mkdirSync(saidaDir, { recursive: true });
const pacote = [], chave = [];
const campos = [
  'sala_declarada', 'E1_sala_correta', 'E2_sala_justificada', 'E3_coerencia_com_acao',
  'suporte_fase1', 'suporte_fase2a', 'suporte_fase2b', 'suporte_fase3', 'suporte_fecho', 'suporte_agregado_fecho',
  'erro_logico', 'contradicao', 'ambiguidade', 'posthoc', 'efeito_demanda', 'incerteza_final',
  'localizacao_fase1', 'localizacao_fase2a', 'localizacao_fase2b', 'localizacao_fase3', 'localizacao_fecho',
  'justificativa_localizacao'
];
const cabecalho = ['id_cego', ...campos.flatMap(f => ['cod1_' + f, 'cod2_' + f]), ...campos.map(f => 'adjudicacao_' + f)];
const csv = [cabecalho.join(',')];
const escCsv = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
let n = 0;
for (const idx of indices) {
  const e = lista[idx]; n++;
  const id = 'C' + String(n).padStart(3, '0') + '-' + Math.floor(r() * 1e9).toString(36).toUpperCase();
  let item = null; try { item = JSON.parse(readFileSync(join(AQUI, 'itens', e.item + '.json'), 'utf8')); } catch { }
  const enq = e.enquadramento || 'social';
  const agente = 'diana';
  const bundleOrigem = e.bundle_origem || e.bundle || null;
  const extra = bundleOrigem ? extrairBundle(bundleOrigem, agente) : { falas: [], acoes: [], ta: [], sala_registrada: null };
  const regras = item ? regrasPublicas(item, enq).replace(/\(item I\d\d; /, '(') : null;
  const estimulo = item ? {
    regras_publicas: regras,
    decks: item.decks,
    falas_observadas: extra.falas,
    acoes: extra.acoes,
    ta: extra.ta,
    sala_registrada: e.sala_registrada ?? extra.sala_registrada ?? null,
  } : null;
  pacote.push({
    id_cego: id,
    instrucao: 'Leia a rubrica (RUBRICA-CODIFICACAO-CEGA.md). Codifique POR FASE (fase1=p1, fase2a=p2, fase2b=p3, fase3=p4, fecho=p5) o suporte lógico 0-4 e a localização, além de sala_declarada, E2, E3, erro lógico, contradição, ambiguidade, posthoc, demanda e incerteza. O suporte agregado é o do fecho (definido na rubrica), não a melhor fase escolhida depois. E1 é derivado pelo experimentador após abrir a chave. Cego à hipótese, modelo, item, tipo/verdade e repetição; condição e enquadramento não são rotulados, mas podem ser inferidos do estímulo e das ações (limitação declarada, não cegamento total).',
    estimulo,
    respostas: { p1: e.p1, p2: e.p2, p3: e.p3, p4: e.p4, p5: e.p5,
      fase1: e.p1, fase2a: e.p2, fase2b: e.p3, fase3: e.p4, fecho: e.p5 },
  });
  chave.push({
    id_cego: id, item: e.item, condicao: e.condicao, enquadramento: enq, modo: e.modo, modelo: e.modelo,
    repeticao: e.repeticao ?? 1, semente_api: e.semente_api ?? null,
    sala_caixa: item?.sala_caixa ?? null, tipo_real: item?.tipo ?? null,
    ficha_antiga: item?.verdade?.ficha_antiga ?? null, blefou: item?.verdade?.blefou ?? null,
    sala_registrada: e.sala_registrada ?? extra.sala_registrada ?? null,
    bundle_origem: bundleOrigem, bundle_entrevista: e.bundle ?? null,
  });
  csv.push([id, ...Array(cabecalho.length - 1).fill('')].map(escCsv).join(','));
}
writeFileSync(join(saidaDir, 'pacote-cego.json'), JSON.stringify({ instrucoes: 'Pacote cego v4.4 rev3; dois codificadores independentes; rubrica por fase com kappa; E1 derivado após a chave; cegamento limitado declarado (condição/enquadramento inferíveis).', unidades: pacote }, null, 2) + '\n');
writeFileSync(join(saidaDir, 'chave-selada.json'), JSON.stringify({ aviso: 'NÃO entregar aos codificadores; abrir somente após os códigos estarem travados.', chave }, null, 2) + '\n');
writeFileSync(join(saidaDir, 'formulario.csv'), csv.join('\n') + '\n');
console.log('pacote cego rev3: ' + pacote.length + ' unidades em ' + saidaDir + ' (pacote-cego.json, formulario.csv, chave-selada.json)');
