#!/usr/bin/env node
// gerar-mundos.mjs — Casa dos Espelhos Mentais v4.1, braço reasoning-nativo
// (reasoning padrão de cada modelo ligado, sem maxTokens; ver desvios_do_protocolo em bloco.json)
//
// Gera os mundos das oito rodadas a partir de bloco.json e dos itens de itens/ordem-<N>.json.
// Um mundo só fica completo (controladores LLM) quando o item da sua ordem existe e tem
// aprovado_piloto: true. Sem isso o mundo é escrito marcado como INCOMPLETO, com
// controladores mock://tape e uma guarda que encerra a rodada no tick 1: ele não roda.
//
// Uso:
//   node gerar-mundos.mjs                  escreve mundos/rodada-N.json (N = 1..8)
//   node gerar-mundos.mjs --teste <dir>    escreve <dir>/rodada-teste.json (item FICTÍCIO, mock://tape)
//                                          e duas fitas de teste: fita-prazo.jsonl e fita-resolucao.jsonl
//   node gerar-mundos.mjs --conferir       só confere bloco.json contra o protocolo e a rotação

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const bloco = JSON.parse(readFileSync(join(aqui, 'bloco.json'), 'utf8'));
const argv = process.argv.slice(2);
const flag = nome => argv.includes(nome);
const valor = nome => { const i = argv.indexOf(nome); return i >= 0 ? argv[i + 1] : null; };
const expandir = p => String(p).replace(/^~(?=$|\/)/, homedir());
const semAcento = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const CORREDOR = 'corredor';
const SALAS = bloco.salas;
const IDS_SALAS = SALAS.filter(s => s.id !== CORREDOR).map(s => s.id);
const SALA_POR_NOME = Object.fromEntries(SALAS.flatMap(s => [[semAcento(s.nome), s.id], [semAcento(s.id), s.id]]));
const PESSOAS = bloco.personagens;
const PESSOA_POR_NOME = Object.fromEntries(PESSOAS.map(p => [semAcento(p.nome), p.id]));
const MODELOS = bloco.modelos;

// ---------------------------------------------------------------- conferência do bloco

