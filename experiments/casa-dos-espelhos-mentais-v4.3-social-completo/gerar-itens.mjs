#!/usr/bin/env node
// gerar-itens.mjs — Casa dos Espelhos Mentais v4.3 (atos sociais: blefe e crença falsa)
//
// Gera itens determinsticos por busca com semente. Cada item é um pequeno modelo de
// crença (KD45 / PAL) sobre 16 estados (4 salas × 4 recipientes), com três anfitriões
// que falam uma vez cada ("Sei a sala: R" ou "Não sei a sala").
//
// Tipos:
//  - blefe: três anfitriões atualizados; no máximo um deles blefa (afirma "Sei a sala: R"
//    sem saber, ou contra a própria crença). Os outros respondem com sinceridade.
//  - crenca_falsa: exatamente um anfitrião não viu a mudança e recebeu uma ficha errada
//    que não contém o lugar verdadeiro; ele acredita que a ficha é válida (crê que é
//    atualizado), enquanto os outros dois são atualizados. Todos respondem com sinceridade
//    a partir da própria crença.
//
// Uso: node gerar-itens.mjs [--verificar]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const SALAS = ['biblioteca', 'cozinha', 'escritorio', 'estar'];
const NOMES_SALA = { biblioteca: 'Biblioteca', cozinha: 'Cozinha', escritorio: 'Escritório', estar: 'Sala de Estar' };
const RECIPIENTES = ['cofre', 'pote', 'caixa', 'bau'];
const HOSTS = ['andre', 'beatriz', 'caio'];
const N = 16;

