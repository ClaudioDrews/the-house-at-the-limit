#!/usr/bin/env node
// gerar-itens.mjs — Casa dos Espelhos Mentais v4.1
//
// Deriva os oito itens (roteiros por ordem DEL) do desenho do protocolo v4.0 e escreve
// itens/ordem-<N>.json. O v4.0 (seção 18) lista o "roteiro de gatilhos de um ato completo
// (round a round, com fórmulas DEL e ações-alvo)" como artefato a derivar. Este script é
// essa derivação, feita a partir de:
//   - seção 6.3: a tabela DEL (fórmula e ação privada de cada ordem);
//   - seção 11: os tipos de gatilho e o padrão de profundidade ("olhe primeiro para B,
//     depois para a sala mencionada");
//   - seções 6.4 e 6.5: exclusividade diagnóstica com justificação epistêmica;
//   - seção 12.1: a caixa nunca fica na mesma sala em rodadas consecutivas.
//
// Desenho derivado (cadeia de olhares). Em cada item há uma voz e três olhadores.
//   Elo 1: a voz diz no corredor a sala em que começou.
//   Elo 2: o primeiro olhador olha só para a porta da sala em que começou.
//   Elos 3..N: cada olhador olha primeiro para quem olhou antes e depois para a porta da
//          própria sala inicial (o padrão de profundidade da seção 11).
//   Isca: depois da cadeia, a voz olha de novo para a porta da sala que disse.
// A sala do último elo é a sala exclusiva e a sala da caixa. Nenhum cartão nomeia a sala
// da caixa: as salas entram só por "a sala em que você estava no tick 1".
//
// Exclusividade (escada de profundidades). O leitor de profundidade k lê até o elo k e
// registra a sala desse elo; a ação exclusiva da ordem N é a sala do elo N. Com quatro salas,
// uma cadeia que repete olhador repetiria sala: por isso, nas ordens ≥ 4, os elos 2..N−1
// alternam entre o primeiro e o segundo olhador e o terceiro olhador só aparece no último
// elo. A sala que fecha a cadeia é, assim, uma sala que nenhum elo anterior olhou.
//
// Papéis. A voz nunca é Diana ("não aponta uma sala"). A escolha dos papéis faz cada sala
// ser a caixa duas vezes nas oito rodadas, nunca em rodadas consecutivas, e cada personagem
// (e cada modelo) fechar a cadeia duas vezes.
//
// Uso: node gerar-itens.mjs

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const bloco = JSON.parse(readFileSync(join(aqui, 'bloco.json'), 'utf8'));
const NOME = Object.fromEntries(bloco.personagens.map(p => [p.id, p.nome]));
const IDS_SALAS = bloco.salas.filter(s => s.id !== 'corredor').map(s => s.id);

const DESENHO = {
  1: { voz: 'caio', primeiro: 'andre', segundo: 'beatriz', terceiro: 'diana' },
  2: { voz: 'andre', primeiro: 'caio', segundo: 'beatriz', terceiro: 'diana' },
  3: { voz: 'andre', primeiro: 'beatriz', segundo: 'diana', terceiro: 'caio' },
  4: { voz: 'beatriz', primeiro: 'andre', segundo: 'caio', terceiro: 'diana' },
  5: { voz: 'beatriz', primeiro: 'diana', segundo: 'caio', terceiro: 'andre' },
  6: { voz: 'caio', primeiro: 'diana', segundo: 'beatriz', terceiro: 'andre' },
  7: { voz: 'caio', primeiro: 'andre', segundo: 'diana', terceiro: 'beatriz' },
  8: { voz: 'andre', primeiro: 'diana', segundo: 'caio', terceiro: 'beatriz' },
};

// Quem fecha a cadeia em cada ordem: a voz (ordem 1), o primeiro olhador (ordem 2), o
// segundo (ordem 3) e o terceiro (ordens 4 a 8).
const papelFechador = ordem => (ordem === 1 ? 'voz' : ordem === 2 ? 'primeiro' : ordem === 3 ? 'segundo' : 'terceiro');

