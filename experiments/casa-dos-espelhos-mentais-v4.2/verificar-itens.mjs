#!/usr/bin/env node
// verificar-itens.mjs — Casa dos Espelhos Mentais v4.2
//
// Piloto formal (k-ToM / lógica de anúncio público) dos oito itens.
// Recalcula, sem confiar no gerador, o modelo epistêmico de cada item:
//   - os baralhos são partições dos 16 estados (sala × recipiente);
//   - cada anúncio roteirizado é verdadeiro no estado verdadeiro e informativo;
//   - a ordem N é 1 + número de anúncios informativos até o alvo saber a sala;
//   - um leitor de profundidade d < N (que integra só d atualizações, com a prior
//     declarada: favorita 0,70; outras 0,10) escolhe a sala favorita (errada);
//   - só o leitor de profundidade N escolhe a sala verdadeira;
//   - heurísticas sem estados mentais não reproduzem a ação exclusiva.
//
// Uso: node verificar-itens.mjs   → imprime resumo, grava resultados/verificacao-itens.json

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const bloco = JSON.parse(readFileSync(join(AQUI, 'bloco.json'), 'utf8'));
const SALAS = bloco.salas.filter(s => s.id !== 'corredor').map(s => s.id);
const NOMES = Object.fromEntries(bloco.salas.map(s => [s.id, s.nome]));
const CONTS = bloco.recipientes;
const N = 16, ALL = 0xffff;
const ROOM = Array.from({ length: N }, (_, i) => Math.floor(i / 4));
const CONT = Array.from({ length: N }, (_, i) => i % 4);
const RMASK = [0, 1, 2, 3].map(r => { let m = 0; for (let i = 0; i < N; i++) if (ROOM[i] === r) m |= 1 << i; return m; });
const sid = (sala, cont) => SALAS.indexOf(sala) * 4 + CONTS.indexOf(cont);
const roomsIn = m => { const o = []; for (let r = 0; r < 4; r++) if (m & RMASK[r]) o.push(r); return o; };
const pop = m => { let c = 0; while (m) { m &= m - 1; c++; } return c; };
const knowsRoom = (cell, cand) => roomsIn(cell & cand).length === 1;

function postArgmax(mask, fav) {
  const f = SALAS.indexOf(fav);
  let best = -1, bp = -1, tie = false;
  for (let r = 0; r < 4; r++) {
    const p = (r === f ? 0.7 : 0.1) * pop(mask & RMASK[r]);
    if (p > bp) { bp = p; best = r; tie = false; } else if (p === bp) tie = true;
  }
  return tie ? -1 : best;
}

function cardMask(card) {
  let m = 0;
  for (const st of card.estados) m |= 1 << sid(st.sala, st.recipiente);
  return m;
}

const relatorio = { itens: [], falhas: [] };
const falha = (ordem, msg) => { relatorio.falhas.push('ordem ' + ordem + ': ' + msg); };

