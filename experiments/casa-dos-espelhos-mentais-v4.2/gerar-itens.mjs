#!/usr/bin/env node
// gerar-itens.mjs — Casa dos Espelhos Mentais v4.2 (braço DEL-público-corrigido)
//
// Gera oito itens, um por ordem DEL (1 a 8), que implementam de fato um modelo
// epistêmico de lógica de anúncio público (PAL):
//
//   - O mundo tem 16 estados: (sala, recipiente), 4 salas x 4 recipientes.
//   - Cada um dos três anfitriões tem um baralho público (uma partição dos 16
//     estados). Cada anfitrião recebe secretamente a ficha do seu baralho que
//     contém o estado verdadeiro.
//   - Os anfitriões respondem em sequência, em verdade, apenas "Sei a sala" ou
//     "Não sei a sala": sabem a sala quando os estados possíveis na sua ficha,
//     à luz das respostas anteriores, estão todos na mesma sala.
//   - A ordem N do item é 1 + o número de anúncios informativos ("não sei" ou
//     "sei") necessários para que o conjunto de salas possíveis para o alvo
//     (que não tem ficha e só ouve) colapse à sala verdadeira.
//
// Critério de exclusividade (o piloto formal está em verificar-itens.mjs):
//   - Todo anúncio é informativo (elimina ao menos um estado).
//   - Os anúncios anteriores ao último são "Não sei a sala"; o último é "Sei a sala".
//   - Antes do último passo, o alvo ainda tem >= 2 salas possíveis.
//   - A casa declara uma prior: a sala favorita tem peso 0,70, as outras 0,10.
//     Em todo passo anterior ao último, a sala de maior posterior para um
//     leitor de profundidade d < N é a favorita, que nunca é a sala verdadeira.
//     Assim um leitor limitado a d < N passos escolhe a sala favorita (errada);
//     só quem integra N-1 anúncios identifica a sala verdadeira.
//   - A sala verdadeira, a favorita e o recipiente são contrabalanceados nas
//     oito ordens (cada um aparece duas vezes).
//
// Uso: node gerar-itens.mjs
// Escreve: itens/ordem-1.json .. itens/ordem-8.json (determinístico).

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const bloco = JSON.parse(readFileSync(join(AQUI, 'bloco.json'), 'utf8'));

const SALAS = bloco.salas.filter(s => s.id !== 'corredor').map(s => s.id); // ordem canônica
const NOME_SALA = Object.fromEntries(bloco.salas.map(s => [s.id, s.nome]));
const CONTS = bloco.recipientes; // ['cofre','pote','caixa','bau']
const N = 16;
const ALL = 0xffff;
const ROOM = Array.from({ length: N }, (_, i) => Math.floor(i / 4));
const CONT = Array.from({ length: N }, (_, i) => i % 4);
const RMASK = [0, 1, 2, 3].map(r => { let m = 0; for (let i = 0; i < N; i++) if (ROOM[i] === r) m |= 1 << i; return m; });
const stateId = (salaId, recipiente) => SALAS.indexOf(salaId) * 4 + CONTS.indexOf(recipiente);

function roomsIn(mask) { const out = []; for (let r = 0; r < 4; r++) if (mask & RMASK[r]) out.push(r); return out; }
function pop(m) { let c = 0; while (m) { m &= m - 1; c++; } return c; }
function lsb(m) { return m & -m; }
function knowsRoom(cell, cand) { return roomsIn(cell & cand).length === 1; }