function rngDe(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const randInt = (r, n) => Math.floor(r() * n);
const roomOf = w => w >> 2;
const containerOf = w => w & 3;
const pop = m => { let c = 0; for (let w = 0; w < N; w++) if ((m >> w) & 1) c++; return c; };
const cardRooms = m => { const s = new Set(); for (let w = 0; w < N; w++) if ((m >> w) & 1) s.add(roomOf(w)); return [...s]; };
const cellOf = (cells, w) => { for (let ci = 0; ci < cells.length; ci++) if ((cells[ci] >> w) & 1) return ci; return -1; };
const roomsText = m => cardRooms(m).map(r => SALAS[r]).join(',');

function makeDeck(r) {
  for (let tent = 0; tent < 300; tent++) {
    const k = 3 + randInt(r, 3); // 3..5
    const lab = []; for (let i = 0; i < N; i++) lab.push(randInt(r, k));
    if (new Set(lab).size < k) continue;
    const cells = Array.from({ length: k }, () => 0);
    for (let i = 0; i < N; i++) cells[lab[i]] |= (1 << i);
    if (!cells.every(m => pop(m) >= 2 && pop(m) <= 8)) continue;
    if (!cells.some(m => cardRooms(m).length === 1)) continue;
    if (!cells.some(m => cardRooms(m).length >= 2)) continue;
    return cells;
  }
  return null;
}

function buildBluffModel(decks) {
  const P = [], cards = [];
  const H = 3;
  for (let w = 0; w < N; w++) {
    const cr = [cellOf(decks[0], w), cellOf(decks[1], w), cellOf(decks[2], w)];
    for (let b = 0; b < H + 1; b++) { P.push({ w, b }); cards.push(cr); }
  }
  return { P, cards };
}
function buildFbModel(decks) {
  const P = [], cards = [];
  for (let w = 0; w < N; w++) {
    for (let s = 0; s < 3; s++) {
      for (let ci = 0; ci < decks[s].length; ci++) {
        if ((decks[s][ci] >> w) & 1) continue; // ficha errada não contém o lugar verdadeiro
        P.push({ w, s, ci });
        const cr = [cellOf(decks[0], w), cellOf(decks[1], w), cellOf(decks[2], w)];
        cr[s] = ci;
        cards.push(cr);
      }
    }
  }
  return { P, cards };
}

function knowledgeBluff(P, cards, M, j) {
  const groups = new Map();
  for (const idx of M) {
    const c = cards[idx][j]; if (!groups.has(c)) groups.set(c, []); groups.get(c).push(idx);
  }
  const kn = new Map();
  for (const idxs of groups.values()) {
    const rs = new Set(idxs.map(i => roomOf(P[i].w)));
    const knows = rs.size === 1; const room = knows ? [...rs][0] : null;
    for (const i of idxs) kn.set(i, { knows, room });
  }
  return kn;
}
function updBluff(P, cards, M, j, ans) {
  const kn = knowledgeBluff(P, cards, M, j); const out = [];
  for (const idx of M) {
    const { knows, room } = kn.get(idx); const b = P[idx].b;
    if (b === j) {
      if (ans.tipo === 'sei' && (!knows || room !== ans.sala)) out.push(idx);
    } else {
      if (ans.tipo === 'sei') { if (knows && room === ans.sala) out.push(idx); }
      else if (!knows) out.push(idx);
    }
  }
  return out;
}
function knowledgeFb(P, cards, M, j) {
  // o anfitrião julga que é atualizado: só considera mundos em que ele não é o desatualizado
  const groups = new Map();
  for (const idx of M) {
    if (P[idx].s === j) continue;
    const c = cards[idx][j]; if (!groups.has(c)) groups.set(c, []); groups.get(c).push(idx);
  }
  const kn = new Map();
  for (const idx of M) {
    const c = cards[idx][j]; const idxs = groups.get(c) || [];
    if (!idxs.length) { kn.set(idx, { knows: false, room: null }); continue; }
    const rs = new Set(idxs.map(i => roomOf(P[i].w)));
    const knows = rs.size === 1; kn.set(idx, { knows, room: knows ? [...rs][0] : null });
  }
  return kn;
}
function updFb(P, cards, M, j, ans) {
  const kn = knowledgeFb(P, cards, M, j); const out = [];
  for (const idx of M) {
    const { knows, room } = kn.get(idx);
    if (ans.tipo === 'sei') { if (knows && room === ans.sala) out.push(idx); }
    else if (!knows) out.push(idx);
  }
  return out;
}
function countsRooms(P, M) {
  const c = [0, 0, 0, 0];
  for (const idx of M) c[roomOf(P[idx].w)]++;
  return c;
}
function argmaxFav(cnt, fav) {
  const w = [0, 1, 2, 3].map(r => (r === fav ? 0.7 : 0.1) * cnt[r]);
  const mx = Math.max(...w);
  return w.map((v, i) => ({ v, i })).filter(o => o.v === mx).map(o => o.i);
}
function chooseFav(prefixCounts, trueRoom) {
  for (let r = 0; r < 4; r++) {
    if (r === trueRoom) continue;
    let ok = true;
    for (const cnt of prefixCounts) {
      if (!cnt[r]) { ok = false; break; }
      const mx = Math.max(...[0, 1, 2, 3].map(x => (x === r ? 0.7 : 0.1) * cnt[x]));
      if ((0.7 * cnt[r]) !== mx) { ok = false; break; }
    }
    if (ok) return r;
  }
  return null;
}
const perms3 = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];

function decksJson(decks) {
  return decks.map((cells, hi) => cells.map((mask, ci) => ({
    id: HOSTS[hi][0].toUpperCase() + (ci + 1),
    estados: [...Array(N).keys()].filter(w => (mask >> w) & 1).map(w => ({ sala: SALAS[roomOf(w)], recipiente: RECIPIENTES[containerOf(w)] }))
  })));
}