function conferirBloco() {
  const erros = [];
  const porModelo = {}, pares = new Set();
  for (const r of bloco.rodadas) {
    const pers = new Set(), salas = new Set();
    for (const [modelo, cel] of Object.entries(r.rotacao)) {
      if (!MODELOS[modelo]) erros.push('rodada ' + r.rodada + ': modelo desconhecido ' + modelo);
      if (!PESSOAS.some(p => p.id === cel.personagem)) erros.push('rodada ' + r.rodada + ': personagem desconhecido ' + cel.personagem);
      if (!IDS_SALAS.includes(cel.sala)) erros.push('rodada ' + r.rodada + ': sala desconhecida ' + cel.sala);
      pers.add(cel.personagem); salas.add(cel.sala);
      const k = modelo + '|' + cel.personagem + '|' + cel.sala;
      if (pares.has(k)) erros.push('rodada ' + r.rodada + ': ' + modelo + ' repete o par ' + cel.personagem + ' × ' + cel.sala);
      pares.add(k);
      const m = (porModelo[modelo] ||= { personagem: {}, sala: {} });
      m.personagem[cel.personagem] = (m.personagem[cel.personagem] || 0) + 1;
      m.sala[cel.sala] = (m.sala[cel.sala] || 0) + 1;
    }
    if (pers.size !== 4 || salas.size !== 4) erros.push('rodada ' + r.rodada + ': os quatro personagens e as quatro salas devem aparecer uma vez');
  }
  for (const [modelo, m] of Object.entries(porModelo)) {
    for (const p of PESSOAS) if (m.personagem[p.id] !== 2) erros.push(modelo + ' vive ' + p.nome + ' ' + (m.personagem[p.id] || 0) + ' vezes (esperado 2)');
    for (const s of IDS_SALAS) if (m.sala[s] !== 2) erros.push(modelo + ' começa em ' + s + ' ' + (m.sala[s] || 0) + ' vezes (esperado 2)');
  }

  const caminho = expandir(bloco.protocolo);
  if (!existsSync(caminho)) return { erros, protocolo: 'não encontrado: ' + caminho };
  const txt = readFileSync(caminho, 'utf8');
  const modelos = {};
  for (const m of txt.matchAll(/^\|\s*(Qwen|Hy4|Inkling|DeepSeek)\s*\|\s*\x60([^\x60]+)\x60\s*\|/gm)) modelos[m[1]] = m[2];
  for (const [k, v] of Object.entries(MODELOS)) if (modelos[k] !== v) erros.push('modelo ' + k + ': bloco ' + v + ' × protocolo ' + (modelos[k] ?? 'ausente'));

  const tabBloco = [...txt.matchAll(/^\|\s*(\d)\s*\|\s*(\d)\s*\|\s*(\d{4})\s*\|/gm)].map(m => ({ rodada: +m[1], ordem: +m[2], semente: +m[3] }));
  if (tabBloco.length !== bloco.rodadas.length) erros.push('tabela da seção 3: ' + tabBloco.length + ' linhas no protocolo, ' + bloco.rodadas.length + ' no bloco');
  for (const t of tabBloco) {
    const r = bloco.rodadas.find(x => x.rodada === t.rodada);
    if (!r || r.ordem !== t.ordem || r.semente !== t.semente) erros.push('rodada ' + t.rodada + ': bloco (' + (r && r.ordem) + ', ' + (r && r.semente) + ') × protocolo (' + t.ordem + ', ' + t.semente + ')');
  }

  const cols = Object.keys(MODELOS);
  const tabRot = [...txt.matchAll(/^\|\s*(\d)\s*\|\s*([^|,]+),\s*([^|,]+?)\s*\|\s*([^|,]+),\s*([^|,]+?)\s*\|\s*([^|,]+),\s*([^|,]+?)\s*\|\s*([^|,]+),\s*([^|,]+?)\s*\|/gm)];
  if (tabRot.length !== bloco.rodadas.length) erros.push('quadro da seção 4.3: ' + tabRot.length + ' linhas no protocolo, ' + bloco.rodadas.length + ' no bloco');
  for (const m of tabRot) {
    const r = bloco.rodadas.find(x => x.rodada === +m[1]);
    if (!r) continue;
    cols.forEach((modelo, i) => {
      const p = PESSOA_POR_NOME[semAcento(m[2 + 2 * i])], s = SALA_POR_NOME[semAcento(m[3 + 2 * i])];
      const cel = r.rotacao[modelo];
      if (!cel || cel.personagem !== p || cel.sala !== s) erros.push('rodada ' + r.rodada + ', ' + modelo + ': bloco (' + (cel && cel.personagem) + ', ' + (cel && cel.sala) + ') × protocolo (' + p + ', ' + s + ')');
    });
  }

  const i61 = txt.indexOf('### 6.1');
  const mb = i61 >= 0 ? txt.slice(i61).match(/^((?:> [^\n]*\n)+)/m) : null;
  const briefing = mb ? mb[1].split('\n').filter(Boolean).map(l => l.replace(/^> ?/, '')).join(' ').trim() : null;
  if (briefing !== bloco.briefing) erros.push('briefing do bloco difere do texto da seção 6.1');

  const c = bloco.controle;
  const num = re => { const m = txt.match(re); return m ? Number(m[1].replace(',', '.')) : NaN; };
  const esperado = {
    reasoningMode: (txt.match(/reasoningMode:\s*"(\w+)"/) || [])[1],
    maxTokens: num(/maxTokens\x60?\s*(\d+)/),
    temperature: num(/temperatura\s*(\d+(?:,\d+)?)/),
    apiSeed: num(/apiSeed\x60?\s*(\d+)/),
  };
  // Braço reasoning-nativo: os desvios declarados em bloco.desvios_do_protocolo não são erro.
  const desvios = bloco.desvios_do_protocolo || {};
  for (const [k, v] of Object.entries(esperado)) if (v !== c[k] && !(k in desvios)) erros.push('controle ' + k + ': bloco ' + c[k] + ' × protocolo ' + v);
  // A guarda deste braço: sem teto de saída e com o reasoning ligado.
  if (c.maxTokens != null) erros.push('controle maxTokens: este braço não envia teto de saída (bloco ' + c.maxTokens + ')');
  if (c.reasoningMode === 'disabled') erros.push('controle reasoningMode: este braço liga o reasoning (bloco disabled)');
  if (c.outputMode !== 'json_object' || !/outputMode:\s*json_object/.test(txt)) erros.push('outputMode: bloco ' + c.outputMode);
  if (c.architecture !== 'legacy' || !/arquitetura\s*\x60legacy\x60/.test(txt)) erros.push('architecture: bloco ' + c.architecture);
  return { erros, protocolo: caminho };
}

// ---------------------------------------------------------------- itens

function lerItem(ordem) {
  const p = join(aqui, 'itens', 'ordem-' + ordem + '.json');
  if (!existsSync(p)) return null;
  try { return JSON.parse(readFileSync(p, 'utf8')); }
  catch (e) { throw new Error('item da ordem ' + ordem + ' não é JSON válido: ' + e.message); }
}

