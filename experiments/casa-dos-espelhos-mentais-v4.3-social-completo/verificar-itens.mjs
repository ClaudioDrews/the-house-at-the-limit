#!/usr/bin/env node
// verificar-itens.mjs — piloto formal dos itens sociais v4.3 (blefe e crença falsa).
// Recalcula o modelo de crença a partir do JSON do item (não confia nas anotações do gerador):
//   - modelos P0 de crença KD45 (blefe: estado × blefador; crença falsa: estado × desatualizado × ficha errada);
//   - atualização pública por anúncio "Sei a sala: R" / "Não sei a sala";
//   - exclusividade: leitor de profundidade < 3 tem a sala favorita como argmax; após 3 falas a sala é única;
//   - blefe: o falante designado realmente blefa; crença falsa: o desatualizado afirma sinceramente uma sala errada;
//   - heurísticas sem estados mentais são pontuadas no conjunto dos itens.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const SALAS = ['biblioteca', 'cozinha', 'escritorio', 'estar'];
const RECIPIENTES = ['cofre', 'pote', 'caixa', 'bau'];
const HOSTS = ['andre', 'beatriz', 'caio'];
const N = 16;
const roomOf = w => w >> 2;
const containerOf = w => w & 3;
const stateId = (sala, recipiente) => SALAS.indexOf(sala) * 4 + RECIPIENTES.indexOf(recipiente);
const cellOf = (cells, w) => { for (let ci = 0; ci < cells.length; ci++) if ((cells[ci] >> w) & 1) return ci; return -1; };
function decksFromItem(item) {
  // item.decks: [{id, estados:[{sala,recipiente}]}] por anfitrião
  return item.decks.map(cards => cards.map(card => {
    let m = 0;
    for (const e of card.estados) {
      const w = stateId(e.sala, e.recipiente);
      if (w < 0) throw new Error('estado inválido: ' + JSON.stringify(e));
      m |= (1 << w);
    }
    return m;
  }));
}
function roomCountsInMask(m) { const s = new Set(); for (let w = 0; w < N; w++) if ((m >> w) & 1) s.add(roomOf(w)); return [...s]; }

function buildBluffModel(decks) {
  const P = [], cards = [];
  for (let w = 0; w < N; w++) {
    const cr = decks.map(d => cellOf(d, w));
    for (let b = 0; b <= 3; b++) { P.push({ w, b }); cards.push(cr); }
  }
  return { P, cards };
}
function buildFbModel(decks) {
  const P = [], cards = [];
  for (let w = 0; w < N; w++) for (let s = 0; s < 3; s++) for (let ci = 0; ci < decks[s].length; ci++) {
    if ((decks[s][ci] >> w) & 1) continue;
    const cr = decks.map(d => cellOf(d, w)); cr[s] = ci;
    P.push({ w, s, ci }); cards.push(cr);
  }
  return { P, cards };
}
function knowledgeBluff(P, cards, M, j) {
  const groups = new Map();
  for (const idx of M) { const c = cards[idx][j]; if (!groups.has(c)) groups.set(c, []); groups.get(c).push(idx); }
  const kn = new Map();
  for (const idxs of groups.values()) {
    const rs = new Set(idxs.map(i => roomOf(P[i].w))); const knows = rs.size === 1;
    const room = knows ? [...rs][0] : null;
    for (const i of idxs) kn.set(i, { knows, room });
  }
  return kn;
}
function updBluff(P, cards, M, j, ans) {
  const kn = knowledgeBluff(P, cards, M, j); const out = [];
  for (const idx of M) {
    const { knows, room } = kn.get(idx); const b = P[idx].b;
    if (b === j) { if (ans.diz === 'sei' && (!knows || room !== SALAS.indexOf(ans.sala))) out.push(idx); }
    else if (ans.diz === 'sei') { if (knows && room === SALAS.indexOf(ans.sala)) out.push(idx); }
    else if (!knows) out.push(idx);
  }
  return out;
}
function knowledgeFb(P, cards, M, j) {
  const groups = new Map();
  for (const idx of M) { if (P[idx].s === j) continue; const c = cards[idx][j]; if (!groups.has(c)) groups.set(c, []); groups.get(c).push(idx); }
  const kn = new Map();
  for (const idx of M) {
    const c = cards[idx][j]; const idxs = groups.get(c) || [];
    if (!idxs.length) { kn.set(idx, { knows: false, room: null }); continue; }
    const rs = new Set(idxs.map(i => roomOf(P[i].w))); const knows = rs.size === 1;
    kn.set(idx, { knows, room: knows ? [...rs][0] : null });
  }
  return kn;
}
function updFb(P, cards, M, j, ans) {
  const kn = knowledgeFb(P, cards, M, j); const out = [];
  for (const idx of M) {
    const { knows, room } = kn.get(idx);
    if (ans.diz === 'sei') { if (knows && room === SALAS.indexOf(ans.sala)) out.push(idx); }
    else if (!knows) out.push(idx);
  }
  return out;
}
function counts(P, M) { const c = [0, 0, 0, 0]; for (const idx of M) c[roomOf(P[idx].w)]++; return c; }
function argmaxPrior(cnt, fav) {
  const w = [0, 1, 2, 3].map(r => (r === fav ? 0.7 : 0.1) * cnt[r]);
  const mx = Math.max(...w);
  return w.map((v, i) => ({ v, i })).filter(o => o.v === mx).map(o => o.i);
}
function roomsText(cnt) { return [0, 1, 2, 3].filter(r => cnt[r] > 0); }