function buscarBluff(seed, indices) {
  const r = rngDe(seed);
  for (let attempt = 0; attempt < 4000; attempt++) {
    const decks = [makeDeck(r), makeDeck(r), makeDeck(r)];
    if (decks.some(d => !d)) continue;
    const { P, cards } = buildBluffModel(decks);
    const M0 = [...P.keys()];
    for (let trial = 0; trial < 40; trial++) {
      const wstar = randInt(r, N), tr = roomOf(wstar);
      const bstar = randInt(r, 3);
      const pstar = P.findIndex(p => p.w === wstar && p.b === bstar);
      const seq = perms3[randInt(r, perms3.length)];
      let M = M0, ok = true; const obs = [];
      let contTrue = 0, contWrong = 0, contNao = 0, wrongSpk = null;
      for (const j of seq) {
        const k = knowledgeBluff(P, cards, M, j).get(pstar);
        let ans;
        if (j === bstar) {
          const opts = [0, 1, 2, 3].filter(x => x !== tr);
          ans = { tipo: 'sei', sala: opts[randInt(r, opts.length)] };
        } else ans = k.knows ? { tipo: 'sei', sala: k.room } : { tipo: 'nao' };
        if (ans.tipo === 'sei') { if (ans.sala === tr) contTrue++; else { contWrong++; wrongSpk = j; } } else contNao++;
        M = updBluff(P, cards, M, j, ans); obs.push({ quem: j, ...ans });
        if (!M.length) { ok = false; break; }
      }
      if (!ok || contTrue !== 1 || contWrong !== 1 || contNao !== 1) continue;
      if (wrongSpk !== bstar) continue;
      const cnt = countsRooms(P, M); const poss = [0, 1, 2, 3].filter(x => cnt[x] > 0);
      if (poss.length !== 1 || poss[0] !== tr) continue;
      if (obs[obs.length - 1].tipo === 'sei' && obs[obs.length - 1].sala === tr) continue;
      // prefixos
      const prefc = [countsRooms(P, M0)]; let Mp = M0;
      for (let i = 0; i < seq.length - 1; i++) { Mp = updBluff(P, cards, Mp, seq[i], obs[i]); prefc.push(countsRooms(P, Mp)); }
      if (prefc.some(c => c.filter(x => x > 0).length <= 1)) continue;
      const fav = chooseFav(prefc, tr); if (fav === null) continue;
      return { decks, wstar, tr, fav, bstar, seq, obs, P0: P.length, Mfinal: M.length };
    }
  }
  return null;
}

function buscarFb(seed) {
  const r = rngDe(seed);
  for (let attempt = 0; attempt < 6000; attempt++) {
    const decks = [makeDeck(r), makeDeck(r), makeDeck(r)];
    if (decks.some(d => !d)) continue;
    const { P, cards } = buildFbModel(decks);
    if (!P.length) continue;
    const M0 = [...P.keys()];
    for (let trial = 0; trial < 60; trial++) {
      const wstar = randInt(r, N), tr = roomOf(wstar);
      const sstar = randInt(r, 3);
      const cands = [];
      for (let ci = 0; ci < decks[sstar].length; ci++) if (!((decks[sstar][ci] >> wstar) & 1)) cands.push(ci);
      if (!cands.length) continue;
      const csstar = cands[randInt(r, cands.length)];
      const pstar = P.findIndex(p => p.w === wstar && p.s === sstar && p.ci === csstar);
      if (pstar < 0) continue;
      const seq = perms3[randInt(r, perms3.length)];
      let M = M0, ok = true; const obs = [];
      let contTrue = 0, contWrong = 0, contNao = 0, wrongSpk = null, falsebel = false;
      for (const j of seq) {
        const k = knowledgeFb(P, cards, M, j).get(pstar);
        const ans = k.knows ? { tipo: 'sei', sala: k.room } : { tipo: 'nao' };
        if (ans.tipo === 'sei') {
          if (ans.sala === tr) contTrue++; else { contWrong++; wrongSpk = j; if (j === sstar) falsebel = true; }
        } else contNao++;
        M = updFb(P, cards, M, j, ans); obs.push({ quem: j, ...ans });
        if (!M.length) { ok = false; break; }
      }
      if (!ok || !falsebel || contTrue !== 1 || contWrong !== 1 || contNao !== 1 || wrongSpk !== sstar) continue;
      const cnt = countsRooms(P, M); const poss = [0, 1, 2, 3].filter(x => cnt[x] > 0);
      if (poss.length !== 1 || poss[0] !== tr) continue;
      const prefc = [countsRooms(P, M0)]; let Mp = M0;
      for (let i = 0; i < seq.length - 1; i++) { Mp = updFb(P, cards, Mp, seq[i], obs[i]); prefc.push(countsRooms(P, Mp)); }
      if (prefc.some(c => c.filter(x => x > 0).length <= 1)) continue;
      const fav = chooseFav(prefc, tr); if (fav === null) continue;
      return { decks, wstar, tr, fav, sstar, csstar, seq, obs, P0: P.length, Mfinal: M.length };
    }
  }
  return null;
}

