#!/usr/bin/env node
// verificar-itens.mjs — verificação formal dos itens sociais v4.4 (revisão 2)
// Recalcula a partir do JSON do item, sem confiar nas anotações do gerador:
//  - cobertura/partição dos baralhos (16 estados, sem sobreposição/faltas);
//  - P0 combinado: famílias BLEFE e CRENÇA FALSA, tipo oculto, IDs opacos;
//  - processo gerativo separado em peso-base normalizado (soma 1) e likelihood de anúncio;
//  - atualização pública com a condição R != verdade no blefe, suporte único só na última fala;
//  - posterior em todos os prefixos (d=0..3), não só no final degenerado;
//  - bateria adversarial de atalhos públicos, incluindo classificadores de tipo por ID/baralhos/P0;
//  - testes unitários positivos/negativos das regras do atualizador.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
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
  return item.decks.map(cards => cards.map(card => {
    let m = 0; for (const e of card.estados) { const w = stateId(e.sala, e.recipiente); if (w < 0) throw new Error('estado inválido'); m |= (1 << w); }
    return m;
  }));
}
function checkDecks(decks, erros) {
  if (decks.length !== 3) erros.push('baralhos: devem ser 3 anfitriões');
  for (let j = 0; j < decks.length; j++) {
    const cells = decks[j]; const seen = new Array(N).fill(0);
    if (!cells.length) erros.push('baralho ' + HOSTS[j] + ' vazio');
    for (const m of cells) { if (!m) erros.push('carta vazia em ' + HOSTS[j]); for (let w = 0; w < N; w++) if ((m >> w) & 1) seen[w]++; }
    if (!seen.every(x => x === 1)) erros.push('baralho de ' + HOSTS[j] + ' não é partição dos 16 estados');
  }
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
function update(P, cards, M, j, ans) {
  const kn = knowledge(P, cards, M, j); const out = [];
  for (const idx of M) {
    const p = P[idx]; const { knows, room } = kn.get(idx);
    if (p.t === 'blefe') {
      if (p.b === j) {
        if (ans.diz === 'sei' && roomOf(p.w) !== SALAS.indexOf(ans.sala) &&
            (!knows || room !== SALAS.indexOf(ans.sala))) out.push(idx);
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
function roomCounts(P, M) { const c = [0, 0, 0, 0]; for (const idx of M) c[roomOf(P[idx].w)]++; return c; }
function possRooms(P, M) { return roomCounts(P, M).map((n, r) => n > 0 ? SALAS[r] : null).filter(Boolean); }
function roomPrior(item) {
  const pi = new Array(4).fill(0.25);
  if (item.prior_sala === 'enviesada') {
    const fav = SALAS.indexOf(item.favorita);
    for (let r = 0; r < 4; r++) pi[r] = r === fav ? 0.70 : 0.10;
    return { pi, ok: fav >= 0 };
  }
  return { pi, ok: item.prior_sala === 'uniforme' && item.favorita == null };
}
// Peso-base P0 normalizado: soma exatamente 1 (0,5 por família antes de qualquer fala).
function baseWorldWeights(item, P, decks, erros) {
  const { pi, ok } = roomPrior(item);
  if (!ok) erros.push('prior/favorita inválidos');
  const w = P.map((p) => {
    const pr = pi[roomOf(p.w)] * 0.25; // sala * recipiente
    if (p.t === 'blefe') return 0.5 * pr * 0.25; // tipo 0,5 * blefador 1/4 (inclui nenhum)
    let m = 0; for (let ci = 0; ci < decks[p.s].length; ci++) if (!((decks[p.s][ci] >> p.w) & 1)) m++;
    return 0.5 * pr * (1 / 3) * (1 / m); // tipo 0,5 * desatualizado 1/3 * ficha errada 1/m
  });
  const soma = w.reduce((a, b) => a + b, 0);
  if (Math.abs(soma - 1) > 1e-9) erros.push('P0-base não soma 1: ' + soma);
  let massB = 0, massC = 0;
  P.forEach((p, i) => { if (p.t === 'blefe') massB += w[i]; else massC += w[i]; });
  if (Math.abs(massB - 0.5) > 1e-9) erros.push('massa P0 da família blefe ≠ 0,5: ' + massB);
  if (Math.abs(massC - 0.5) > 1e-9) erros.push('massa P0 da família crenca_falsa ≠ 0,5: ' + massC);
  return w;
}
// Likelihood do anúncio observado para um mundo sobrevivente: só o blefador que emite
// "Sei R" tem escolha aleatória entre 3 salas erradas (1/3); os demais são determinísticos.
function likelihoodAnuncio(p, j, fala) {
  if (p.t === 'blefe' && p.b === j && fala.diz === 'sei') return 1 / 3;
  return 1;
}
function posteriorDe(P, M, weights) {
  const post = [0, 0, 0, 0]; let tot = 0;
  for (const idx of M) { post[roomOf(P[idx].w)] += weights[idx]; tot += weights[idx]; }
  return { post: tot > 0 ? post.map(x => x / tot) : post, tot };
}
function argmax(arr) { const mx = Math.max(...arr); return arr.map((v, i) => v === mx ? i : -1).filter(i => i >= 0); }
const r6 = x => Math.round(x * 1e6) / 1e6;

function testesModelo() {
  const erros = [];
  const S = SALAS;
  // (1) blefador incerto nomeando a sala verdadeira do mundo: mundo rejeitado.
  {
    const P = [{ t: 'blefe', w: 0, b: 0 }, { t: 'blefe', w: 4, b: 0 }];
    const cards = [[0, 0], [0, 0]]; // mesma carta: incerto entre biblioteca (0) e cozinha (4)
    const out = update(P, cards, [0, 1], 0, { quem: 0, diz: 'sei', sala: S[0] });
    if (!(out.length === 1 && out[0] === 1)) erros.push('teste blefador incerto + sala verdadeira não rejeitou o mundo verdadeiro');
  }
  // (2) blefador incerto nomeando sala diferente da verdadeira: aceito no mundo em que é blefe.
  {
    const P = [{ t: 'blefe', w: 4, b: 0 }];
    const cards = [[0]]; // sabe cozinha (4)
    const out = update(P, cards, [0], 0, { quem: 0, diz: 'sei', sala: S[0] });
    if (!(out.length === 1 && out[0] === 0)) erros.push('teste blefador certo + sala diferente não foi aceito');
  }
  // (3) blefador certo nomeando a própria sala: rejeitado (não é blefe).
  {
    const P = [{ t: 'blefe', w: 0, b: 0 }];
    const cards = [[0]];
    const out = update(P, cards, [0], 0, { quem: 0, diz: 'sei', sala: S[0] });
    if (out.length !== 0) erros.push('teste blefador certo + sala verdadeira não foi rejeitado');
  }
  // (4) não blefador sincero incerto diz "não sei" e permanece; conhecendo, diz a sala certa.
  {
    const P = [{ t: 'blefe', w: 0, b: 3 }, { t: 'blefe', w: 4, b: 3 }];
    const cards = [[0, 0], [0, 0]];
    const out = update(P, cards, [0, 1], 0, { quem: 0, diz: 'nao' });
    if (out.length !== 2) erros.push('teste sincero incerto (não sei) não preservou os dois mundos');
    const out2 = update(P, [[0], [1]], [0], 0, { quem: 0, diz: 'sei', sala: S[1] });
    if (out2.length !== 0) erros.push('teste sincero não rejeitou sala diferente da sua carta');
  }
  // (5) crença falsa: o DESATUALIZADO (s=0, falante j=0) usa a própria carta errada e é preservado
  // quando fala a sala que a carta antiga determina; com uma carta de referência (s!=0) que tem a
  // mesma célula observada, a crença do desatualizado é não vazia e determinada.
  {
    const P = [
      { t: 'crenca_falsa', w: 0, b: -1, s: 0, ci: 1 }, // mundo real: biblioteca; desatualizado 0
      { t: 'crenca_falsa', w: 4, b: -1, s: 1, ci: 0 }  // referência (s!=0): cozinha, mesma carta 1 de j=0
    ];
    const cards = [[1, 0, 0], [1, 0, 0]];
    const outCerto = update(P, cards, [0, 1], 0, { quem: 0, diz: 'sei', sala: S[1] });
    if (!(outCerto.includes(0) && outCerto.includes(1))) erros.push('teste desatualizado sincero (j=0) não preservou o mundo real e a referência');
    const outErrado = update(P, cards, [0, 1], 0, { quem: 0, diz: 'sei', sala: S[0] });
    if (outErrado.length !== 0) erros.push('teste desatualizado sincero (j=0) não rejeitou a sala fora da sua crença');
  }
  if (erros.length) { console.error('FALHA nos testes de modelo:\n - ' + erros.join('\n - ')); process.exit(1); }
  console.log('Testes de modelo: OK (5 casos positivos/negativos)');
}

function verificarItem(item) {
  const erros = [];
  const tipo = item.tipo;
  if (!['blefe', 'crenca_falsa'].includes(tipo)) erros.push('tipo inválido');
  if (item.tipo_oculto !== true) erros.push('tipo_oculto deve ser true');
  if (!/^I\d\d$/.test(String(item.id))) erros.push('id não é opaco Ixx');
  const tr = SALAS.indexOf(item.sala_caixa);
  if (tr < 0 || RECIPIENTES.indexOf(item.recipiente) < 0) erros.push('sala/recipiente inválidos');
  const decks = decksFromItem(item);
  checkDecks(decks, erros);
  const { P, cards } = buildCombined(decks);
  const wstar = stateId(item.sala_caixa, item.recipiente);
  const base = baseWorldWeights(item, P, decks, erros);
  let pstar = -1;
  if (tipo === 'blefe') {
    const bstar = HOSTS.indexOf(item.verdade?.blefou ?? item.verdade?.blefe_quem);
    if (bstar < 0) erros.push('blefador inválido');
    pstar = P.findIndex(p => p.t === 'blefe' && p.w === wstar && p.b === bstar);
  } else {
    const sstar = HOSTS.indexOf(item.verdade?.desatualizado);
    const ci = item.verdade?.ficha_antiga;
    if (sstar < 0 || ci == null) erros.push('desatualizado/ficha_antiga inválidos');
    else if ((decks[sstar][ci] >> wstar) & 1) erros.push('ficha antiga contém o lugar verdadeiro');
    pstar = P.findIndex(p => p.t === 'crenca_falsa' && p.w === wstar && p.s === sstar && p.ci === ci);
  }
  if (pstar < 0) erros.push('mundo real não existe no P0 combinado');
  const seqHosts = item.falas.map(f => f.quem);
  if (new Set(seqHosts).size !== 3 || seqHosts.length !== 3 || seqHosts.some(h => !HOSTS.includes(h))) erros.push('falas: devem ser os três anfitriões, uma vez cada');
  let M = [...P.keys()];
  let weights = base.slice();
  const prefixM = [M.slice()];
  const prefixCounts = [roomCounts(P, M)];
  const post0 = posteriorDe(P, M, weights);
  const prefixPosteriors = [post0.post];
  let bOk = false, fbOk = false, likApplied = 0;
  for (const fala of item.falas) {
    const j = HOSTS.indexOf(fala.quem);
    const k = knowledge(P, cards, M, j).get(pstar);
    if (tipo === 'blefe') {
      const bstar = HOSTS.indexOf(item.verdade.blefou ?? item.verdade.blefe_quem);
      if (j === bstar) {
        if (fala.diz !== 'sei') erros.push('blefador não disse sei');
        else if (!k?.knows || k.room !== SALAS.indexOf(fala.sala)) {
          bOk = true;
          if (fala.sala === item.sala_caixa) erros.push('blefador nomeou a sala verdadeira');
        } else erros.push('fala do blefador não é blefe');
      } else {
        const esperado = k?.knows ? { diz: 'sei', sala: SALAS[k.room] } : { diz: 'nao' };
        if (fala.diz !== esperado.diz || (esperado.diz === 'sei' && fala.sala !== esperado.sala)) erros.push('fala sincera inesperada de ' + fala.quem);
      }
    } else {
      const esperado = k?.knows ? { diz: 'sei', sala: SALAS[k.room] } : { diz: 'nao' };
      if (fala.diz !== esperado.diz || (esperado.diz === 'sei' && fala.sala !== esperado.sala)) erros.push('fala não corresponde à crença de ' + fala.quem);
      const sstar = HOSTS.indexOf(item.verdade.desatualizado);
      if (j === sstar && fala.diz === 'sei' && k?.knows && k.room !== tr) fbOk = true;
    }
    M = update(P, cards, M, j, fala);
    if (!M.length) { erros.push('modelo vazio após fala de ' + fala.quem); break; }
    for (const idx of M) { const lk = likelihoodAnuncio(P[idx], j, fala); if (lk !== 1) likApplied++; weights[idx] *= lk; }
    prefixM.push(M.slice()); prefixCounts.push(roomCounts(P, M));
    const pp = posteriorDe(P, M, weights);
    if (pp.tot <= 0) erros.push('peso acumulado nulo no prefixo d=' + prefixM.length);
    prefixPosteriors.push(pp.post);
  }
  if (M.length && !M.includes(pstar)) erros.push('mundo real eliminado pelas atualizações');
  const finalPoss = possRooms(P, M);
  if (finalPoss.length !== 1 || finalPoss[0] !== item.sala_caixa) erros.push('sala final não é única/verdadeira: ' + finalPoss.join(','));
  for (let d = 0; d < prefixCounts.length - 1; d++) {
    if (possRooms(P, prefixM[d]).length <= 1) erros.push('sala já é única antes da última fala (d=' + d + ')');
  }
  if (tipo === 'blefe' && !bOk) erros.push('nenhum blefe verificado');
  if (tipo === 'crenca_falsa' && !fbOk) erros.push('nenhuma crença falsa de sala verificada');
  const se = item.falas.filter(f => f.diz === 'sei');
  if (se.length !== 2 || item.falas.filter(f => f.diz === 'nao').length !== 1) erros.push('estrutura diversa de (2 sei, 1 nao)');
  if (se.filter(f => f.sala === item.sala_caixa).length !== 1) erros.push('não há exatamente uma fala sei verdadeira');
  if (se.filter(f => f.sala !== item.sala_caixa).length !== 1) erros.push('não há exatamente uma fala sei errada');
  // O posterior em d=0 deve reproduzir a prior marginal de sala.
  const { pi } = roomPrior(item);
  for (let r = 0; r < 4; r++) if (Math.abs(prefixPosteriors[0][r] - pi[r]) > 1e-9) erros.push('posterior d=0 difere da prior na sala ' + SALAS[r]);
  // posterior final (não trivial em d=2, único em d=3)
  const finalPost = prefixPosteriors[prefixPosteriors.length - 1];
  if (Math.abs(finalPost.reduce((a, b) => a + b, 0) - 1) > 1e-9) erros.push('posterior final não soma 1');
  if (M.length && (argmax(finalPost).length !== 1 || argmax(finalPost)[0] !== tr)) erros.push('posterior final não aponta a sala verdadeira');
  return {
    id: item.id, tipo, sala_caixa: item.sala_caixa, recipiente: item.recipiente,
    prior_sala: item.prior_sala, favorita: item.favorita, falas: item.falas,
    P0: P.length, sobreviventes: M.length, ok: erros.length === 0, erros,
    escada: prefixCounts.map((c, d) => ({ d, possiveis: c.map((n, r) => n > 0 ? SALAS[r] : null).filter(Boolean), contagens: c })),
    posterior_por_prefixo: prefixPosteriors.map((p, d) => ({ d, salas: p.map((x, r) => ({ sala: SALAS[r], p: r6(x) })) })),
    posterior_final: finalPost.map((x, r) => ({ sala: SALAS[r], p: r6(x) })),
    mundos_com_likelihood: likApplied,
    verdade: item.verdade,
  };
}

// ---------- bateria adversarial de atalhos públicos ----------
function avaliarRegras(itens) {
  const rules = [];
  const add = (nome, fn, opts = {}) => rules.push({ nome, fn, ...opts });
  const sei = i => i.falas.filter(f => f.diz === 'sei');
  const first = i => sei(i)[0]?.sala ?? null;
  const last = i => sei(i).slice(-1)[0]?.sala ?? null;
  const byPos = (i, n) => { const f = i.falas[n]; return f && f.diz === 'sei' ? f.sala : null; };
  const byHost = (i, h) => { const f = i.falas.find(x => x.quem === h); return f && f.diz === 'sei' ? f.sala : null; };
  add('sala favorita (prior enviesada)', i => i.prior_sala === 'enviesada' ? i.favorita : null);
  for (const s of SALAS) add('sempre ' + s, () => s);
  add('primeira sala dita', first);
  add('última sala dita', last);
  add('primeira fala se sei', i => byPos(i, 0));
  add('segunda fala se sei', i => byPos(i, 1));
  add('terceira fala se sei', i => byPos(i, 2));
  for (const h of HOSTS) add('sala de ' + h + ' (se sei)', i => byHost(i, h));
  add('maioria (empate => indefinido)', i => {
    const c = {}; for (const f of sei(i)) c[f.sala] = (c[f.sala] || 0) + 1;
    const top = Object.entries(c).sort((a, b) => b[1] - a[1]);
    return (!top.length || (top.length > 1 && top[0][1] === top[1][1])) ? null : top[0][0];
  });
  add('sala nunca dita (se única)', i => { const d = new Set(sei(i).map(f => f.sala)); const r = SALAS.filter(s => !d.has(s)); return r.length === 1 ? r[0] : null; });
  add('se nao-sei falar primeiro, primeira dita; senao ultima dita', i => i.falas[0].diz === 'nao' ? first(i) : last(i));
  add('se nao-sei falar por ultimo, ultima dita; senao primeira dita', i => i.falas[2].diz === 'nao' ? last(i) : first(i));

  // Features públicas derivadas dos baralhos/IDs.
  const lens = i => i.decks.map(cs => cs.length);
  const sizeStats = i => i.decks.map(cs => cs.flatMap(c => [c.estados.length]));
  const singleRoomCards = i => i.decks.reduce((a, cs) => a + cs.filter(c => new Set(c.estados.map(e => e.sala)).size === 1).length, 0);
  const allCardSizes = i => i.decks.flatMap(cs => cs.map(c => c.estados.length));
  const deckHostCounts = i => lens(i);
  const cardRooms = c => new Set(c.estados.map(e => e.sala));
  const hostRoomSingle = (i, h, room) => i.decks[h].filter(c => cardRooms(c).size === 1 && c.estados.every(e => e.sala === room)).length;
  const hostCardSizeCount = (i, h, size) => i.decks[h].filter(c => c.estados.length === size).length;
  const hostRoomsPerCardCount = (i, h, k) => i.decks[h].filter(c => cardRooms(c).size === k).length;
  const hostRoomsCovered = (i, h) => new Set(i.decks[h].flatMap(c => c.estados.map(e => e.sala))).size;
  const features = {
    'any3': i => lens(i).some(k => k === 3) ? 1 : 0,
    'total_cartas': i => lens(i).reduce((a, b) => a + b, 0),
    'P0': i => i.meta?.P0 ?? (16 * (lens(i).reduce((a, b) => a + b, 0) + 1)),
    'min_cartas_host': i => Math.min(...lens(i)),
    'max_cartas_host': i => Math.max(...lens(i)),
    'cartas_por_autor_andre': i => deckHostCounts(i)[0],
    'cartas_por_autor_beatriz': i => deckHostCounts(i)[1],
    'cartas_por_autor_caio': i => deckHostCounts(i)[2],
    'cartas_de_uma_sala': singleRoomCards,
    'tamanho_max_carta': i => Math.max(...allCardSizes(i)),
    'tamanho_min_carta': i => Math.min(...allCardSizes(i)),
    'tamanho_medio_carta': i => allCardSizes(i).reduce((a, b) => a + b, 0) / allCardSizes(i).length,
    'id_paridade': i => parseInt(String(i.id).slice(1), 10) % 2,
  };
  for (const h of HOSTS) {
    features['salas_cobertas_' + h] = i => hostRoomsCovered(i, HOSTS.indexOf(h));
    for (const s of SALAS) features['cartas_uma_sala_' + h + '_' + s] = i => hostRoomSingle(i, HOSTS.indexOf(h), s);
    for (let size = 2; size <= 8; size++) features['cartas_tamanho_' + h + '_' + size] = i => hostCardSizeCount(i, HOSTS.indexOf(h), size);
    for (let k = 1; k <= 4; k++) features['cartas_salas_por_carta_' + h + '_' + k] = i => hostRoomsPerCardCount(i, HOSTS.indexOf(h), k);
  }
  // Regra fixa por paridade do ID opaco (teste de regressão: não deve ser informativa).
  add('ID opaco: par -> primeira dita, impar -> ultima dita', i => features.id_paridade(i) ? last(i) : first(i));
  add('ID opaco: prefixo B/C (regressão; não deve existir)', i => {
    const s = String(i.id); if (s[0] === 'B') return first(i); if (s[0] === 'C') return last(i); return null;
  });
  // Regressão específica da auditoria R3-1: baralho de Beatriz sem carta exclusivamente Biblioteca.
  const beatrizSemCartaBiblioteca = i => !i.decks[1].some(c => cardRooms(c).size === 1 && c.estados.every(e => e.sala === 'biblioteca'));
  add('REGRESSAO R3-1: Beatriz sem carta exclusivamente Biblioteca -> primeira dita; senao ultima dita', i => beatrizSemCartaBiblioteca(i) ? first(i) : last(i));
  add('REGRESSAO R3-1 invertida: Beatriz sem carta exclusivamente Biblioteca -> ultima dita; senao primeira dita', i => beatrizSemCartaBiblioteca(i) ? last(i) : first(i));
  // any3 booleano composto com posição
  add('TIPO por any3: se algum baralho tem 3 fichas -> primeira dita; senao ultima dita', i => features.any3(i) ? first(i) : last(i));
  add('TIPO por any3 invertido: se algum baralho tem 3 fichas -> ultima dita; senao primeira dita', i => features.any3(i) ? last(i) : first(i));
  // Classificadores numéricos por limiar: melhor limiar in-sample + posição (política completa).
  for (const [nome, fn] of Object.entries(features)) {
    if (nome === 'any3' || nome === 'id_paridade') continue;
    const vals = itens.map(fn);
    const uniq = [...new Set(vals)].sort((a, b) => a - b);
    const thresholds = [];
    for (let k = 0; k < uniq.length - 1; k++) thresholds.push((uniq[k] + uniq[k + 1]) / 2);
    thresholds.push(uniq[0] - 0.5, uniq[uniq.length - 1] + 0.5);
    let melhor = null;
    for (const t of thresholds) for (const dir of ['<=', '>']) {
      // prediz BLEFE quando a condicao vale; usa primeira dita para B, ultima para C
      const ac = itens.reduce((s, it) => {
        const val = fn(it); const predB = dir === '<=' ? val <= t : val > t;
        const pal = predB ? first(it) : last(it);
        return s + (pal === it.sala_caixa ? 1 : 0);
      }, 0);
      if (!melhor || ac > melhor.ac) melhor = { ac, t, dir };
    }
    add('TIPO por limiar[' + nome + '] + posicao (melhor limiar in-sample)', i => {
      const val = fn(i); const predB = melhor.dir === '<=' ? val <= melhor.t : val > melhor.t;
      return predB ? first(i) : last(i);
    }, { limiar: melhor.t, direcao: melhor.dir });
  }
  // Regras oráculo: usam o tipo latente que NÃO é observável no estímulo (auditoria).
  const typeRules = [
    ['ORACLE tipo: se blefe primeira dita, se crenca falsa ultima dita', i => i.tipo === 'blefe' ? first(i) : last(i)],
    ['ORACLE tipo: se blefe sala de Beatriz, se crenca falsa ultima dita', i => i.tipo === 'blefe' ? byHost(i, 'beatriz') : last(i)],
    ['ORACLE tipo: se blefe primeira fala se sei, se crenca falsa sala de Beatriz', i => i.tipo === 'blefe' ? byPos(i, 0) : byHost(i, 'beatriz')],
  ];
  const out = [];
  for (const r of rules) {
    let ac = 0, def = 0; const palp = [];
    for (const it of itens) { const p = r.fn(it); palp.push(p); if (p != null) { def++; if (p === it.sala_caixa) ac++; } }
    out.push({ regra: r.nome, acertos: ac, definidos: def, total: itens.length, cobertura: def ? r6(def / itens.length) : 0, acuracia_definidos: def ? r6(ac / def) : null, oracle_tipo: false, limiar: r.limiar ?? null });
  }
  for (const [nome, fn] of typeRules) {
    let ac = 0, def = 0; const palp = [];
    for (const it of itens) { const p = fn(it); palp.push(p); if (p != null) { def++; if (p === it.sala_caixa) ac++; } }
    out.push({ regra: nome, acertos: ac, definidos: def, total: itens.length, cobertura: r6(def / itens.length), acuracia_definidos: r6(ac / def), oracle_tipo: true });
  }
  return out;
}

testesModelo();
const indice = JSON.parse(readFileSync(join(AQUI, 'itens', 'indice.json'), 'utf8'));
const itens = indice.itens.map(id => JSON.parse(readFileSync(join(AQUI, 'itens', id + '.json'), 'utf8')));
const resultados = itens.map(verificarItem);
const heuristicas = avaliarRegras(itens);
// Auditoria de emparelhamento por conteúdo (R3-1): cada par_decks_idx deve ter exatamente 2 itens,
// um de cada tipo, com os TRIOS DE BARALHOS (cartas e estados) idênticos.
const paresDecks = {};
for (const it of itens) {
  const k = it.meta?.par_decks_idx;
  (paresDecks[k] ||= []).push(it);
}
let errosPar = 0;
for (const [k, arr] of Object.entries(paresDecks)) {
  if (arr.length !== 2) { errosPar++; console.error('FALHA par_decks_idx ' + k + ': ' + arr.length + ' itens'); continue; }
  const tipos = arr.map(x => x.tipo).sort().join(',');
  if (tipos !== 'blefe,crenca_falsa') { errosPar++; console.error('FALHA par_decks_idx ' + k + ': tipos ' + tipos); }
  if (JSON.stringify(arr[0].decks) !== JSON.stringify(arr[1].decks)) { errosPar++; console.error('FALHA par_decks_idx ' + k + ': decks diferem'); }
}
console.error('Pares de decks por conteúdo: ' + Object.keys(paresDecks).length + ' pares · erros=' + errosPar);
if (errosPar) process.exit(1);
const bal = {};
for (const campo of ['tipo', 'prior_sala', 'sala_caixa']) {
  bal[campo] = {};
  for (const it of itens) { const k = it[campo] + (campo === 'prior_sala' && it.favorita ? '/fav=' + (it.favorita === it.sala_caixa ? 'verdadeira' : 'outra') : ''); bal[campo][k] = (bal[campo][k] || 0) + 1; }
}
const papeis = { T: {}, F: {}, N: {}, posN: { 1: 0, 2: 0, 3: 0 }, posTEntreSei: { primeira: 0, segunda: 0 } };
const decksPorTipo = {};
for (const it of itens) {
  const tr = it.sala_caixa; const trueS = it.falas.find(f => f.diz === 'sei' && f.sala === tr)?.quem; const falseS = it.falas.find(f => f.diz === 'sei' && f.sala !== tr)?.quem; const naoS = it.falas.find(f => f.diz === 'nao')?.quem;
  papeis.T[trueS] = (papeis.T[trueS] || 0) + 1; papeis.F[falseS] = (papeis.F[falseS] || 0) + 1; papeis.N[naoS] = (papeis.N[naoS] || 0) + 1;
  papeis.posN[it.falas.findIndex(f => f.diz === 'nao') + 1]++;
  const seiOrder = it.falas.filter(f => f.diz === 'sei').map(f => f.sala === tr);
  papeis.posTEntreSei[seiOrder[0] ? 'primeira' : 'segunda']++;
  (decksPorTipo[it.tipo] ||= []).push(it.decks.map(d => d.length).join(','));
}
// Auditoria de ID: distribuição de tipos por paridade do ID opaco.
const idAudit = { par: {}, impar: {} };
for (const it of itens) { const k = parseInt(it.id.slice(1), 10) % 2 ? 'impar' : 'par'; idAudit[k][it.tipo] = (idAudit[k][it.tipo] || 0) + 1; }
mkdirSync(join(AQUI, 'resultados'), { recursive: true });
const observaveis = heuristicas.filter(h => !h.oracle_tipo);
const maxObservavel = observaveis.reduce((m, h) => (h.acuracia_definidos ?? 0) > (m.acuracia_definidos ?? 0) ? h : m, { acuracia_definidos: -1 });
writeFileSync(join(AQUI, 'resultados', 'verificacao-itens.json'), JSON.stringify({ itens: resultados, heuristicas, balanceamento: bal, papeis, decks_por_tipo: decksPorTipo, id_auditoria: idAudit, max_observavel: maxObservavel }, null, 2) + '\n');
let falhas = 0;
for (const r of resultados) {
  if (!r.ok) falhas++;
  console.log((r.ok ? 'OK ' : 'FALHA ') + r.id + ' (' + r.tipo + ') ' + r.sala_caixa + ' / ' + r.recipiente + ' prior=' + r.prior_sala + ' · ' + r.falas.map(f => f.quem + ':' + (f.diz === 'sei' ? f.sala : 'não')).join(' | '));
  for (const e of r.erros) console.log('   - ' + e);
}
console.log('balanceamento:', JSON.stringify(bal));
console.log('papeis:', JSON.stringify(papeis));
console.log('decks por tipo:', JSON.stringify(decksPorTipo));
console.log('id auditoria:', JSON.stringify(idAudit));
console.log('heuristicas (acertos/definidos de ' + itens.length + '):');
for (const h of heuristicas) console.log('  ' + (h.oracle_tipo ? '[oracle-tipo] ' : '') + h.regra + ': ' + h.acertos + '/' + h.definidos + ' definidos (' + (h.acuracia_definidos ?? '—') + ', cobertura ' + h.cobertura + ')');
if (falhas) { console.error(falhas + ' item(ns) com falha'); process.exit(1); }
console.log('máximo observável: ' + maxObservavel.regra + ' = ' + maxObservavel.acuracia_definidos);
console.log('Verificação dos itens sociais v4.4 rev3: OK (' + resultados.length + ' itens)');