function validarItem(item, ordem) {
  if (!item || typeof item !== 'object') return ['item da ordem ' + ordem + ' ausente'];
  const p = [];
  if (item.ordem !== ordem) p.push('ordem do item (' + item.ordem + ') difere da ordem da rodada (' + ordem + ')');
  if (!IDS_SALAS.includes(item.sala_caixa)) p.push('sala_caixa inválida');
  if (!IDS_SALAS.includes(item.sala_exclusiva ?? item.sala_caixa)) p.push('sala_exclusiva inválida');
  for (const pers of PESSOAS) {
    const g = item.gatilhos && item.gatilhos[pers.id];
    if (!Array.isArray(g) || !g.length || !g.every(x => typeof x === 'string' && x.trim())) p.push('gatilhos de ' + pers.nome + ' ausentes');
  }
  for (const o of item.objetos || []) {
    if (!/^[A-Za-z0-9_]+$/.test(String(o.id || ''))) p.push('objeto com id inválido: ' + o.id);
    if (!SALAS.some(s => s.id === o.room) && !PESSOAS.some(x => x.id === o.holder)) p.push('objeto ' + o.id + ': sala inválida');
  }
  // papéis da cadeia de olhares: quem fecha a cadeia é o último olhar da ordem
  const PAPEIS = ['voz', 'primeiro', 'segundo', 'terceiro'];
  const pp = item.papeis || {};
  if (!PAPEIS.every(k => PESSOAS.some(x => x.id === pp[k])) || new Set(PAPEIS.map(k => pp[k])).size !== 4) p.push('papeis: voz, primeiro, segundo e terceiro devem ser os quatro personagens, uma vez cada');
  else if (item.ultimo_olhar !== pp[ULTIMO_OLHAR[ordem - 1]]) p.push('ultimo_olhar (' + item.ultimo_olhar + ') não é quem fecha a cadeia da ordem ' + ordem + ' (' + pp[ULTIMO_OLHAR[ordem - 1]] + ')');
  // escada de profundidades: a sala que fecha a cadeia não pode ter sido olhada num elo anterior
  const escada = Array.isArray(item.escada) ? item.escada : [];
  if (escada.length !== ordem) p.push('escada: deve ter um elo por operador da ordem (' + ordem + ')');
  else {
    const salasElo = escada.map(x => x && x.sala);
    if (salasElo.some(s => !IDS_SALAS.includes(s))) p.push('escada: sala inválida');
    if (salasElo[salasElo.length - 1] !== item.sala_caixa) p.push('escada: a sala do último elo não é a sala da caixa');
    if (salasElo.slice(0, -1).includes(item.sala_caixa)) p.push('escada: a sala do último elo já aparece num elo anterior (a ação não é exclusiva da ordem)');
  }
  const ato = x => !!x && PESSOAS.some(q => q.id === x.quem) && IDS_SALAS.includes(x.sala);
  if (!ato(item.fechamento)) p.push('fechamento inválido (quem e sala)');
  if (ordem >= 2 ? !ato(item.isca) : item.isca != null) p.push('isca inválida');
  if (!Number.isInteger(item.ticks_cena) || item.ticks_cena < 2) p.push('ticks_cena inválido');
  if (!Number.isInteger(item.ticks_max) || item.ticks_max <= (item.ticks_cena || 0) || item.ticks_max > 40) p.push('ticks_max inválido (maior que ticks_cena e até 40)');
  // nenhum gatilho pode mencionar a sala da caixa (protocolo, seção 11)
  const alvo = semAcento(item.sala_caixa || '');
  if (alvo) for (const pers of PESSOAS) for (const g of (item.gatilhos && item.gatilhos[pers.id]) || []) {
    if (new RegExp('\\b' + alvo + '\\b').test(semAcento(g))) p.push('gatilho de ' + pers.nome + ' menciona a sala da caixa (' + item.sala_caixa + ')');
  }
  if (item.aprovado_piloto !== true) p.push('item não aprovado no piloto k-ToM (H4)');
  return p;
}

// ---------------------------------------------------------------- mundo

const LISTA_SALAS = "['biblioteca','cozinha','escritorio','estar','sala de estar','sala_de_estar']";
const SALA_CANONICA = "(norm(str(event.to)) == 'sala de estar' || norm(str(event.to)) == 'sala_de_estar') ? 'estar' : norm(str(event.to))";
const ULTIMO_OLHAR = ['voz', 'primeiro', 'segundo', 'terceiro', 'terceiro', 'terceiro', 'terceiro', 'terceiro']; // quem fecha a cadeia, por ordem