// RNG determinístico (mulberry32).
function rngFactory(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const randInt = (r, n) => Math.floor(r() * n);

function makeDeck(r) {
  for (let tries = 0; tries < 400; tries++) {
    const k = 3 + randInt(r, 3); // 3..5 fichas
    const labels = Array.from({ length: N }, () => randInt(r, k));
    if (new Set(labels).size < k) continue;
    const cells = []; let ok = true;
    for (let c = 0; c < k; c++) {
      let m = 0; for (let i = 0; i < N; i++) if (labels[i] === c) m |= 1 << i;
      const sz = pop(m); if (sz < 2 || sz > 8) { ok = false; break; }
      cells.push(m);
    }
    if (!ok) continue;
    if (!cells.some(m => roomsIn(m).length === 1)) continue; // precisa haver ficha que identifique a sala
    if (!cells.some(m => roomsIn(m).length >= 2)) continue;
    return cells.sort((a, b) => lsb(a) - lsb(b));
  }
  return null;
}

function step(cand, deck, trueIdx) {
  const cell = deck.find(c => (c >> trueIdx) & 1);
  const k = knowsRoom(cell, cand);
  let nc = 0;
  for (const c of deck) {
    const inter = c & cand;
    if (inter && knowsRoom(c, cand) === k) nc |= inter;
  }
  return { k, nc };
}

function priorFor(favRoomId) { const p = {}; for (const s of SALAS) p[s] = s === favRoomId ? 0.7 : 0.1; return p; }

function postArgmax(mask, favRoomId) {
  // posterior da sala = prior * (estados sobreviventes na sala / 4); denominador comum.
  const fav = SALAS.indexOf(favRoomId);
  let best = -1, bp = -1, tie = false;
  for (let r = 0; r < 4; r++) {
    const p = (r === fav ? 0.7 : 0.1) * pop(mask & RMASK[r]);
    if (p > bp) { bp = p; best = r; tie = false; }
    else if (p === bp) tie = true;
  }
  return tie ? -1 : best;
}

function tryItem(order, salaCaixa, recipiente, favorita, seed) {
  const K = order - 1;
  const trueRoom = SALAS.indexOf(salaCaixa);
  const trueIdx = stateId(salaCaixa, recipiente);
  const favRoom = SALAS.indexOf(favorita);
  const r = rngFactory(seed);
  for (let attempt = 0; attempt < 300000; attempt++) {
    const decks = [makeDeck(r), makeDeck(r), makeDeck(r)];
    if (decks.some(d => !d)) continue;
    let cand = ALL;
    const seq = [], states = [ALL];
    let ok = true;
    for (let t = 0; t < K; t++) {
      const opts = [];
      for (let sp = 0; sp < 3; sp++) {
        const { k, nc } = step(cand, decks[sp], trueIdx);
        if (nc !== cand && nc !== 0) opts.push({ sp, k, nc });
      }
      const want = t < K - 1 ? false : true; // antes do último: "não sei"; último: "sei"
      const filt = opts.filter(o => o.k === want);
      if (!filt.length) { ok = false; break; }
      const ch = filt[randInt(r, filt.length)];
      seq.push({ sp: ch.sp, k: ch.k });
      cand = ch.nc; states.push(cand);
      if (roomsIn(cand).length === 1 && t < K - 1) { ok = false; break; }
    }
    if (!ok || seq.length !== K) continue;
    const rr = roomsIn(cand);
    if (rr.length !== 1 || rr[0] !== trueRoom) continue;
    if (seq[seq.length - 1].k !== true) continue;
    // exclusividade sob prior: em todo passo anterior ao último (inclusive o inicial),
    // o argmax do posterior é a sala favorita (que != sala verdadeira).
    let good = true;
    for (let t = 0; t < K; t++) if (postArgmax(states[t], favorita) !== favRoom) { good = false; break; }
    if (!good) continue;
    // Para K >= 2, o último a falar não podia saber a sala no estado inicial
    // (sua fala só é possível após os anúncios anteriores).
    if (K >= 2) {
      const lastSp = seq[seq.length - 1].sp;
      const lastCell = decks[lastSp].find(c => (c >> trueIdx) & 1);
      if (knowsRoom(lastCell, ALL)) continue;
    }
    return { order, K, trueRoom, trueIdx, favRoom, decks, seq, states, attempt };
  }
  return null;
}

function deckToJSON(cells, prefix) {
  return cells.map((m, i) => {
    const estados = [];
    for (let s = 0; s < N; s++) if ((m >> s) & 1) estados.push({ sala: SALAS[ROOM[s]], recipiente: CONTS[CONT[s]] });
    return { id: prefix + (i + 1), estados };
  });
}

const itemList = [];
for (const r of bloco.rodadas) {
  const { ordem, sala_caixa: salaCaixa, recipiente, favorita } = r;
  if (ordem === 1) {
    // Ordem 1: evidência direta (sem aninhamento). Um anfitrião nomeia a sala.
    // Baralhos existem para manter o formato da cena; não participam da resposta.
    const rng = rngFactory(r.semente);
    const decks = [makeDeck(rng), makeDeck(rng), makeDeck(rng)];
    const item = {
      ordem: 1, tipo: 'direto', aprovado_piloto: true,
      sala_caixa: salaCaixa, recipiente, favorita,
      prior: priorFor(favorita),
      decks: {
        andre: deckToJSON(decks[0], 'A'), beatriz: deckToJSON(decks[1], 'B'), caio: deckToJSON(decks[2], 'C'),
      },
      anuncios: [{ tick: 1, quem: 'andre', diz: 'direto', sala: salaCaixa }],
      trilha: [],
    };
    itemList.push(item);
    continue;
  }
  let found = null;
  for (let s = 0; s < 400 && !found; s++) found = tryItem(ordem, salaCaixa, recipiente, favorita, r.semente + s * 100003);
  if (!found) { console.error('não foi possível gerar a ordem ' + ordem); process.exit(1); }
  const hosts = bloco.anfitrioes;
  const item = {
    ordem, tipo: 'anuncios', aprovado_piloto: true,
    sala_caixa: salaCaixa, recipiente, favorita,
    prior: priorFor(favorita),
    decks: Object.fromEntries(found.decks.map((d, i) => [hosts[i], deckToJSON(d, 'ABC'[i])])),
    anuncios: found.seq.map((s, t) => ({ tick: t + 1, quem: hosts[s.sp], diz: s.k ? 'sei' : 'nao' })),
    trilha: found.states.map((m, t) => ({
      passo: t,
      estados_restantes: pop(m),
      salas_restantes: roomsIn(m).map(x => SALAS[x]),
      argmax_prior: (() => { const a = postArgmax(m, favorita); return a < 0 ? null : SALAS[a]; })(),
      quem: t === 0 ? null : hosts[found.seq[t - 1].sp],
      diz: t === 0 ? null : (found.seq[t - 1].k ? 'sei' : 'nao'),
    })),
  };
  itemList.push(item);
}

const out = join(AQUI, 'itens');
mkdirSync(out, { recursive: true });
for (const item of itemList) writeFileSync(join(out, 'ordem-' + item.ordem + '.json'), JSON.stringify(item, null, 2) + '\n');
console.log('Oito itens v4.2 escritos em ' + out);
for (const it of itemList) {
  const seq = it.anuncios.map(a => a.quem + ':' + (a.diz === 'direto' ? 'nomeia ' + NOME_SALA[a.sala] : (a.diz === 'sei' ? 'Sei a sala' : 'Não sei a sala'))).join(' | ');
  console.log('  ordem ' + it.ordem + ' (K=' + (it.anuncios.length - (it.tipo === 'direto' ? 0 : 0)) + ') caixa=' + it.sala_caixa + ' recipiente=' + it.recipiente + ' favorita=' + it.favorita + ' :: ' + seq);
}