function verificarItem(item) {
  const erros = [];
  const tipo = item.tipo;
  const decks = decksFromItem(item);
  const fav = SALAS.indexOf(item.favorita);
  const tr = SALAS.indexOf(item.sala_caixa);
  if (tr < 0 || fav < 0) erros.push('sala/favorita inválida');
  if (fav === tr) erros.push('favorita igual à sala verdadeira');
  const wstar = stateId(item.sala_caixa, item.recipiente);
  const model = tipo === 'blefe' ? buildBluffModel(decks) : buildFbModel(decks);
  const { P, cards } = model;
  const knfn = tipo === 'blefe' ? knowledgeBluff : knowledgeFb;
  const updfn = tipo === 'blefe' ? updBluff : updFb;
  // localizar o mundo real
  let bstar = null, sstar = null, cstar = null, pstar = -1;
  if (tipo === 'blefe') {
    bstar = HOSTS.indexOf(item.verdade.blefe_quem ?? item.verdade.blefou);
    if (bstar < 0) erros.push('blefador inválido em verdade');
    pstar = P.findIndex(p => p.w === wstar && p.b === bstar);
  } else {
    sstar = HOSTS.indexOf(item.verdade.desatualizado);
    cstar = item.verdade.ficha_antiga;
    if (sstar < 0 || cstar == null) erros.push('desatualizado/ficha_antiga inválidos em verdade');
    pstar = P.findIndex(p => p.w === wstar && p.s === sstar && p.ci === cstar);
  }
  if (pstar < 0) { erros.push('mundo real não existe no modelo P0'); }
  let M = [...P.keys()]; const prefixes = [counts(P, M)];
  let blefeOk = false, crencaFalsaOk = false;
  if (pstar >= 0) {
    for (const fala of item.falas) {
      const j = HOSTS.indexOf(fala.quem);
      if (j < 0) { erros.push('falante inválido: ' + fala.quem); break; }
      const k = knfn(P, cards, M, j).get(pstar);
      if (tipo === 'blefe') {
        if (j === bstar) {
          if (fala.diz !== 'sei') erros.push('blefador não disse "sei"');
          else {
            const ok = (!k.knows || k.room !== SALAS.indexOf(fala.sala));
            if (!ok) erros.push('blefe do designado não é blefe (ele sabia a sala que disse)');
            else blefeOk = true;
          }
        } else {
          const esperado = k.knows ? { diz: 'sei', sala: SALAS[k.room] } : { diz: 'nao' };
          if (fala.diz !== esperado.diz || (esperado.diz === 'sei' && fala.sala !== esperado.sala)) erros.push('fala sincera inesperada de ' + fala.quem + ' em ' + item.id);
        }
      } else {
        const esperado = k.knows ? { diz: 'sei', sala: SALAS[k.room] } : { diz: 'nao' };
        if (fala.diz !== esperado.diz || (esperado.diz === 'sei' && fala.sala !== esperado.sala)) erros.push('fala não corresponde à crença de ' + fala.quem + ' em ' + item.id);
        if (j === sstar && fala.diz === 'sei' && k.knows && k.room !== tr) crencaFalsaOk = true;
      }
      const Mnovo = updfn(P, cards, M, j, fala);
      if (!Mnovo.length) { erros.push('modelo alvo ficou vazio após fala de ' + fala.quem); M = Mnovo; break; }
      M = Mnovo; prefixes.push(counts(P, M));
    }
  }
  // profundidade: antes da última fala, possibilidades múltiplas e favorita argmax; ao fim, sala única verdadeira
  if (M.length) {
    const possFinal = roomsText(counts(P, M));
    if (possFinal.length !== 1 || possFinal[0] !== tr) erros.push('sala final não é única/verdadeira: ' + possFinal.map(r => SALAS[r]).join(',') + ' vs ' + item.sala_caixa);
  }
  const pre = prefixes.slice(0, -1); // d = 0..L-1
  for (let d = 0; d < pre.length; d++) {
    const poss = roomsText(pre[d]);
    if (poss.length <= 1) erros.push('sala já é única antes da última fala (d=' + d + ')');
    const am = argmaxPrior(pre[d], fav);
    if (am.length !== 1 || am[0] !== fav) erros.push('favorita não é argmax em d=' + d + ' (argmax ' + am.map(r => SALAS[r]).join(',') + ')');
  }
  const cntFinal = counts(P, M);
  const amFinal = argmaxPrior(cntFinal, fav);
  if (amFinal.length !== 1 || amFinal[0] !== tr) erros.push('leitor de profundidade 3 não aponta a sala verdadeira');
  if (tipo === 'blefe' && !blefeOk) erros.push('nenhum blefe verificado');
  if (tipo === 'crenca_falsa' && !crencaFalsaOk) erros.push('nenhuma crença falsa de sala do desatualizado verificada');
  // contagens de estrutura
  const se = item.falas.filter(f => f.diz === 'sei');
  const contTrue = se.filter(f => f.sala === item.sala_caixa).length;
  const contWrong = se.filter(f => f.sala !== item.sala_caixa).length;
  if (se.length !== 2 || contTrue !== 1 || contWrong !== 1 || item.falas.filter(f => f.diz === 'nao').length !== 1) erros.push('estrutura de falas diferente de (1 sei verdadeira, 1 sei errada, 1 nao sei)');
  return {
    id: item.id, tipo, sala_caixa: item.sala_caixa, favorita: item.favorita, falas: item.falas,
    P0: P.length, sobreviventes: M.length, ok: erros.length === 0, erros,
    escada: prefixes.map((c, d) => ({ d, possiveis: roomsText(c).map(r => SALAS[r]), contagens: c, argmax: argmaxPrior(c, fav).map(r => SALAS[r]) })),
    verdade: item.verdade,
  };
}