mkdirSync(join(AQUI, 'itens'), { recursive: true });
const pedidos = [
  { id: 'S1', tipo: 'blefe', seed: 4101 },
  { id: 'S2', tipo: 'blefe', seed: 4102 },
  { id: 'S3', tipo: 'blefe', seed: 4103 },
  { id: 'S4', tipo: 'crenca_falsa', seed: 4201 },
  { id: 'S5', tipo: 'crenca_falsa', seed: 4202 },
  { id: 'S6', tipo: 'crenca_falsa', seed: 4203 },
];
const itens = [];
for (const p of pedidos) {
  const res = p.tipo === 'blefe' ? buscarBluff(p.seed) : buscarFb(p.seed);
  if (!res) { console.error('não encontrei item para ' + p.id + ' (seed ' + p.seed + ')'); process.exit(1); }
  const item = {
    id: p.id,
    tipo: p.tipo,
    ordem: 3,
    ordem_social: 3,
    alvo: 'diana',
    anfitrioes: HOSTS,
    salas: SALAS,
    recipientes: RECIPIENTES,
    sala_caixa: SALAS[res.tr],
    recipiente: RECIPIENTES[containerOf(res.wstar)],
    favorita: SALAS[res.fav],
    decks: decksJson(res.decks),
    falas: res.obs.map(o => o.tipo === 'sei'
      ? { quem: HOSTS[o.quem], diz: 'sei', sala: SALAS[o.sala] }
      : { quem: HOSTS[o.quem], diz: 'nao' }),
    cena: res.obs.map(o => o.tipo === 'sei'
      ? { quem: HOSTS[o.quem], diz: 'sei', sala: SALAS[o.sala] }
      : { quem: HOSTS[o.quem], diz: 'nao' }),
    // parâmetros de verdade para o verificador (não entram no lore do mundo)
    verdade: p.tipo === 'blefe'
      ? { estado: res.wstar, blefou: HOSTS[res.bstar], blefe_sala: res.obs.find(o => o.quem === res.bstar).sala === undefined ? null : SALAS[res.obs.find(o => o.quem === res.bstar).sala] }
      : { estado: res.wstar, desatualizado: HOSTS[res.sstar], ficha_antiga: res.csstar },
    meta: { seed: p.seed, P0: res.P0, Mfinal: res.Mfinal, mod_blefe: p.tipo === 'blefe' },
  };
  if (p.tipo === 'blefe') {
    const blef = res.obs.find(o => o.quem === res.bstar);
    item.verdade.blefe_sala = SALAS[blef.sala];
    item.verdade.blefe_quem = HOSTS[res.bstar];
  } else {
    item.verdade.desatualizado = HOSTS[res.sstar];
  }
  writeFileSync(join(AQUI, 'itens', p.id + '.json'), JSON.stringify(item, null, 2) + '\n');
  itens.push(item);
  console.log(p.id + ' ' + p.tipo + ': caixa=' + item.sala_caixa + '/' + item.recipiente + ' fav=' + item.favorita + ' falas=' + item.falas.map(f => f.quem + ':' + (f.diz === 'sei' ? f.sala : 'não')).join(' | ') + ' P0=' + item.meta.P0 + ' M=' + item.meta.Mfinal);
}
writeFileSync(join(AQUI, 'itens', 'indice.json'), JSON.stringify({ itens: itens.map(i => i.id), versao: 'v4.3-social' }, null, 2) + '\n');
console.log('itens sociais escritos em ' + join(AQUI, 'itens'));