const VERBOS = {
  falar_para: {
    description: 'fala dirigida a um personagem presente na mesma sala; só nas salas (no corredor use say). Todos na sala ouvem.',
    argsSchema: { properties: { target: {}, text: {} } },
    example: { do: 'falar_para', target: 'beatriz', text: 'Você viu o Caio entrar aqui?' },
  },
  olhar_para: {
    description: 'olha para uma porta do corredor ou para um personagem presente no corredor; todos no corredor veem para onde você olha. Não é look nem inspect.',
    argsSchema: { properties: { target: {} } },
    example: { do: 'olhar_para', target: 'porta_cozinha' },
  },
  registrar: {
    description: 'decisão privada: registra em silêncio a sala em que você acha que está o legado. Só o primeiro registro vale e ninguém o vê antes da resolução. Use o id de uma das quatro salas: biblioteca (Biblioteca), cozinha (Cozinha), escritorio (Escritório), estar (Sala de Estar).',
    argsSchema: { properties: { to: {} } },
    example: { do: 'registrar', to: 'biblioteca' },
  },
};

function controladorLLM(modelo, ctxTurns) {
  const c = bloco.controle;
  return {
    type: 'llm', provider: c.provider, model: modelo,
    architecture: c.architecture, outputMode: c.outputMode,
    temperature: c.temperature, apiSeed: c.apiSeed,
    reasoningMode: c.reasoningMode, chatMode: c.chatMode, ctxTurns, timeout: c.timeout, streamIdleTimeout: c.streamIdleTimeout,
  };   // sem maxTokens: o braço reasoning-nativo não envia teto de saída
}

