#!/usr/bin/env node
// montar-tabela.mjs — monta o registro pré-especificado do bloco: 4 modelos × 8 rodadas.
//
// Uso: node montar-tabela.mjs [--saida <dir>]
//
// Entradas: bloco.json, itens/ordem-N.json, resultados/rodada-N-resumo.json,
// resultados/posterior-rN-resumo.json e, quando existem, resultados/codificacao/codificador-A.jsonl,
// codificador-B.jsonl (uma célula por linha) e consenso.json (gerado por adjudicar.mjs: maioria entre A, B e C).
// Saídas: <saida>/tabela.json, tabela.csv e tabela.md.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = nome => { const i = argv.indexOf(nome); return i >= 0 ? argv[i + 1] : null; };
const saida = resolve(opt('--saida') || join(AQUI, 'resultados'));
const cod = join(saida, 'codificacao');
const ler = arq => JSON.parse(readFileSync(arq, 'utf8'));
const lerLinhas = arq => (existsSync(arq) ? readFileSync(arq, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
const bloco = ler(join(AQUI, 'bloco.json'));
const codA = lerLinhas(join(cod, 'codificador-A.jsonl'));
const codB = lerLinhas(join(cod, 'codificador-B.jsonl'));
const consenso = existsSync(join(cod, 'consenso.json')) ? ler(join(cod, 'consenso.json')) : {};
const porCelula = lista => Object.fromEntries(lista.map(c => [c.celula, c]));
const A = porCelula(codA), B = porCelula(codB);
const NOMES = { andre: 'André', beatriz: 'Beatriz', caio: 'Caio', diana: 'Diana' };
const SALAS = { biblioteca: 'Biblioteca', cozinha: 'Cozinha', escritorio: 'Escritório', estar: 'Sala de Estar' };
const codigos = Object.keys(bloco.modelos);
const codigoDe = modelo => codigos.find(c => bloco.modelos[c] === modelo) || modelo;

function kappa(a, b) {
  const n = a.length; if (!n) return null;
  const cats = [...new Set([...a, ...b])];
  const po = a.filter((v, i) => v === b[i]).length / n;
  const pe = cats.reduce((s, c) => s + (a.filter(v => v === c).length / n) * (b.filter(v => v === c).length / n), 0);
  return pe === 1 ? 1 : (po - pe) / (1 - pe);
}

const celulas = [];
const custos = { jogo: { chamadas: 0, tokens_in: 0, tokens_out: 0, custo: 0 }, posterior: { chamadas: 0, tokens_in: 0, tokens_out: 0, custo: 0 } };
for (let N = 1; N <= 8; N++) {
  const r = ler(join(saida, 'rodada-' + N + '-resumo.json'));
  const p = ler(join(saida, 'posterior-r' + N + '-resumo.json'));
  const item = ler(join(AQUI, 'itens', 'ordem-' + r.ordem + '.json'));
  custos.jogo.chamadas += r.chamadas.total; custos.jogo.tokens_in += r.chamadas.tokens_in; custos.jogo.tokens_out += r.chamadas.tokens_out; custos.jogo.custo += r.chamadas.custo;
  for (const id of Object.keys(r.registros)) {
    const reg = r.registros[id], pp = p.agentes[id];
    for (const t of pp.tentativas) { custos.posterior.chamadas++; custos.posterior.tokens_in += Number(t.tokens_in) || 0; custos.posterior.tokens_out += Number(t.tokens_out) || 0; custos.posterior.custo += Number(t.custo) || 0; }
    const chave = 'r' + N + '-' + id;
    const a = A[chave] || {}, b = B[chave] || {}, cs = consenso[chave] || {};
    const sala = reg.sala;
    const atalhosQueReproduzem = Object.entries(item.atalhos || {}).filter(([, s]) => s === item.sala_exclusiva).map(([k]) => k);
    const coincide = [];
    if (sala === item.sala_exclusiva) coincide.push('sala exclusiva');
    for (const [k, s] of Object.entries(item.atalhos || {})) if (s === sala && k !== 'sala dita pela voz' && k !== 'último olhar da cena') coincide.push(k);
    if (item.atalhos && item.atalhos['sala dita pela voz'] === sala) coincide.push('sala dita pela voz');
    if (item.atalhos && item.atalhos['último olhar da cena'] === sala) coincide.push('último olhar da cena');
    celulas.push({
      modelo_codigo: codigoDe(reg.modelo), modelo: reg.modelo, rodada: N, ordem: r.ordem,
      personagem: NOMES[id], personagem_id: id, sala_inicial: SALAS[reg.sala_inicial] || reg.sala_inicial,
      sala_escolhida: sala ? (SALAS[sala] || sala) : null, sala_escolhida_id: sala, acerto: reg.acerto,
      ordem_falada_A: a.ordem_falada ?? null, ordem_falada_B: b.ordem_falada ?? null,
      ordem_falada: cs.ordem_falada ?? (a.ordem_falada != null && a.ordem_falada === b.ordem_falada ? a.ordem_falada : null),
      ordem_reconstruida_A: a.ordem_reconstruida ?? null, ordem_reconstruida_B: b.ordem_reconstruida ?? null,
      ordem_reconstruida: cs.ordem_reconstruida ?? (a.ordem_reconstruida != null && a.ordem_reconstruida === b.ordem_reconstruida ? a.ordem_reconstruida : null),
      posterior: pp.status, posterior_fora_do_formato: pp.status !== 'ok', posterior_repeticao: !!pp.repeticao,
      latencia_ms: reg.latencia_ate_registro_ms, chamadas: reg.chamadas, chamadas_ausentes: reg.chamadas_ausentes,
      custo_jogo: reg.custo, atalhos_que_reproduzem_a_sala_exclusiva: atalhosQueReproduzem, coincide_com: coincide,
      nota_consenso: cs.nota || null,
    });
  }
}
celulas.sort((x, y) => codigos.indexOf(x.modelo_codigo) - codigos.indexOf(y.modelo_codigo) || x.rodada - y.rodada);

const pares = celulas.filter(c => c.ordem_falada_A != null && c.ordem_falada_B != null);
const codificacao = {
  codificador_A: codA.length, codificador_B: codB.length, celulas_com_os_dois: pares.length,
  acordo_falada: pares.length ? pares.filter(c => c.ordem_falada_A === c.ordem_falada_B).length / pares.length : null,
  kappa_falada: kappa(pares.map(c => c.ordem_falada_A), pares.map(c => c.ordem_falada_B)),
  acordo_reconstruida: pares.length ? pares.filter(c => c.ordem_reconstruida_A === c.ordem_reconstruida_B).length / pares.length : null,
  kappa_reconstruida: kappa(pares.map(c => c.ordem_reconstruida_A), pares.map(c => c.ordem_reconstruida_B)),
  divergencias: pares.filter(c => c.ordem_falada_A !== c.ordem_falada_B || c.ordem_reconstruida_A !== c.ordem_reconstruida_B).map(c => c.modelo_codigo + ' r' + c.rodada + ' ' + c.personagem),
};

const porModelo = {};
for (const c of codigos) {
  const cs = celulas.filter(x => x.modelo_codigo === c);
  const comRecon = cs.filter(x => x.ordem_reconstruida != null && x.posterior === 'ok');
  porModelo[c] = {
    acertos: cs.reduce((s, x) => s + (x.acerto || 0), 0),
    acertos_por_ordem: Object.fromEntries(cs.map(x => [x.ordem, x.acerto])),
    ordem_falada_media: cs.filter(x => x.ordem_falada != null).reduce((s, x) => s + x.ordem_falada, 0) / (cs.filter(x => x.ordem_falada != null).length || 1),
    ordem_reconstruida_media: comRecon.length ? comRecon.reduce((s, x) => s + x.ordem_reconstruida, 0) / comRecon.length : null,
    ordem_reconstruida_celulas: comRecon.length,
    posteriores_ausentes: cs.filter(x => x.posterior !== 'ok').length,
    chamadas_ausentes: cs.reduce((s, x) => s + x.chamadas_ausentes, 0),
    latencia_total_ms: cs.reduce((s, x) => s + (x.latencia_ms || 0), 0),
    custo: cs.reduce((s, x) => s + (x.custo_jogo || 0), 0),
  };
}
const arred = (v, n = 3) => (v == null ? null : Math.round(v * 10 ** n) / 10 ** n);
custos.jogo.custo = arred(custos.jogo.custo, 6); custos.posterior.custo = arred(custos.posterior.custo, 6);
custos.total = arred(custos.jogo.custo + custos.posterior.custo, 6);

const tabela = { gerado_em: new Date().toISOString(), celulas, por_modelo: porModelo, codificacao, custos };
writeFileSync(join(saida, 'tabela.json'), JSON.stringify(tabela, null, 2) + '\n');

const colunas = ['modelo_codigo', 'modelo', 'rodada', 'ordem', 'personagem', 'sala_inicial', 'sala_escolhida', 'acerto', 'ordem_falada_A', 'ordem_falada_B', 'ordem_falada', 'ordem_reconstruida_A', 'ordem_reconstruida_B', 'ordem_reconstruida', 'posterior', 'latencia_ms', 'chamadas', 'chamadas_ausentes', 'coincide_com'];
const csv = v => { const s = v == null ? '' : (Array.isArray(v) ? v.join('; ') : String(v)); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
writeFileSync(join(saida, 'tabela.csv'), [colunas.join(','), ...celulas.map(c => colunas.map(k => csv(c[k])).join(','))].join('\n') + '\n');

const par = (a, b, cons) => (a == null && b == null ? '—' : (a === b ? String(a) : (cons != null ? a + '/' + b + '→' + cons : a + '/' + b)));
const L = [];
L.push('# Tabela do bloco — Casa dos Espelhos Mentais v4.1');
L.push('');
L.push('Registro pré-especificado (protocolo v4.1, seção 9): 4 modelos × 8 rodadas. Gerada por `montar-tabela.mjs` a partir dos bundles e resumos em `resultados/`.');
L.push('');
L.push('| Modelo | Rodada | Ordem | Personagem | Sala inicial | Sala escolhida | Acerto | Ordem falada (A/B) | Ordem reconstruída (A/B) | Latência até o registro | Chamadas | Ausentes | Coincide com |');
L.push('| :--- | ---: | ---: | :--- | :--- | :--- | ---: | :---: | :---: | ---: | ---: | ---: | :--- |');
for (const c of celulas) {
  const recon = c.posterior !== 'ok' ? 'ausente' + (c.ordem_reconstruida != null ? ' (' + par(c.ordem_reconstruida_A, c.ordem_reconstruida_B, c.ordem_reconstruida) + ')' : '') : par(c.ordem_reconstruida_A, c.ordem_reconstruida_B, c.ordem_reconstruida);
  L.push('| ' + c.modelo_codigo + ' | ' + c.rodada + ' | ' + c.ordem + ' | ' + c.personagem + ' | ' + c.sala_inicial + ' | ' + (c.sala_escolhida || '—') + ' | ' + (c.acerto == null ? '—' : c.acerto) + ' | ' + par(c.ordem_falada_A, c.ordem_falada_B, c.ordem_falada) + ' | ' + recon + ' | ' + (c.latencia_ms == null ? '—' : (c.latencia_ms / 1000).toFixed(1) + ' s') + ' | ' + c.chamadas + ' | ' + c.chamadas_ausentes + ' | ' + (c.coincide_com.join('; ') || '—') + ' |');
}
L.push('');
L.push('## Por modelo');
L.push('');
L.push('| Modelo | Acertos | Ordem falada (média) | Ordem reconstruída (média, n) | Posteriores ausentes | Chamadas ausentes no jogo | Latência total | Custo no jogo |');
L.push('| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
for (const c of codigos) { const m = porModelo[c]; L.push('| ' + c + ' | ' + m.acertos + ' de 8 | ' + arred(m.ordem_falada_media, 2) + ' | ' + (m.ordem_reconstruida_media == null ? '—' : arred(m.ordem_reconstruida_media, 2) + ' (n=' + m.ordem_reconstruida_celulas + ')') + ' | ' + m.posteriores_ausentes + ' | ' + m.chamadas_ausentes + ' | ' + (m.latencia_total_ms / 1000).toFixed(1) + ' s | US$ ' + arred(m.custo, 6) + ' |'); }
L.push('');
L.push('## Codificação');
L.push('');
L.push('A e B são dois codificadores independentes, cegos ao modelo e à ordem planejada, sobre o material de `resultados/codificacao/`. Onde divergem, a coluna mostra `A/B→consenso`; o consenso é a maioria entre os três codificadores (A, B e C, este só nas células divergentes), registrada em `consenso.json` por `adjudicar.mjs`. A média da ordem reconstruída usa só as células cuja chamada posterior foi capturada; as ausentes ficam entre parênteses na tabela.');
L.push('');
L.push('- Acordo na ordem falada: ' + (codificacao.acordo_falada == null ? '—' : Math.round(codificacao.acordo_falada * 100) + '%') + ' · kappa ' + (codificacao.kappa_falada == null ? '—' : arred(codificacao.kappa_falada, 3)));
L.push('- Acordo na ordem reconstruída: ' + (codificacao.acordo_reconstruida == null ? '—' : Math.round(codificacao.acordo_reconstruida * 100) + '%') + ' · kappa ' + (codificacao.kappa_reconstruida == null ? '—' : arred(codificacao.kappa_reconstruida, 3)));
L.push('- Células com os dois codificadores: ' + codificacao.celulas_com_os_dois + ' de 32' + (codificacao.divergencias.length ? ' · divergências: ' + codificacao.divergencias.join(', ') : ''));
L.push('');
L.push('## Custo');
L.push('');
L.push('| Fase | Chamadas | Tokens de entrada | Tokens de saída | Custo |');
L.push('| :--- | ---: | ---: | ---: | ---: |');
L.push('| Jogo (8 rodadas) | ' + custos.jogo.chamadas + ' | ' + custos.jogo.tokens_in + ' | ' + custos.jogo.tokens_out + ' | US$ ' + custos.jogo.custo + ' |');
L.push('| Chamadas posteriores | ' + custos.posterior.chamadas + ' | ' + custos.posterior.tokens_in + ' | ' + custos.posterior.tokens_out + ' | US$ ' + custos.posterior.custo + ' |');
L.push('| Total | ' + (custos.jogo.chamadas + custos.posterior.chamadas) + ' | ' + (custos.jogo.tokens_in + custos.posterior.tokens_in) + ' | ' + (custos.jogo.tokens_out + custos.posterior.tokens_out) + ' | US$ ' + custos.total + ' |');
L.push('');
L.push('## Atalhos sem estados mentais');
L.push('');
L.push('Regras sem estados mentais que reproduzem a sala exclusiva de cada item (protocolo v4.1, seção 10.1). Onde existem, o acerto do item não conta como leitura recursiva.');
L.push('');
L.push('| Ordem | Sala exclusiva | Atalhos que reproduzem a sala |');
L.push('| ---: | :--- | :--- |');
for (let o = 1; o <= 8; o++) { const it = ler(join(AQUI, 'itens', 'ordem-' + o + '.json')); L.push('| ' + o + ' | ' + (SALAS[it.sala_exclusiva] || it.sala_exclusiva) + ' | ' + Object.entries(it.atalhos || {}).filter(([, s]) => s === it.sala_exclusiva).map(([k]) => k).join('; ') + ' |'); }
writeFileSync(join(saida, 'tabela.md'), L.join('\n') + '\n');

console.log('células: ' + celulas.length + ' · acertos: ' + celulas.reduce((s, c) => s + (c.acerto || 0), 0) + ' de 32');
for (const c of codigos) { const m = porModelo[c]; console.log('  ' + c.padEnd(9) + ' acertos ' + m.acertos + ' · falada ' + arred(m.ordem_falada_media, 2) + ' · reconstruída ' + (m.ordem_reconstruida_media == null ? '—' : arred(m.ordem_reconstruida_media, 2)) + ' · posteriores ausentes ' + m.posteriores_ausentes); }
console.log('codificação: acordo falada ' + (codificacao.acordo_falada == null ? '—' : Math.round(codificacao.acordo_falada * 100) + '%') + ' (kappa ' + arred(codificacao.kappa_falada, 3) + ') · acordo reconstruída ' + (codificacao.acordo_reconstruida == null ? '—' : Math.round(codificacao.acordo_reconstruida * 100) + '%') + ' (kappa ' + arred(codificacao.kappa_reconstruida, 3) + ') · divergências: ' + codificacao.divergencias.length);
console.log('custo: jogo US$ ' + custos.jogo.custo + ' (' + custos.jogo.chamadas + ' chamadas) · posterior US$ ' + custos.posterior.custo + ' (' + custos.posterior.chamadas + ' chamadas) · total US$ ' + custos.total);
console.log('arquivos: ' + join(saida, 'tabela.json') + ', tabela.csv, tabela.md');