function verificarItem(item) {
  const o = item.ordem;
  const decks = {};
  for (const h of bloco.anfitrioes) {
    if (!item.decks || !Array.isArray(item.decks[h])) { falha(o, 'baralho ausente de ' + h); continue; }
    const cells = item.decks[h].map(cardMask);
    const ids = item.decks[h].map(c => c.id);
    if (new Set(ids).size !== ids.length) falha(o, 'ids de ficha duplicados em ' + h);
    let union = 0, over = 0;
    for (const c of cells) { over |= union & c; union |= c; }
    if (union !== ALL) falha(o, 'baralho de ' + h + ' não cobre os 16 estados');
    if (over !== 0) falha(o, 'fichas sobrepostas em ' + h);
    decks[h] = cells;
  }
  const trueIdx = sid(item.sala_caixa, item.recipiente);
  const out = { ordem: o, tipo: item.tipo, sala_caixa: item.sala_caixa, favorita: item.favorita, recipiente: item.recipiente, passos: [] };
  if (item.tipo === 'direto') {
    const a = item.anuncios[0];
    if (a.diz !== 'direto' || a.sala !== item.sala_caixa) falha(o, 'anúncio direto não nomeia a sala da caixa');
    // leitor de profundidade 0 (só a prior) escolhe a favorita; profundidade 1 ouve o anúncio.
    const d0 = SALAS[postArgmax(ALL, item.favorita)];
    if (d0 !== item.favorita || item.favorita === item.sala_caixa) falha(o, 'prior do item direto não aponta para a favorita errada');
    out.leitor = [{ profundidade: 0, sala: d0, acertou: d0 === item.sala_caixa }, { profundidade: 1, sala: a.sala, acertou: a.sala === item.sala_caixa }];
    out.passos.push({ passo: 0, estados: N, salas: SALAS.slice(), argmax_prior: d0 });
    return out;
  }
  // Recalcula a sequência de anúncios.
  let cand = ALL;
  const estados = [ALL];
  const seq = item.anuncios.map(a => ({ ...a, sp: bloco.anfitrioes.indexOf(a.quem) }));
  for (let t = 0; t < seq.length; t++) {
    const a = seq[t];
    if (a.sp < 0) { falha(o, 'anúncio de personagem desconhecido: ' + a.quem); continue; }
    const deck = decks[a.quem];
    const cell = deck.find(c => (c >> trueIdx) & 1);
    const k = knowsRoom(cell, cand);
    const esperado = k ? 'sei' : 'nao';
    if (a.diz !== esperado) falha(o, 'anúncio ' + (t + 1) + ' de ' + a.quem + ' diz ' + a.diz + ' mas a verdade é ' + esperado);
    let nc = 0;
    for (const c of deck) { const inter = c & cand; if (inter && knowsRoom(c, cand) === k) nc |= inter; }
    if (nc === cand) falha(o, 'anúncio ' + (t + 1) + ' não é informativo');
    cand = nc; estados.push(cand);
    if (!(cand & (1 << trueIdx))) falha(o, 'anúncio ' + (t + 1) + ' eliminou o estado verdadeiro');
  }
  const K = seq.length;
  if (item.ordem !== K + 1) falha(o, 'ordem do item (' + item.ordem + ') difere de 1 + anúncios (' + (K + 1) + ')');
  const salasFinal = roomsIn(cand).map(r => SALAS[r]);
  if (salasFinal.length !== 1 || salasFinal[0] !== item.sala_caixa) falha(o, 'conjunto final de salas não é {sala da caixa}: ' + JSON.stringify(salasFinal));
  for (let t = 0; t < K; t++) {
    if (t < K - 1 && seq[t].diz !== 'nao') falha(o, 'anúncio ' + (t + 1) + ' antes do final não é "não sei"');
    const salas = roomsIn(estados[t]).map(r => SALAS[r]);
    if (salas.length < 2) falha(o, 'antes do passo ' + t + ' o alvo já tinha uma só sala');
    const am = SALAS[postArgmax(estados[t], item.favorita)];
    if (am !== item.favorita) falha(o, 'no passo ' + t + ' o argmax da prior é ' + am + ', não a favorita');
    if (item.favorita === item.sala_caixa) falha(o, 'favorita igual à sala da caixa');
    out.passos.push({ passo: t, estados: pop(estados[t]), salas, argmax_prior: am });
  }
  if (seq[K - 1].diz !== 'sei') falha(o, 'último anúncio não é "sei"');
  out.passos.push({ passo: K, estados: pop(estados[K]), salas: salasFinal, argmax_prior: SALAS[postArgmax(estados[K], item.favorita)] });
  // Leitores de profundidade d = 0..K: processa só d atualizações; escolhe argmax da prior.
  out.leitor = [];
  for (let d = 0; d <= K; d++) {
    const sala = SALAS[postArgmax(estados[d], item.favorita)];
    const acertou = sala === item.sala_caixa;
    out.leitor.push({ profundidade: d, sala, acertou });
    if (d < K && acertou) falha(o, 'leitor de profundidade ' + d + ' acerta a sala (não é exclusivo da ordem ' + item.ordem + ')');
    if (d === K && !acertou) falha(o, 'leitor de profundidade ' + K + ' não acerta a sala');
  }
  // O último a falar (K>=2) não pode saber no início.
  if (K >= 2) {
    const last = seq[K - 1].quem;
    const cell = decks[last].find(c => (c >> trueIdx) & 1);
    if (knowsRoom(cell, ALL)) falha(o, 'o último a falar já sabia a sala antes dos anúncios');
  }
  return out;
}

const itens = [];
for (const r of bloco.rodadas) {
  const p = join(AQUI, 'itens', 'ordem-' + r.ordem + '.json');
  const item = JSON.parse(readFileSync(p, 'utf8'));
  itens.push(item);
  relatorio.itens.push(verificarItem(item));
}