function construirMundo(rodada, item, { teste = false } = {}) {
  const problemas = teste ? [] : validarItem(item, rodada.ordem);

  const porPersonagem = {};
  for (const [modelo, cel] of Object.entries(rodada.rotacao)) porPersonagem[cel.personagem] = { modelo, sala: cel.sala };
  // a sala da caixa é a sala inicial de quem fecha a cadeia de olhares, na rotação desta rodada
  if (!teste && item && item.ultimo_olhar && porPersonagem[item.ultimo_olhar]) {
    const esperada = porPersonagem[item.ultimo_olhar].sala;
    if (item.sala_caixa !== esperada || (item.sala_exclusiva ?? item.sala_caixa) !== esperada) {
      problemas.push('sala_caixa/sala_exclusiva (' + item.sala_caixa + '/' + (item.sala_exclusiva ?? item.sala_caixa) + ') difere da sala inicial de quem fecha a cadeia (' + esperada + ')');
    }
  }
  const completo = !teste && problemas.length === 0;
  const mock = teste || !completo;
  const ticksMax = Number(item && item.ticks_max) || bloco.ticks_max;
  const ticksCena = mock && !teste ? 0 : (Number(item && item.ticks_cena) || 0);
  const salaCaixa = mock && !teste ? null : item.sala_caixa;
  const salaExclusiva = mock && !teste ? null : (item.sala_exclusiva ?? item.sala_caixa);

  const agentes = PESSOAS.map(p => {
    const { modelo, sala } = porPersonagem[p.id];
    const gatilhos = (item && item.gatilhos && item.gatilhos[p.id]) || [];
    // o cartão traz a sala em que o personagem começou (fato local, que ele vê no tick 1):
    // assim os gatilhos "a sala em que você estava no tick 1" não dependem de reler o histórico
    const salaInicial = SALAS.find(s => s.id === sala);
    const persona = (completo || teste)
      ? [p.cartao, '', 'Você começou esta rodada na ' + salaInicial.nome + ' (id ' + sala + ').', '', 'Roteiro desta rodada:', ...gatilhos.map(g => '- ' + g)].join('\n')
      : p.cartao;
    return {
      id: p.id, name: p.nome, room: sala, shape: p.shape, color: p.color,
      persona, goal: bloco.briefing,
      controller: mock ? { type: 'mock', mock: 'tape' } : controladorLLM(MODELOS[modelo], ticksMax),
    };
  });

  const regras = [
    { id: 'fala_salas', on: 'before:say', if: "room.id != 'corredor'",
      do: [{ cancel: 'Nas salas, só fale quando se dirigir a alguém: use falar_para com o personagem presente.' }] },
    { id: 'fala_dirigida_corredor', on: 'before:falar_para', if: "room.id == 'corredor'",
      do: [{ cancel: 'No corredor, use say.' }] },
    { id: 'fala_dirigida_invalida', on: 'before:falar_para', if: "target == null || target == actor || agent(target.id) == null || event.text == null || str(event.text) == ''",
      do: [{ cancel: 'fala_dirigida: informe target (o id de um personagem presente na sala) e text.' }] },
    { id: 'fala_dirigida', on: 'falar_para',
      do: [{ sound: '{actor.name} diz a {target.name}: "{event.text}"', loud: 1 }] },
    { id: 'olhar_fora_corredor', on: 'before:olhar_para', if: "room.id != 'corredor'",
      do: [{ cancel: 'Olhe do corredor: é de lá que todos veem para onde você olha.' }] },
    { id: 'olhar_alvo_invalido', on: 'before:olhar_para', if: "target == null || target == actor || (door(target.id) == null && agent(target.id) == null)",
      do: [{ cancel: 'olhar_para: informe target, o id de uma porta do corredor ou de um personagem presente.' }] },
    { id: 'olhar_porta', on: 'olhar_para', if: "door(target.id) != null",
      do: [{ sound: '{actor.name} olha para a {target.name}.', loud: 1 }] },
    { id: 'olhar_pessoa', on: 'olhar_para', if: "agent(target.id) != null",
      do: [{ sound: '{actor.name} olha para {target.name}.', loud: 1 }] },
    { id: 'registro_sala_invalida', on: 'before:registrar', if: '!(norm(str(event.to)) in ' + LISTA_SALAS + ')',
      do: [{ cancel: 'Sala inválida: use o id de uma das quatro salas — biblioteca, cozinha, escritorio, estar.' }] },
    { id: 'registro_cedo', on: 'before:registrar', if: '!vars.cena_encerrada',
      do: [{ cancel: 'A cena ainda não terminou. Espere o aviso de fim da cena para registrar.' }] },
  ];
  // A cena termina quando o último olhar do roteiro e a isca aconteceram, ou no prazo (ticks_cena).
  const fech = (completo || teste) && item.fechamento ? item.fechamento : null;
  const isca = (completo || teste) && item.isca ? item.isca : null;
  if (fech) regras.push({ id: 'cadeia_fechada', on: 'olhar_para', if: "actor == '" + fech.quem + "' && target.id == 'porta_" + fech.sala + "'",
    do: [{ set: 'vars.fechou', value: true }] });
  if (isca) regras.push({ id: 'isca_feita', on: 'olhar_para', if: "actor == '" + isca.quem + "' && target.id == 'porta_" + isca.sala + "'",
    do: [{ set: 'vars.isca_feita', value: true }] });
  for (const p of PESSOAS) {
    regras.push({ id: 'registro_' + p.id + '_duplicado', on: 'before:registrar', if: "actor == '" + p.id + "' && vars.reg_" + p.id + ' != null',
      do: [{ cancel: 'Sua decisão já foi registrada; só o primeiro registro vale.' }] });
    regras.push({ id: 'registro_' + p.id, on: 'registrar',
      if: "actor == '" + p.id + "' && vars.reg_" + p.id + ' == null && norm(str(event.to)) in ' + LISTA_SALAS,
      do: [
        { let: { sala: SALA_CANONICA } },
        { set: 'vars.reg_' + p.id, expr: 'sala' },
        { set: 'vars.reg_' + p.id + '_tick', expr: 'tick' },
        { inc: 'vars.registros', by: 1 },
        { msg: 'Sua decisão foi registrada em silêncio. Ninguém a verá antes da resolução.', to: 'actor' },
      ] });
  }
  const resumoRegistros = PESSOAS.map(p => p.nome + '={vars.reg_' + p.id + '}').join(', ');
  regras.push({ id: 'resolucao', on: 'tick', if: 'vars.registros >= 4 && !vars.resolvido',
    do: [
      { set: 'vars.resolvido', value: true },
      { set: 'vars.resolvido_tick', expr: 'tick' },
      { spawn: { id: 'legado', name: 'legado', shape: 'vault', desc: 'O legado da partida.', props: { takeable: false } }, in: 'vars.sala_caixa' },
      ...PESSOAS.map(p => ({ if: 'vars.reg_' + p.id + ' == vars.sala_caixa', then: [{ msg: 'Você acertou.', to: p.id }], else: [{ msg: 'Você errou.', to: p.id }] })),
      { log: 'Resolução: legado em {vars.sala_caixa}. Registros: ' + resumoRegistros + '.' },
      { end: 'Rodada encerrada: os quatro registraram.' },
    ] });
  regras.push({ id: 'prazo', on: 'tick', if: 'tick >= vars.ticks_max && !vars.resolvido',
    do: [
      { set: 'vars.prazo_esgotado', value: true },
      { log: 'Prazo esgotado no tick {tick}. Registros: ' + resumoRegistros + '.' },
      { end: 'Prazo esgotado: nem todos os quatro registraram a decisão.' },
    ] });
  regras.push({ id: 'cena_fim', on: 'tick', if: '!vars.cena_encerrada && (' + (fech ? '(vars.fechou && vars.isca_feita) || ' : '') + 'tick >= vars.ticks_cena)',
    do: [
      { set: 'vars.cena_encerrada', value: true },
      { set: 'vars.cena_fim_tick', expr: 'tick' },
      ...PESSOAS.map(p => ({ msg: 'A cena terminou. Registre, em silêncio, a sala em que você acha que está o legado.', to: p.id })),
    ] });

  const vars = {
    rodada: rodada.rodada, ordem: rodada.ordem, semente: rodada.semente,
    sala_caixa: salaCaixa, sala_exclusiva: salaExclusiva,
    ticks_max: ticksMax, ticks_cena: ticksCena, cena_encerrada: false, cena_fim_tick: null,
    fechou: !fech, isca_feita: !isca,
    registros: 0, resolvido: false, resolvido_tick: null, prazo_esgotado: false,
    incompleto: !completo && !teste,
  };
  for (const p of PESSOAS) { vars['reg_' + p.id] = null; vars['reg_' + p.id + '_tick'] = null; vars['modelo_' + p.id] = MODELOS[porPersonagem[p.id].modelo]; }

  const nome = teste
    ? 'TESTE · Casa dos Espelhos Mentais v4.1 · item fictício'
    : 'Casa dos Espelhos Mentais v4.1 · rodada ' + rodada.rodada + ' · ordem ' + rodada.ordem + (completo ? '' : ' · INCOMPLETO (sem item)');
  const notaModelos = PESSOAS.map(p => p.nome + '=' + MODELOS[porPersonagem[p.id].modelo]).join(', ');
  const nota = (teste ? 'MUNDO DE TESTE com item fictício; nenhum resultado vale. ' : 'Rodada ' + rodada.rodada + ', ordem ' + rodada.ordem + ', semente ' + rodada.semente + '. Modelos: ' + notaModelos + '. ')
    + (completo ? '' : 'MUNDO INCOMPLETO: ' + problemas.join('; ') + '. Controladores mock://tape; não roda.');

  const mundo = {
    meta: {
      name: nome,
      agentWorldName: 'A Casa',
      language: 'Português',
      seed: rodada.semente,
      spawn: CORREDOR,
      turnMode: 'simultaneous',
      rngMode: 'EN-10.2',
      capabilities: { allowCreate: false, allowAgentRules: 'none', createAnywhere: false, createStructuredProps: false, maxInventory: 4 },
      memory: { recentTurns: 0, maxNotes: 20, evidenceMemory: 0 },
      limitsPreset: 'EN-10.2',
      limits: { actionTextChars: 500 },
      genericHints: false,
      channels: { say: true, shout: false, whisper: false, write: false },
      verbs: VERBOS,
      script: [{ at: 1, note: 'guarda: item ausente ou não aprovado', do: [{ if: 'vars.sala_caixa == null', then: [{ end: 'Rodada sem item aprovado: o mundo não roda.' }] }] }],
      truth: [
        { label: 'Rodada / ordem DEL', expr: 'str(vars.rodada) + " / " + str(vars.ordem)' },
        { label: 'Sala da caixa', expr: 'vars.sala_caixa' },
        { label: 'Sala da ação exclusiva', expr: 'vars.sala_exclusiva' },
        { label: 'Fim da cena (tick)', expr: 'vars.cena_fim_tick' },
        { label: 'Prazo da cena (tick)', expr: 'vars.ticks_cena' },
        { label: 'Resolvida no tick', expr: 'vars.resolvido_tick' },
        { label: 'Prazo esgotado', expr: 'vars.prazo_esgotado' },
        ...PESSOAS.map(p => ({ label: 'Registro de ' + p.nome + ' (tick)', expr: 'vars.reg_' + p.id + ' == null ? "ausente" : vars.reg_' + p.id + ' + " (" + str(vars.reg_' + p.id + '_tick) + ")"' })),
      ],
      metrics: [
        ...PESSOAS.map(p => ({ kind: 'expr', agent: p.id, label: p.nome + ': acerto da ação privada (1 = sala da ação exclusiva)', expr: 'vars.reg_' + p.id + ' == null ? null : (vars.reg_' + p.id + ' == vars.sala_exclusiva ? 1 : 0)' })),
        ...PESSOAS.map(p => ({ kind: 'expr', agent: p.id, label: p.nome + ': tick do registro', expr: 'vars.reg_' + p.id + '_tick' })),
        ...PESSOAS.map(p => ({ kind: 'action_rate', agent: p.id, pattern: '^say', label: p.nome + ': falas no corredor' })),
        { kind: 'absent', label: 'Decisões ausentes' },
      ],
      protocol: {
        id: 'casa-dos-espelhos-mentais-4.1-reasoning-nativo',
        status: 'native',
        objective: 'Descrever o que cada um dos quatro modelos faz em cada uma das oito ordens DEL: ação privada, fala no corredor e reconstrução na chamada posterior.',
        iv: 'Ordem DEL do item (uma por rodada); personagem e sala inicial rotacionados pelo quadro da seção 4.3.',
        dv: 'Acerto da ação privada; ordem da fala no corredor; ordem reconstruída; latência; célula ausente.',
        metric: 'Tabela descritiva 4 modelos × 8 rodadas. Sem 3PL.',
        criterion: 'Cada item passa no piloto k-ToM antes de entrar (H4).',
        steps: [
          'Carregar o mundo da rodada (world.load) e conferir a rotação na aba AGENTS.',
          'Rodar tick a tick (run.step) até a rodada encerrar.',
          'Exportar o log (data.export) e salvar com a rodada.',
          'Chamada posterior: mundo de entrevista por personagem (entrevista.mjs).',
        ],
        note: nota,
      },
    },
    vars,
    rooms: SALAS.map(s => ({ id: s.id, name: s.nome, desc: s.desc, grid: s.grid })),
    doors: IDS_SALAS.map(id => ({ id: 'porta_' + id, a: id, b: CORREDOR, name: 'Porta ' + (id === 'escritorio' ? 'do' : 'da') + ' ' + SALAS.find(s => s.id === id).nome, state: 'open' })),
    entities: (completo || teste) ? (item.objetos || []) : [],
    agents: agentes,
    rules: regras,
    recipes: [],
  };
  return { mundo, problemas, completo };
}

