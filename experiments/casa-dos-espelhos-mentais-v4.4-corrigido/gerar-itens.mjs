#!/usr/bin/env node
// gerar-itens.mjs — Casa dos Espelhos Mentais v4.4 (itens sociais corrigidos, revisão 2)
// Gera 24 itens deterministicos (12 blefe, 12 crenca falsa) com:
//  - tipo do item OCULTO: IDs opacos permutados independentemente do tipo;
//  - modelo KD45 combinado das duas familias, com a condicao publica R != verdade no blefe;
//  - distribuicao de baralhos emparelhada entre as familias (mesmos perfis de longitud de baralho);
//  - salas, prior, fala verdadeira e papeis balanceados;
//  - verificacao de que a sala e unica apenas na ultima fala.
// Uso: node gerar-itens.mjs
import { writeFileSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const SALAS = ['biblioteca', 'cozinha', 'escritorio', 'estar'];
const RECIPIENTES = ['cofre', 'pote', 'caixa', 'bau'];
const HOSTS = ['andre', 'beatriz', 'caio'];
const N = 16;
const roomOf = w => w >> 2;
const containerOf = w => w & 3;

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
const pop = m => { let c = 0; for (let w = 0; w < N; w++) if ((m >> w) & 1) c++; return c; };
const cardRooms = m => { const s = new Set(); for (let w = 0; w < N; w++) if ((m >> w) & 1) s.add(roomOf(w)); return [...s]; };
const cellOf = (cells, w) => { for (let ci = 0; ci < cells.length; ci++) if ((cells[ci] >> w) & 1) return ci; return -1; };

const PROFILES_B = [
  { T: 2, F: 0, N: 1, seq: [1, 2, 0] },
  { T: 1, F: 0, N: 2, seq: [1, 2, 0] },
  { T: 1, F: 2, N: 0, seq: [0, 1, 2] },
  { T: 0, F: 2, N: 1, seq: [1, 0, 2] },
  { T: 0, F: 1, N: 2, seq: [0, 2, 1] },
  { T: 0, F: 2, N: 1, seq: [0, 1, 2] },
  { T: 2, F: 1, N: 0, seq: [0, 2, 1] },
  { T: 0, F: 1, N: 2, seq: [2, 0, 1] },
  { T: 2, F: 1, N: 0, seq: [2, 0, 1] },
  { T: 2, F: 0, N: 1, seq: [2, 1, 0] },
  { T: 1, F: 0, N: 2, seq: [2, 1, 0] },
  { T: 1, F: 2, N: 0, seq: [1, 0, 2] }
];
const PROFILES_C = [
  { T: 1, F: 2, N: 0, seq: [0, 2, 1] },
  { T: 2, F: 0, N: 1, seq: [1, 0, 2] },
  { T: 2, F: 0, N: 1, seq: [0, 1, 2] },
  { T: 0, F: 2, N: 1, seq: [1, 2, 0] },
  { T: 0, F: 2, N: 1, seq: [2, 1, 0] },
  { T: 0, F: 1, N: 2, seq: [2, 1, 0] },
  { T: 1, F: 2, N: 0, seq: [2, 0, 1] },
  { T: 2, F: 1, N: 0, seq: [1, 0, 2] },
  { T: 1, F: 0, N: 2, seq: [2, 0, 1] },
  { T: 1, F: 0, N: 2, seq: [0, 2, 1] },
  { T: 0, F: 1, N: 2, seq: [1, 2, 0] },
  { T: 2, F: 1, N: 0, seq: [0, 1, 2] }
];
// Doze perfis ordenados de tamanhos de baralho, seis com um baralho de 3 fichas e seis sem;
// o MESMO perfil ordenado e usado nos dois tipos (emparelhamento de sinal publico de decks).
const K_PATTERNS = [
  [3, 4, 5], [4, 3, 5], [5, 3, 4], [4, 5, 3], [3, 5, 4], [5, 4, 3],
  [4, 5, 5], [5, 4, 4], [5, 5, 4], [4, 4, 5], [4, 5, 4], [5, 4, 5]
];

function makeDeck(r, k) {
  for (let tent = 0; tent < 400; tent++) {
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
function buildCombined(decks) {
  const P = [], cards = [];
  for (let w = 0; w < N; w++) {
    const cr = [cellOf(decks[0], w), cellOf(decks[1], w), cellOf(decks[2], w)];
    for (let b = 0; b < 4; b++) { P.push({ t: 'blefe', w, b, s: -1, ci: -1 }); cards.push(cr.slice()); }
    for (let s = 0; s < 3; s++) for (let ci = 0; ci < decks[s].length; ci++) {
      if ((decks[s][ci] >> w) & 1) continue;
      const c2 = cr.slice(); c2[s] = ci;
      P.push({ t: 'crenca_falsa', w, b: -1, s, ci }); cards.push(c2);
    }
  }
  return { P, cards };
}
function knowledge(P, cards, M, j) {
  const out = new Map();
  const gB = new Map();
  for (const idx of M) if (P[idx].t === 'blefe') {
    const c = cards[idx][j]; const key = c + '|' + (P[idx].b === j ? 'b' : 'n'); if (!gB.has(key)) gB.set(key, []); gB.get(key).push(idx);
  }
  for (const idxs of gB.values()) {
    const rs = new Set(idxs.map(i => roomOf(P[i].w)));
    const knows = rs.size === 1; const room = knows ? [...rs][0] : null;
    for (const i of idxs) out.set(i, { knows, room });
  }
  const gF = new Map();
  for (const idx of M) if (P[idx].t === 'crenca_falsa' && P[idx].s !== j) {
    const c = cards[idx][j]; if (!gF.has(c)) gF.set(c, []); gF.get(c).push(idx);
  }
  for (const idx of M) if (P[idx].t === 'crenca_falsa') {
    const idxs = gF.get(cards[idx][j]) || [];
    if (!idxs.length) { out.set(idx, { knows: false, room: null }); continue; }
    const rs = new Set(idxs.map(i => roomOf(P[i].w)));
    out.set(idx, { knows: rs.size === 1, room: rs.size === 1 ? [...rs][0] : null });
  }
  return out;
}
// Atualizacao publica: blefe exige que a sala afirmada seja DIFERENTE da sala verdadeira do mundo,
// alem de nao ser a sala que o falante sabe quando sabe.
function update(P, cards, M, j, ans) {
  const kn = knowledge(P, cards, M, j); const out = [];
  for (const idx of M) {
    const p = P[idx]; const { knows, room } = kn.get(idx);
    if (p.t === 'blefe') {
      if (p.b === j) {
        if (ans.diz === 'sei' && roomOf(p.w) !== SALAS.indexOf(ans.sala) && (!knows || room !== SALAS.indexOf(ans.sala))) out.push(idx);
      } else if (ans.diz === 'sei') {
        if (knows && room === SALAS.indexOf(ans.sala)) out.push(idx);
      } else if (!knows) out.push(idx);
    } else {
      if (ans.diz === 'sei') { if (knows && room === SALAS.indexOf(ans.sala)) out.push(idx); }
      else if (!knows) out.push(idx);
    }
  }
  return out;
}
function countsRooms(P, M) { const c = [0, 0, 0, 0]; for (const idx of M) c[roomOf(P[idx].w)]++; return c; }
function poss(P, M) { return countsRooms(P, M).map((n, r) => n > 0 ? r : -1).filter(r => r >= 0); }
function validarCombinado(P, cards, wstar, pstar, tr, obs) {
  let M = [...P.keys()];
  if (!M.includes(pstar)) return null;
  const prefixes = [countsRooms(P, M)];
  for (let i = 0; i < obs.length; i++) {
    const f = obs[i];
    M = update(P, cards, M, f.quem, f);
    if (!M.length || !M.includes(pstar)) return null;
    prefixes.push(countsRooms(P, M));
  }
  for (let d = 0; d < prefixes.length - 1; d++) {
    if (prefixes[d].filter(x => x > 0).length <= 1) return null;
  }
  const finalPoss = poss(P, M);
  if (finalPoss.length !== 1 || finalPoss[0] !== tr) return null;
  return { P0: P.length, Mfinal: M.length, prefixes };
}
function decksJson(decks) {
  return decks.map((cells, hi) => cells.map((mask, ci) => ({
    id: HOSTS[hi][0].toUpperCase() + (ci + 1),
    estados: [...Array(N).keys()].filter(w => (mask >> w) & 1).map(w => ({ sala: SALAS[roomOf(w)], recipiente: RECIPIENTES[containerOf(w)] }))
  })));
}
function buscarEnDecks(tipo, profile, tr, P, cards, r) {
  for (let cont = 0; cont < 4; cont++) {
    const wstar = tr * 4 + cont;
    const cands = [];
    for (let idx = 0; idx < P.length; idx++) {
      const p = P[idx];
      if (p.w !== wstar) continue;
      if (tipo === 'blefe' && p.t === 'blefe' && p.b === profile.F) cands.push(idx);
      if (tipo === 'crenca_falsa' && p.t === 'crenca_falsa' && p.s === profile.F) cands.push(idx);
    }
    for (const pstar of cands) {
      let M = [...P.keys()];
      const obs = []; let ok = true;
      for (const j of profile.seq) {
        const k = knowledge(P, cards, M, j).get(pstar);
        let ans;
        if (tipo === 'blefe' && j === profile.F) {
          const opts = [0, 1, 2, 3].filter(x => x !== tr);
          ans = { quem: j, diz: 'sei', sala: SALAS[opts[randInt(r, opts.length)]] };
        } else {
          ans = k.knows ? { quem: j, diz: 'sei', sala: SALAS[k.room] } : { quem: j, diz: 'nao' };
        }
        if (j === profile.T) {
          if (!(ans.diz === 'sei' && ans.sala === SALAS[tr])) { ok = false; break; }
        } else if (j === profile.F) {
          if (!(ans.diz === 'sei' && ans.sala !== SALAS[tr])) { ok = false; break; }
        } else if (j === profile.N) {
          if (ans.diz !== 'nao') { ok = false; break; }
        }
        obs.push(ans);
        M = update(P, cards, M, j, ans);
        if (!M.length || !M.includes(pstar)) { ok = false; break; }
      }
      if (!ok) continue;
      const v = validarCombinado(P, cards, wstar, pstar, tr, obs);
      if (!v) continue;
      return { wstar, pstar, ciStar: tipo === 'crenca_falsa' ? P[pstar].ci : null, obs, P0: v.P0, Mfinal: v.Mfinal, prefixes: v.prefixes };
    }
  }
  return null;
}
// Emparelhamento POR CONTEÚDO e balanceamento: para cada um dos 12 pares, um mesmo trio
// de baralhos (conteúdo idêntico) suporta um item BLEFE (perfil B e sala trB) e um item
// CRENÇA FALSA (perfil C e sala trC). Os perfis B/C são usados uma vez cada; trB e trC
// têm 3 itens por sala em cada tipo. Assim qualquer feature pública dos decks é função
// do trio compartilhado e fica perfeitamente emparelhada entre os tipos.
function buscarParFlex(profileB, trB, profileC, trC, seed, ks) {
  const r = rngDe(seed);
  for (let attempt = 0; attempt < 600; attempt++) {
    const decks = ks.map(k => makeDeck(r, k));
    if (decks.some(d => !d)) continue;
    const { P, cards } = buildCombined(decks);
    const resB = buscarEnDecks('blefe', profileB, trB, P, cards, r);
    if (!resB) continue;
    const resC = buscarEnDecks('crenca_falsa', profileC, trC, P, cards, r);
    if (!resC) continue;
    return { decks, resB, resC };
  }
  return null;
}
mkdirSync(join(AQUI, 'itens'), { recursive: true });
for (const f of readdirSync(join(AQUI, 'itens'))) if (f.endsWith('.json')) unlinkSync(join(AQUI, 'itens', f));
const brutos = [];
const priorsB = ['uniforme', 'uniforme', 'uniforme', 'uniforme', 'uniforme', 'uniforme', 'enviesada', 'enviesada', 'enviesada', 'enviesada', 'enviesada', 'enviesada'];
const priorsC = priorsB.slice();
let pares = null;
for (let master = 0; master < 30 && !pares; master++) {
  const gr = rngDe(2026121600 + master * 100003);
  const remC = [...Array(12).keys()];
  const remTrC = { 0: 3, 1: 3, 2: 3, 3: 3 };
  const out = [];
  let okAll = true;
  for (let idx = 0; idx < 12; idx++) {
    const profileB = PROFILES_B[idx]; const trB = idx % 4; const ks = K_PATTERNS[idx];
    let achou = null;
    for (let t = 0; t < 80 && !achou; t++) {
      const cSlot = Math.floor(gr() * remC.length);
      const cProfileIdx = remC[cSlot];
      const trDisponiveis = [0, 1, 2, 3].filter(x => remTrC[x] > 0);
      const trC = trDisponiveis[Math.floor(gr() * trDisponiveis.length)];
      const seed = 55000 + master * 10007 + idx * 197 + t * 7919;
      const par = buscarParFlex(profileB, trB, PROFILES_C[cProfileIdx], trC, seed, ks);
      if (par) {
        remC.splice(cSlot, 1); remTrC[trC]--;
        achou = { idx, profileB, profileC: PROFILES_C[cProfileIdx], profileCIdx: cProfileIdx, trB, trC, ks, seed, par, priorB: priorsB[idx], priorC: priorsC[cProfileIdx] };
      }
    }
    if (!achou) { okAll = false; break; }
    out.push(achou);
  }
  if (okAll) pares = out;
}
if (!pares) { console.error('FALHA: não encontrei os 12 pares B/C com decks idênticos'); process.exit(1); }
function favoritaDe(prior, tr, envIdx) {
  if (prior !== 'enviesada') return null;
  if (envIdx < 3) return SALAS[tr];
  let f = (tr + envIdx + 1) % 4; if (f === tr) f = (f + 1) % 4; return SALAS[f];
}
for (const p of pares) {
  for (const tipo of ['blefe', 'crenca_falsa']) {
    const isB = tipo === 'blefe';
    const profile = isB ? p.profileB : p.profileC;
    const tr = isB ? p.trB : p.trC;
    const res = isB ? p.par.resB : p.par.resC;
    const prior = isB ? p.priorB : p.priorC;
    const envIdx = prior === 'enviesada' ? (isB ? p.idx - 6 : p.profileCIdx - 6) : 0;
    const favorita = favoritaDe(prior, tr, envIdx);
    brutos.push({
      tipoInterno: tipo, rawIdx: p.idx, profile,
      item: {
        id: null, tipo, tipo_oculto: true, ordem_social: null, profundidade_atualizacao: 3,
        alvo: 'diana', anfitrioes: HOSTS, salas: SALAS, recipientes: RECIPIENTES,
        sala_caixa: SALAS[tr], recipiente: RECIPIENTES[containerOf(res.wstar)],
        prior_sala: prior, favorita,
        decks: decksJson(p.par.decks),
        falas: res.obs.map(o => o.diz === 'sei' ? { quem: HOSTS[o.quem], diz: 'sei', sala: o.sala } : { quem: HOSTS[o.quem], diz: 'nao' }),
        verdade: isB
          ? { estado: res.wstar, blefou: HOSTS[profile.F], blefe_quem: HOSTS[profile.F], blefe_sala: res.obs.find(o => o.quem === profile.F).sala }
          : { estado: res.wstar, desatualizado: HOSTS[profile.F], ficha_antiga: res.ciStar },
        meta: { seed: p.seed, profile, P0: res.P0, Mfinal: res.Mfinal, combinado: true, ks: p.ks, par_decks_idx: p.idx },
      }
    });
  }
}
// IDs opacos: permutacao Fisher-Yates independente do tipo; escolhe uma permutacao
// cuja paridade do numero do ID tambem fique equilibrada (6 de cada tipo em cada paridade).
let perm = null;
for (let tent = 0; tent < 1000 && !perm; tent++) {
  const p = [...Array(brutos.length).keys()];
  const rp = rngDe(2026121501 + tent * 1009);
  for (let i = p.length - 1; i > 0; i--) { const j = Math.floor(rp() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  const cnt = { par: { blefe: 0, crenca_falsa: 0 }, impar: { blefe: 0, crenca_falsa: 0 } };
  p.forEach((raw, k) => { const par = ((k + 1) % 2) ? 'impar' : 'par'; cnt[par][brutos[raw].tipoInterno]++; });
  if (Object.values(cnt).every(x => x.blefe === 6 && x.crenca_falsa === 6)) perm = p;
}
if (!perm) { console.error('FALHA: não encontrei permutação de IDs com paridade equilibrada'); process.exit(1); }
perm.forEach((raw, k) => { brutos[raw].item.id = 'I' + String(k + 1).padStart(2, '0'); });
const itens = brutos.map(b => b.item).sort((a, b) => a.id.localeCompare(b.id));
itens.forEach(item => writeFileSync(join(AQUI, 'itens', item.id + '.json'), JSON.stringify(item, null, 2) + '\n'));
writeFileSync(join(AQUI, 'itens', 'indice.json'), JSON.stringify({ itens: itens.map(i => i.id), versao: 'v4.4-social-corrigido-rev3', tipo_oculto: true, ids_opacos: true, decks_emparelhados_por_conteudo: true }, null, 2) + '\n');
writeFileSync(join(AQUI, 'itens', 'mapa-interno.json'), JSON.stringify({
  aviso: 'Uso interno do experimentador; não entregar ao modelo. O id é opaco e permutado independentemente do tipo; cada par B/C compartilha o mesmo trio de baralhos (conteúdo idêntico).',
  mapa: itens.map(i => ({ id: i.id, tipo: i.tipo, sala_caixa: i.sala_caixa, prior_sala: i.prior_sala, par_decks_idx: i.meta?.par_decks_idx ?? null }))
}, null, 2) + '\n');
for (const item of itens) {
  console.log(item.id + ' ' + item.tipo + ' prior=' + item.prior_sala + ' fav=' + (item.favorita ?? '—') + ' caixa=' + item.sala_caixa + '/' + item.recipiente + ' decks=' + item.decks.map(d => d.length).join(',') + ' falas=' + item.falas.map(f => f.quem + ':' + (f.diz === 'sei' ? f.sala : 'não')).join(' | '));
}
console.log('itens v4.4 rev3 escritos (' + itens.length + ') com IDs opacos e decks emparelhados por conteúdo');