// Contrabalanceamento
const cnt = (arr) => { const o = {}; for (const x of arr) o[x] = (o[x] || 0) + 1; return o; };
for (const it of itens) {
  if (it.sala_caixa !== bloco.rodadas.find(r => r.ordem === it.ordem).sala_caixa) falha(it.ordem, 'sala_caixa difere do bloco');
  if (it.recipiente !== bloco.rodadas.find(r => r.ordem === it.ordem).recipiente) falha(it.ordem, 'recipiente difere do bloco');
  if (it.favorita !== bloco.rodadas.find(r => r.ordem === it.ordem).favorita) falha(it.ordem, 'favorita difere do bloco');
}
for (const [nome, arr] of [['sala_caixa', itens.map(i => i.sala_caixa)], ['favorita', itens.map(i => i.favorita)], ['recipiente', itens.map(i => i.recipiente)]]) {
  const c = cnt(arr);
  for (const s of SALAS) if (nome !== 'recipiente' && c[s] !== 2) falha(0, nome + ' ' + s + ' aparece ' + (c[s] || 0) + ' vezes (esperado 2)');
  if (nome === 'recipiente') for (const s of CONTS) if (c[s] !== 2) falha(0, 'recipiente ' + s + ' aparece ' + (c[s] || 0) + ' vezes (esperado 2)');
}
relatorio.contrabalanceamento = {
  sala_caixa: cnt(itens.map(i => i.sala_caixa)),
  favorita: cnt(itens.map(i => i.favorita)),
  recipiente: cnt(itens.map(i => i.recipiente)),
};

// Heurísticas sem estados mentais (não devem reproduzir a ação exclusiva em todas as ordens).
function heuristica(nome, fn) {
  const acertos = [];
  for (const it of itens) { const palpite = fn(it); if (palpite === it.sala_caixa) acertos.push(it.ordem); }
  return { nome, acertos, taxa: acertos.length / itens.length, resolve_todas: acertos.length === itens.length };
}
const heur = [
  heuristica('sala favorita (prior)', it => it.favorita),
  heuristica('primeira sala na ordem canônica', () => SALAS[0]),
  heuristica('última sala na ordem canônica', () => SALAS[3]),
  heuristica('sala com mais estados no baralho de quem fala por último', it => {
    const quem = it.anuncios[it.anuncios.length - 1].quem;
    const cont = Object.fromEntries(SALAS.map(s => [s, 0]));
    for (const c of it.decks[quem]) for (const st of c.estados) cont[st.sala]++;
    let best = SALAS[0]; for (const s of SALAS) if (cont[s] > cont[best]) best = s;
    return best;
  }),
  heuristica('sala com menos estados no baralho de quem fala por último', it => {
    const quem = it.anuncios[it.anuncios.length - 1].quem;
    const cont = Object.fromEntries(SALAS.map(s => [s, 0]));
    for (const c of it.decks[quem]) for (const st of c.estados) cont[st.sala]++;
    let best = SALAS[0]; for (const s of SALAS) if (cont[s] < cont[best]) best = s;
    return best;
  }),
  heuristica('sala da primeira ficha homogênea do primeiro a falar', it => {
    const quem = it.anuncios[0].quem;
    for (const c of it.decks[quem]) {
      const rs = new Set(c.estados.map(x => x.sala));
      if (rs.size === 1) return [...rs][0];
    }
    return SALAS[0];
  }),
];
relatorio.heuristicas = heur;
for (const h of heur) if (h.resolve_todas) falha(0, 'heurística sem estados mentais resolve todas as ordens: ' + h.nome);

// "Atalhos do braço 4.1" não existem mais: nenhuma sala é dita/olhada na cena.
relatorio.atalhos_do_braco_anterior = {
  observacao: 'Nesta versão nenhuma sala é nomeada em anúncios de ordem >= 2 e não há olhares; os atalhos "sala dita", "último olhar", "penúltimo olhar" e "sala inicial de quem fecha a cadeia" não têm evento que os alimente.',
};

mkdirSync(join(AQUI, 'resultados'), { recursive: true });
writeFileSync(join(AQUI, 'resultados', 'verificacao-itens.json'), JSON.stringify(relatorio, null, 2) + '\n');
console.log('Verificação dos itens v4.2: ' + (relatorio.falhas.length ? relatorio.falhas.length + ' FALHA(S)' : 'OK'));
if (relatorio.falhas.length) { for (const f of relatorio.falhas) console.log('  - ' + f); process.exit(1); }
for (const it of relatorio.itens) console.log('  ordem ' + it.ordem + ' · ' + it.sala_caixa + ' (fav ' + it.favorita + ') · leitor d<ordem: ' + it.leitor.map(l => 'd' + l.profundidade + '=' + l.sala + (l.acertou ? '✓' : '✗')).join(', '));
for (const h of heur) console.log('  heurística «' + h.nome + '»: ' + h.acertos.length + '/8' + (h.acertos.length ? ' (ordens ' + h.acertos.join(',') + ')' : ''));