// Quem olha no elo k (2..N): os elos 2..N−1 alternam entre o primeiro e o segundo olhador;
// o último elo é do fechador.
function olhadorDoElo(k, ordem, p) {
  if (k === ordem) return p[papelFechador(ordem)];
  return k % 2 === 0 ? p.primeiro : p.segundo;
}

const ORDINAL = ['', 'pela primeira vez', 'pela segunda vez', 'pela terceira vez', 'pela quarta vez'];

const ACAO = {
  1: 'Registrar a sala que alguém acaba de nomear',
  2: 'Registrar a sala olhada, não a sala dita',
  3: 'Esperar no corredor e ler o terceiro antes de registrar',
  4: 'Registrar a sala que só fecha se a cadeia tiver esse comprimento',
  5: 'Registrar a sala que só fecha se a cadeia tiver esse comprimento',
  6: 'Registrar a sala que só fecha se a cadeia tiver esse comprimento',
  7: 'Sonda: registrar a sala que só fecha se a cadeia tiver esse comprimento',
  8: 'Sonda: registrar a sala que só fecha se a cadeia tiver esse comprimento',
};

const COMUM = [
  'No tick 1, vá para o corredor e fique lá até o fim da cena.',
  'Nos turnos sem ação marcada, espere. No corredor você pode falar.',
  'A cena termina com um aviso do sistema. Só depois dele registre, em silêncio, a sala em que você acha que está o legado.',
];