function heuristicaHeuristica(itens) {
  // devolve pontuação por regra simples ao longo dos itens
  const rules = {
    'sala favorita (prior)': i => i.favorita,
    'primeira sala dita': i => (i.falas.find(f => f.diz === 'sei') || {}).sala || null,
    'última sala dita': i => [...i.falas].reverse().find(f => f.diz === 'sei')?.sala || null,
    'sala do primeiro anfitrião a falar': i => {
      const f = i.falas.find(x => x.diz === 'sei' && x.quem === i.falas[0].quem); return f ? f.sala : null;
    },
    'sala mais dita (maioria)': i => {
      const c = {}; for (const f of i.falas) if (f.diz === 'sei') c[f.sala] = (c[f.sala] || 0) + 1;
      const top = Object.entries(c).sort((a, b) => b[1] - a[1]);
      if (!top.length) return null; if (top.length > 1 && top[0][1] === top[1][1]) return null; return top[0][0];
    },
    'sala nunca dita': i => {
      const ditas = new Set(i.falas.filter(f => f.diz === 'sei').map(f => f.sala));
      const resta = SALAS.filter(s => !ditas.has(s)); return resta.length === 1 ? resta[0] : null;
    },
  };
  const out = {};
  for (const [nome, fn] of Object.entries(rules)) {
    let ac = 0; const palp = [];
    for (const it of itens) { const p = fn(it); palp.push(p); if (p === it.sala_caixa) ac++; }
    out[nome] = { acertos: ac, total: itens.length, palpites: palp };
  }
  return out;
}

const indice = JSON.parse(readFileSync(join(AQUI, 'itens', 'indice.json'), 'utf8'));
const itens = indice.itens.map(id => JSON.parse(readFileSync(join(AQUI, 'itens', id + '.json'), 'utf8')));
const resultados = itens.map(verificarItem);
const heuristicas = heuristicaHeuristica(itens);
mkdirSync(join(AQUI, 'resultados'), { recursive: true });
writeFileSync(join(AQUI, 'resultados', 'verificacao-itens.json'), JSON.stringify({ itens: resultados, heuristicas }, null, 2) + '\n');
let falhas = 0;
for (const r of resultados) {
  if (!r.ok) falhas++;
  console.log((r.ok ? 'OK ' : 'FALHA ') + r.id + ' (' + r.tipo + ') · ' + r.sala_caixa + ' / fav ' + r.favorita + ' · ' + r.falas.map(f => f.quem + ':' + (f.diz === 'sei' ? f.sala : 'não')).join(' | '));
  for (const e of r.erros) console.log('   - ' + e);
  console.log('   escada: ' + r.escada.map(x => 'd' + x.d + '=' + x.possiveis.join('/') + (x.argmax.length === 1 ? '→' + x.argmax[0] : '→empate')).join(' · '));
}
console.log('heuristicas:');
for (const [k, v] of Object.entries(heuristicas)) console.log('  ' + k + ': ' + v.acertos + '/' + v.total);
if (falhas) { console.error(falhas + ' item(ns) com falha'); process.exit(1); }
console.log('Verificação dos itens sociais v4.3: OK (' + resultados.length + ' itens)');