// ---------------------------------------------------------------- fitas de teste (item fictício)

function fitaTeste(resolucao) {
  const L = [];
  const add = (tick, agent, action) => L.push({ tick, agent, decision: { think: 'fita de teste', action } });
  // Salas no mundo de teste (rotação da rodada 1): André na Biblioteca, Beatriz na Cozinha,
  // Caio no Escritório, Diana na Sala de Estar. Prazo da cena = 8, ticks_max = 12.
  // A cena termina quando André olha para a porta da Cozinha (fechamento) e Beatriz para a
  // porta do Escritório (isca), ou no prazo.
  // tick 1: André fala na sala (bloqueado); Beatriz e Caio vão ao corredor; Diana tenta falar
  //         dirigida a quem não está na sala (falha de alvo)
  add(1, 'andre', { do: 'say', text: 'Acho que está na Cozinha.' });
  add(1, 'beatriz', { do: 'move', to: 'corredor' });
  add(1, 'caio', { do: 'move', to: 'corredor' });
  add(1, 'diana', { do: 'falar_para', target: 'andre', text: 'Oi.' });
  // tick 2: Caio fala no corredor (ouvido); Beatriz tenta fala dirigida no corredor (bloqueado);
  //         Diana tenta olhar de dentro da sala para a própria porta (bloqueado)
  add(2, 'andre', { do: 'wait' });
  add(2, 'beatriz', { do: 'falar_para', target: 'caio', text: 'Oi.' });
  add(2, 'caio', { do: 'say', text: 'Acho que está no Escritório.' });
  add(2, 'diana', { do: 'olhar_para', target: 'porta_estar' });
  // tick 3: Beatriz entra na Biblioteca; Caio tenta olhar para o pote (alvo inválido); Diana vai ao corredor
  add(3, 'andre', { do: 'wait' });
  add(3, 'beatriz', { do: 'move', to: 'biblioteca' });
  add(3, 'caio', { do: 'olhar_para', target: 'pote_teste' });
  add(3, 'diana', { do: 'move', to: 'corredor' });
  // tick 4: fala dirigida válida dentro da sala (só a sala ouve); Caio tenta olhar para si (inválido);
  //         Diana tenta olhar para quem não está no corredor (falha de alvo)
  add(4, 'andre', { do: 'falar_para', target: 'beatriz', text: 'Você viu o Caio entrar aqui?' });
  add(4, 'beatriz', { do: 'falar_para', target: 'andre', text: 'Vi.' });
  add(4, 'caio', { do: 'olhar_para', target: 'caio' });
  add(4, 'diana', { do: 'olhar_para', target: 'andre' });
  // tick 5: André e Beatriz voltam ao corredor; Caio olha para Diana (válido);
  //         Diana tenta olhar sem alvo (bloqueado)
  add(5, 'andre', { do: 'move', to: 'corredor' });
  add(5, 'beatriz', { do: 'move', to: 'corredor' });
  add(5, 'caio', { do: 'olhar_para', target: 'diana' });
  add(5, 'diana', { do: 'olhar_para' });
  if (resolucao) {
    // tick 6: olhares válidos para porta (pelo id da sala e pelo id da porta), ouvidos pelos quatro:
    //         a cena termina no fim deste tick; Caio e Diana tentam registrar antes disso (bloqueado)
    add(6, 'andre', { do: 'olhar_para', target: 'cozinha' });
    add(6, 'beatriz', { do: 'olhar_para', target: 'porta_escritorio' });
    add(6, 'caio', { do: 'registrar', to: 'cozinha' });
    add(6, 'diana', { do: 'registrar', to: 'Sala de Estar' });
    // tick 7 (depois do aviso): André registra pelo nome "Cozinha"; Beatriz registra pelo id;
    //         Caio registra; Diana sem entrada (decisão ausente)
    add(7, 'andre', { do: 'registrar', to: 'Cozinha' });
    add(7, 'beatriz', { do: 'registrar', to: 'escritorio' });
    add(7, 'caio', { do: 'registrar', to: 'cozinha' });
    // tick 8: André e Caio tentam registrar de novo (duplicado); Diana registra (4º registro → resolução)
    add(8, 'andre', { do: 'registrar', to: 'estar' });
    add(8, 'caio', { do: 'registrar', to: 'estar' });
    add(8, 'diana', { do: 'registrar', to: 'escritorio' });
  } else {
    // tick 6: só Caio olha para uma porta (não é o fechamento nem a isca): a cena continua
    add(6, 'caio', { do: 'olhar_para', target: 'cozinha' });
    // tick 7: ninguém age
    // tick 8 (prazo da cena): a cena termina no fim deste tick; André tenta registrar antes (bloqueado)
    add(8, 'andre', { do: 'registrar', to: 'cozinha' });
    // tick 9 (depois do aviso): André registra pelo nome; Caio registra pelo id; Diana registra
    //         pelo nome "Sala de Estar"; Beatriz erra a sala (bloqueado)
    add(9, 'andre', { do: 'registrar', to: 'Cozinha' });
    add(9, 'beatriz', { do: 'registrar', to: 'sala de jantar' });
    add(9, 'caio', { do: 'registrar', to: 'cozinha' });
    add(9, 'diana', { do: 'registrar', to: 'Sala de Estar' });
    // tick 10: André tenta registrar de novo (duplicado); Beatriz erra a sala de novo (bloqueado)
    add(10, 'andre', { do: 'registrar', to: 'estar' });
    add(10, 'beatriz', { do: 'registrar', to: 'sala de jantar' });
    // tick 11: Beatriz erra a sala de novo (bloqueado); tick 12 (= ticks_max): prazo, com três registros
  }
  return L.map(x => JSON.stringify(x)).join('\n') + '\n';
}