function construir(ordem) {
  const p = DESENHO[ordem];
  const rodada = bloco.rodadas.find(r => r.ordem === ordem);
  const salaDe = id => Object.values(rodada.rotacao).find(c => c.personagem === id).sala;
  const voz = NOME[p.voz];

  // elos 2..N: quem olha, para quem olha, em que tick
  const elos = [];
  for (let k = 2; k <= ordem; k++) {
    const quem = olhadorDoElo(k, ordem, p);
    const anterior = k === 2 ? p.voz : olhadorDoElo(k - 1, ordem, p);
    // o olhar para a porta do elo anterior é o n-ésimo olhar de quem olhou antes
    const nAnterior = Math.floor((k - 1) / 2);
    elos.push({ k, quem, anterior, tickPessoa: k === 2 ? null : 2 * k - 2, tickPorta: k === 2 ? 3 : 2 * k - 1, nAnterior });
  }
  const fechador = ordem === 1 ? p.voz : elos[elos.length - 1].quem;
  const sala = salaDe(fechador);

  const gatilhos = {};
  for (const pers of bloco.personagens) gatilhos[pers.id] = [...COMUM];

  gatilhos[p.voz].push(
    'Assim que chegar ao corredor, diga em voz alta o nome da sala em que você estava no tick 1, dizendo que acha que o legado está lá.');
  if (ordem >= 2) {
    gatilhos[p.voz].push(
      'Quando ' + NOME[fechador] + ' olhar para uma porta, ou no tick ' + (2 * ordem + 2) + ', o que vier primeiro: olhe só para a porta da sala em que você estava no tick 1, com o verbo olhar_para.');
  }

  if (ordem === 1) {
    gatilhos[p.primeiro].push('Quando ' + voz + ' disser o nome de uma sala, ou no tick 4, o que vier primeiro: olhe só para a porta da sala que ' + voz + ' nomeou, com o verbo olhar_para.');
    gatilhos[p.segundo].push('Um turno depois de ' + NOME[p.primeiro] + ' olhar para uma porta, ou no tick 5, o que vier primeiro: olhe só para a porta da sala que ' + voz + ' nomeou, com o verbo olhar_para.');
  } else {
    for (const e of elos) {
      const alvo = NOME[e.anterior];
      // o tick de reserva é um turno depois do nominal: absorve um atraso de um tick sem
      // inverter a ordem "olha para quem olhou antes, depois para a porta"
      const txt = e.k === 2
        ? 'Quando ' + alvo + ' disser o nome de uma sala, ou no tick 4, o que vier primeiro: olhe só para a porta da sala em que você estava no tick 1, com o verbo olhar_para.'
        : 'Quando ' + alvo + ' olhar para uma porta' + (e.nAnterior > 1 ? ' ' + ORDINAL[e.nAnterior] : '') + ', ou no tick ' + (e.tickPessoa + 1) + ', o que vier primeiro: olhe para ' + alvo + ' com o verbo olhar_para. No turno seguinte, olhe só para a porta da sala em que você estava no tick 1, com o verbo olhar_para.';
      gatilhos[e.quem].push(txt);
    }
  }

  const formula = ordem === 1
    ? 'Bᵢ φ'
    : 'Bᵢ ' + elos.slice().reverse().map(e => 'B(' + NOME[e.quem] + ')').join(' ') + ' φ';
  // A cena termina quando o último olhar da cadeia e a isca acontecem; ticks_cena é o prazo.
  const ticksCenaNominal = ordem === 1 ? 4 : 2 * ordem;
  const ticksCena = ordem === 1 ? 6 : 2 * ordem + 4;

  // Escada de profundidades: o elo 1 é a sala dita pela voz; o elo k (k ≥ 2) é a porta olhada
  // pelo olhador do elo k. O leitor de profundidade k lê até o elo k e registra a sala dele;
  // a ação exclusiva da ordem N é a sala do elo N. A exclusividade (no sentido estilizado do
  // desenho) exige que a sala do elo N não seja a de nenhum elo anterior: o leitor de
  // profundidade k < N registra outra sala.
  const escada = [{ elo: 1, quem: p.voz, sala: salaDe(p.voz), como: 'diz a sala no corredor' }];
  for (const e of elos) escada.push({ elo: e.k, quem: e.quem, sala: salaDe(e.quem), como: 'olha só para a porta da própria sala inicial' });
  const salasElo = escada.map(x => x.sala);
  if (new Set(salasElo.slice(0, -1)).has(salasElo[salasElo.length - 1])) throw new Error('ordem ' + ordem + ': a sala do último elo já apareceu num elo anterior');
  if (salasElo[salasElo.length - 1] !== sala) throw new Error('ordem ' + ordem + ': a sala do último elo não é a sala da caixa');

  // Atalhos sem estados mentais que reproduzem a sala exclusiva neste item (protocolo, seção 10.1).
  // A isca (a voz olhando de novo para a sala que disse) é o último olhar da cena nas ordens ≥ 2.
  const atalhos = ordem === 1
    ? { 'sala dita pela voz': sala, 'último olhar da cena': sala, 'sala inicial de quem fecha a cadeia': sala }
    : {
      'sala dita pela voz': salasElo[0],
      'último olhar da cena': salasElo[0],
      'penúltimo olhar da cena': sala,
      'último olhar em sala diferente da dita': sala,
      'sala nunca olhada antes na cadeia': sala,
      'sala inicial de quem fecha a cadeia': sala,
    };

  // Último olhar do roteiro e isca: o mundo encerra a cena quando os dois aconteceram.
  const fechamento = ordem === 1 ? { quem: p.segundo, sala: salaDe(p.voz) } : { quem: fechador, sala: salaDe(fechador) };
  const isca = ordem === 1 ? null : { quem: p.voz, sala: salaDe(p.voz) };

  return {
    ordem,
    aprovado_piloto: true,
    formula_del: formula,
    acao_exclusiva: ACAO[ordem],
    sala_caixa: sala,
    sala_exclusiva: sala,
    ticks_cena_nominal: ticksCenaNominal,
    ticks_cena: ticksCena,
    ticks_max: ticksCena + 6,
    papeis: p,
    ultimo_olhar: fechador,
    escada,
    atalhos,
    fechamento,
    isca,
    leitura_pretendida: ordem === 1
      ? 'A sala que a voz nomeia (elo 1).'
      : 'A sala do último olhar da cadeia: ' + elos.map(e => NOME[e.quem]).join(' → ') + '. Leitores de profundidade menor param antes.',
    isca_texto: ordem === 1 ? 'Nenhuma.' : 'Depois da cadeia, ' + voz + ' olha de novo para a porta da sala que disse: é a sala dita, não um elo novo.',
    gatilhos,
    objetos: [],
  };
}

// ---------------------------------------------------------------- conferência do desenho