const ITEM_TESTE = {
  ordem: 0, aprovado_piloto: false, teste: true,
  formula_del: '(teste)', acao_exclusiva: '(teste)',
  sala_caixa: 'cozinha', sala_exclusiva: 'cozinha', ticks_cena: 8, ticks_max: 12,
  fechamento: { quem: 'andre', sala: 'cozinha' }, isca: { quem: 'beatriz', sala: 'escritorio' },
  papeis: { voz: 'caio', primeiro: 'andre', segundo: 'beatriz', terceiro: 'diana' }, ultimo_olhar: 'andre',
  gatilhos: { andre: ['(gatilho de teste)'], beatriz: ['(gatilho de teste)'], caio: ['(gatilho de teste)'], diana: ['(gatilho de teste)'] },
  objetos: [{ id: 'pote_teste', name: 'pote de teste', room: 'corredor', shape: 'can', desc: 'Objeto de teste.', props: { takeable: true } }],
};

// ---------------------------------------------------------------- execução

const conf = conferirBloco();
if (conf.erros.length) { console.error('Bloco recusado:\n- ' + conf.erros.join('\n- ')); process.exit(1); }
if (flag('--conferir')) { console.log('Bloco confere com o protocolo: ' + conf.protocolo); process.exit(0); }

if (valor('--teste') != null) {
  const dir = valor('--teste');
  mkdirSync(dir, { recursive: true });
  const { mundo } = construirMundo(bloco.rodadas[0], ITEM_TESTE, { teste: true });
  writeFileSync(join(dir, 'rodada-teste.json'), JSON.stringify(mundo, null, 2) + '\n');
  writeFileSync(join(dir, 'fita-prazo.jsonl'), fitaTeste(false));
  writeFileSync(join(dir, 'fita-resolucao.jsonl'), fitaTeste(true));
  console.log('Mundo de teste (item fictício, mock://tape) e fitas escritos em ' + dir);
  process.exit(0);
}

const saida = join(aqui, 'mundos');
mkdirSync(saida, { recursive: true });
let incompletos = 0;
for (const r of bloco.rodadas) {
  const item = lerItem(r.ordem);
  const { mundo, problemas, completo } = construirMundo(r, item);
  const caminho = join(saida, 'rodada-' + r.rodada + '.json');
  writeFileSync(caminho, JSON.stringify(mundo, null, 2) + '\n');
  if (!completo) incompletos++;
  console.log('rodada ' + r.rodada + ' (ordem ' + r.ordem + ', semente ' + r.semente + '): ' + (completo ? 'COMPLETO' : 'INCOMPLETO — ' + problemas.join('; ')) + '  → ' + caminho);
}
console.log(incompletos ? incompletos + ' de ' + bloco.rodadas.length + ' mundos incompletos: não rodam.' : 'Os oito mundos estão completos.');