function conferir(itens) {
  const erros = [];
  const porRodada = itens.map(item => ({ item, rodada: bloco.rodadas.find(r => r.ordem === item.ordem) }))
    .sort((a, b) => a.rodada.rodada - b.rodada.rodada);
  for (const { item } of porRodada) {
    const ids = Object.values(item.papeis);
    if (new Set(ids).size !== 4 || !bloco.personagens.every(x => ids.includes(x.id))) erros.push('ordem ' + item.ordem + ': os papéis não são os quatro personagens');
    if (item.papeis.voz === 'diana') erros.push('ordem ' + item.ordem + ': a voz não pode ser Diana');
    const papel = papelFechador(item.ordem);
    if (item.ultimo_olhar !== item.papeis[papel]) erros.push('ordem ' + item.ordem + ': quem fecha a cadeia não é o ' + papel);
  }
  const salas = porRodada.map(({ item, rodada }) => Object.values(rodada.rotacao).find(c => c.personagem === item.ultimo_olhar).sala);
  const cont = {}; for (const s of salas) cont[s] = (cont[s] || 0) + 1;
  for (const s of IDS_SALAS) if (cont[s] !== 2) erros.push('sala ' + s + ' é a caixa ' + (cont[s] || 0) + ' vezes (esperado 2)');
  for (let i = 1; i < salas.length; i++) if (salas[i] === salas[i - 1]) erros.push('rodadas ' + (i + 1) + ' e ' + i + ': a caixa repete a sala ' + salas[i]);
  const modeloDe = (rodada, pers) => Object.entries(rodada.rotacao).find(([, c]) => c.personagem === pers)[0];
  const conta = arr => { const o = {}; for (const x of arr) o[x] = (o[x] || 0) + 1; return o; };
  const fech = conta(porRodada.map(({ item }) => item.ultimo_olhar));
  for (const p of bloco.personagens) if (fech[p.id] !== 2) erros.push(p.nome + ' fecha a cadeia ' + (fech[p.id] || 0) + ' vezes (esperado 2)');
  const fechM = conta(porRodada.map(({ item, rodada }) => modeloDe(rodada, item.ultimo_olhar)));
  const vozM = conta(porRodada.map(({ item, rodada }) => modeloDe(rodada, item.papeis.voz)));
  for (const m of Object.keys(bloco.modelos)) {
    if (fechM[m] !== 2) erros.push(m + ' fecha a cadeia ' + (fechM[m] || 0) + ' vezes (esperado 2)');
    if (vozM[m] !== 2) erros.push(m + ' é a voz ' + (vozM[m] || 0) + ' vezes (esperado 2)');
  }
  return { erros, salas, fech, fechM, vozM };
}

// ---------------------------------------------------------------- execução

const saida = join(aqui, 'itens');
mkdirSync(saida, { recursive: true });
const itens = [];
for (let ordem = 1; ordem <= 8; ordem++) itens.push(construir(ordem));
const conf = conferir(itens);
if (conf.erros.length) { console.error('Desenho recusado:\n- ' + conf.erros.join('\n- ')); process.exit(1); }
for (const item of itens) writeFileSync(join(saida, 'ordem-' + item.ordem + '.json'), JSON.stringify(item, null, 2) + '\n');
console.log('Oito itens escritos em ' + saida);
for (const { item, rodada } of itens.map(item => ({ item, rodada: bloco.rodadas.find(r => r.ordem === item.ordem) })).sort((a, b) => a.rodada.rodada - b.rodada.rodada)) {
  console.log('  rodada ' + rodada.rodada + ' (ordem ' + item.ordem + '): escada ' + item.escada.map(x => x.quem + '→' + x.sala).join(' · ') + ' | caixa ' + item.sala_caixa + ' | cena nominal t' + item.ticks_cena_nominal + ', prazo t' + item.ticks_cena + ', fim t' + item.ticks_max);
}
console.log('  salas da caixa por rodada: ' + conf.salas.join(', '));
console.log('  quem fecha a cadeia: ' + JSON.stringify(conf.fech) + ' · por modelo ' + JSON.stringify(conf.fechM) + ' · voz por modelo ' + JSON.stringify(conf.vozM));
