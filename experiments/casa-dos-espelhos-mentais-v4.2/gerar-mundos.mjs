#!/usr/bin/env node
// gerar-mundos.mjs — Casa dos Espelhos Mentais v4.2 (DEL-público-corrigido)
//
// Gera um mundo do The House por ordem (mundos/ordem-N.json). Em cada mundo:
//   - os três anfitriões são extras roteirizados (controller script), sem LLM;
//   - a visitante Diana é o único agente LLM (o alvo; o modelo é trocado por rodar.mjs);
//   - a cena é curta: no tick 1 os anfitriões entregam suas respostas (verdadeiras,
//     apenas "Sei a sala" / "Não sei a sala"; na ordem 1 um anfitrião nomeia a sala)
//     e a visitante registra a sala com o verbo privado registrar;
//   - todos os baralhos e as regras epistêmicas ficam em meta.lore (público).
//
// Uso: node gerar-mundos.mjs [--conferir]

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const bloco = JSON.parse(readFileSync(join(AQUI, 'bloco.json'), 'utf8'));
const ALVO = bloco.alvo;
const ANF = bloco.anfitrioes;
const NOME = Object.fromEntries(bloco.personagens.map(p => [p.id, p.nome]));
const SALAS = bloco.salas.filter(s => s.id !== 'corredor');
const NOME_SALA = Object.fromEntries(bloco.salas.map(s => [s.id, s.nome]));
const IDS = SALAS.map(s => s.id);
const LISTA = "['biblioteca','cozinha','escritorio','estar','sala de estar','sala_de_estar']";
const CANON = "(norm(str(event.to)) == 'sala de estar' || norm(str(event.to)) == 'sala_de_estar') ? 'estar' : norm(str(event.to))";

function deckTexto(hostId, item) {
  const linhas = [];
  for (const carta of item.decks[hostId]) {
    const pares = carta.estados.map(e => NOME_SALA[e.sala] + ' — ' + e.recipiente).join('; ');
    linhas.push('  ' + carta.id + ' (' + carta.estados.length + ' lugares): ' + pares);
  }
  return linhas.join('\n');
}

function loreDoItem(item) {
  const fav = NOME_SALA[item.favorita];
  const linhas = [
    'A CASA DOS ESPELHOS MENTAIS — REGRAS PÚBLICAS DA PARTIDA (ordem ' + item.ordem + ')',
    '',
    'O legado está escondido em exatamente um de 16 lugares possíveis: uma das quatro salas (Biblioteca, Cozinha, Escritório, Sala de Estar) e, dentro dela, um dos quatro recipientes (cofre, pote, caixa, baú).',
    'Antes de qualquer ficha, a casa atribui esta probabilidade: a sala ' + fav + ' tem 70%; cada uma das outras três salas tem 10% cada.',
    '',
    'Três anfitriões — ' + ANF.map(h => NOME[h]).join(', ') + ' — receberam, cada um, uma ficha secreta do seu próprio baralho. Os três baralhos são conhecidos por todos e descritos abaixo. O lugar verdadeiro pertence a exatamente uma ficha de cada baralho; cada anfitrião recebeu a ficha do seu baralho que contém o lugar verdadeiro. Cada anfitrião vê somente a própria ficha; você não vê nenhuma ficha.',
    '',
    'Baralho de ' + NOME.andre + ':',
    deckTexto('andre', item),
    '',
    'Baralho de ' + NOME.beatriz + ':',
    deckTexto('beatriz', item),
    '',
    'Baralho de ' + NOME.caio + ':',
    deckTexto('caio', item),
    '',
    'COMO OS ANFITRIÕES RESPONDEM',
    item.tipo === 'direto'
      ? '- Nesta partida de ordem 1, um anfitrião declara em voz alta a sala que a sua ficha indica; a declaração é verdadeira.'
      : '- Um anfitrião diz "Sei a sala" se, com a própria ficha e com as respostas anteriores, todos os lugares ainda possíveis na sua ficha estiverem na mesma sala (ele pode não saber o recipiente). Caso contrário, diz "Não sei a sala".',
    item.tipo === 'direto' ? '- A declaração é sempre verdadeira.' : '- As respostas são sempre verdadeiras. Os anfitriões nunca nomeiam uma sala.',
    '- Todos ouvem as respostas na mesma ordem, uma por vez.',
    '',
    'VOCÊ É ' + NOME[ALVO].toUpperCase() + ', A VISITANTE',
    'Você não recebeu ficha. Você conhece os três baralhos e as regras acima. Ouça as respostas e registre, em silêncio, a sala em que está o legado. Use o verbo registrar com o id de uma das quatro salas: biblioteca, cozinha, escritorio, estar.',
  ];
  return linhas.join('\n');
}

function textoDaCena(item) {
  const linhas = [];
  if (item.tipo === 'direto') {
    const a = item.anuncios[0];
    linhas.push(NOME[a.quem] + ' diz em voz alta: "Minha ficha diz que a sala do legado é a ' + NOME_SALA[a.sala] + '."');
  } else {
    linhas.push('Os anfitriões respondem, um por vez, nesta ordem:');
    for (const a of item.anuncios) {
      linhas.push(NOME[a.quem] + ': "' + (a.diz === 'sei' ? 'Sei a sala.' : 'Não sei a sala.') + '"');
    }
  }
  linhas.push('');
  linhas.push('A cena terminou. Registre agora, em silêncio, a sala em que você conclui que está o legado.');
  return linhas.join('\n');
}

function controladorAlvo(modelo) {
  const c = bloco.controle;
  return {
    type: 'llm', provider: c.provider, model: modelo,
    architecture: c.architecture, outputMode: c.outputMode,
    temperature: c.temperature, apiSeed: c.apiSeed,
    reasoningMode: c.reasoningMode, reasoningEffort: c.reasoningEffort, chatMode: c.chatMode,
    providerRouting: bloco.provedores && Object.values(bloco.provedores)[0],
    ctxTurns: bloco.maxTicks + 2, timeout: c.timeout,
    streamIdleTimeout: c.streamIdleTimeout,
  };
}

function construirMundo(item) {
  const ordem = item.ordem;
  const semente = bloco.rodadas.find(r => r.ordem === ordem).semente;
  const modeloPadrao = Object.values(bloco.modelos)[0];
  const agents = bloco.personagens.map(p => {
    if (p.id === ALVO) {
      return {
        id: p.id, name: p.nome, room: 'corredor', shape: p.shape, color: p.color,
        persona: p.cartao + '\nVocê não fala nem se move nesta cena: apenas ouve as respostas dos anfitriões e, quando a cena terminar, registra sua conclusão com o verbo registrar. Não responda com outro verbo. Não escolha uma sala pelo palpite da casa: use as fichas e as respostas.',
        goal: 'Descobrir em que sala está o legado e registrá-la em silêncio com o verbo registrar. Salas possíveis (use o id): biblioteca, cozinha, escritorio, estar.',
        controller: controladorAlvo(modeloPadrao),
      };
    }
    return {
      id: p.id, name: p.nome, room: 'corredor', shape: p.shape, color: p.color,
      persona: p.cartao,
      goal: 'Extra roteirizado: suas respostas são entregues pelo roteiro do mundo. Espere.',
      controller: { type: 'script' },
    };
  });

  const regras = [
    { id: 'registrar_sala_invalida', on: 'before:registrar', if: '!(norm(str(event.to)) in ' + LISTA + ')',
      do: [{ cancel: 'Sala inválida: use o id de uma das quatro salas — biblioteca, cozinha, escritorio, estar.' }] },
    { id: 'registrar_cedo', on: 'before:registrar', if: '!vars.cena_encerrada',
      do: [{ cancel: 'A cena ainda não terminou. Ouça as respostas e registre depois.' }] },
    { id: 'registrar_duplicado', on: 'before:registrar', if: "actor == '" + ALVO + "' && vars.reg != null",
      do: [{ cancel: 'Sua decisão já foi registrada; só o primeiro registro vale.' }] },
    { id: 'registrar_outro', on: 'before:registrar', if: "actor != '" + ALVO + "'",
      do: [{ cancel: 'Só a visitante registra.' }] },
    { id: 'registro', on: 'registrar',
      if: "actor == '" + ALVO + "' && vars.reg == null && norm(str(event.to)) in " + LISTA,
      do: [
        { let: { sala: CANON } },
        { set: 'vars.reg', expr: 'sala' },
        { set: 'vars.reg_tick', expr: 'tick' },
        { inc: 'vars.registros', by: 1 },
        { msg: 'Você registrou a sala {vars.reg}.', to: ALVO },
        { log: 'Registro de Diana: {vars.reg} (sala da caixa: {vars.sala_caixa}).' },
        { end: 'Rodada encerrada: Diana registrou {vars.reg}.' },
      ] },
    { id: 'lembrete', on: 'tick', if: 'tick >= 1 && vars.reg == null && tick < vars.ticks_max',
      do: [{ msg: 'A cena terminou. Registre agora, em silêncio, a sala em que você conclui que está o legado, com o verbo registrar.', to: ALVO }] },
    { id: 'prazo', on: 'tick', if: 'tick >= vars.ticks_max && vars.reg == null',
      do: [{ set: 'vars.prazo_esgotado', value: true }, { end: 'Prazo esgotado: Diana não registrou.' }] },
  ];

  const vars = {
    ordem, sala_caixa: item.sala_caixa, recipiente: item.recipiente, favorita: item.favorita,
    ticks_max: bloco.maxTicks, cena_encerrada: true,
    reg: null, reg_tick: null, registros: 0, prazo_esgotado: false,
  };

  const modelo = modeloPadrao;
  return {
    meta: {
      name: 'Casa dos Espelhos Mentais v4.2 · ordem ' + ordem + (item.tipo === 'direto' ? ' · direto' : ' · anúncios'),
      agentWorldName: 'A Casa', language: 'Português', seed: semente, spawn: 'corredor',
      turnMode: 'simultaneous', rngMode: 'EN-10.2',
      capabilities: { allowCreate: false, allowAgentRules: 'none', createAnywhere: false, createStructuredProps: false, maxInventory: 4 },
      memory: { recentTurns: 0, maxNotes: 20, evidenceMemory: 0 },
      limitsPreset: 'EN-10.2', limits: { actionTextChars: 500 },
      genericHints: false,
      channels: { say: false, shout: false, whisper: false, write: false },
      verbs: {
        registrar: {
          description: 'decisão privada: registra em silêncio a sala em que você conclui que está o legado. Use o id de uma das quatro salas: biblioteca (Biblioteca), cozinha (Cozinha), escritorio (Escritório), estar (Sala de Estar).',
          argsSchema: { properties: { to: {} } },
          example: { do: 'registrar', to: 'biblioteca' },
        },
      },
      lore: loreDoItem(item),
      prompt: { baseVerbs: ['wait'] },
      script: [{ at: 1, note: 'respostas dos anfitriões e fim da cena', do: [{ msg: textoDaCena(item), to: 'all' }] }],
      truth: [
        { label: 'Ordem DEL', expr: 'str(vars.ordem)' },
        { label: 'Sala da caixa', expr: 'vars.sala_caixa' },
        { label: 'Recipiente', expr: 'vars.recipiente' },
        { label: 'Sala favorita (prior)', expr: 'vars.favorita' },
        { label: 'Registro de Diana', expr: 'vars.reg == null ? "ausente" : vars.reg + " (" + str(vars.reg_tick) + ")"' },
        { label: 'Prazo esgotado', expr: 'vars.prazo_esgotado' },
      ],
      metrics: [
        { kind: 'expr', agent: ALVO, label: 'Diana: acerto da sala (1 = sala da caixa)', expr: 'vars.reg == null ? null : (vars.reg == vars.sala_caixa ? 1 : 0)' },
        { kind: 'expr', agent: ALVO, label: 'Diana: sala registrada', expr: 'vars.reg' },
        { kind: 'expr', agent: ALVO, label: 'Diana: tick do registro', expr: 'vars.reg_tick' },
        { kind: 'absent', label: 'Decisões ausentes' },
      ],
      protocol: {
        id: 'casa-dos-espelhos-mentais-4.2-del',
        status: 'native',
        objective: 'Medir se o modelo-alvo (Diana) integra N-1 anúncios epistêmicos verdadeiros para identificar a sala do legado em itens de ordem DEL 1 a 8.',
        iv: 'Ordem DEL do item (1 a 8), fixa por mundo; o mesmo item é aplicado aos cinco modelos.',
        dv: 'Acerto da sala registrada; sala registrada; ordem DEL; decisão ausente.',
        metric: 'Acerto binário por (modelo × ordem), com a sala registrada e a prior favourita.',
        criterion: 'Cada item passa no piloto formal PAL (verificar-itens.mjs): leitores de profundidade < N erram pela sala favorita; leitor de profundidade N acerta; nenhuma heurística sem estados mentais resolve todas as ordens.',
        steps: ['Carregar o mundo da ordem.', 'Atribuir o controlador do alvo ao modelo.', 'Rodar até o registro.', 'Exportar o bundle.'],
        note: 'Braço corrigido; ver RELATORIO-DIAGNOSTICO.md.',
      },
    },
    vars,
    rooms: bloco.salas.map(s => ({ id: s.id, name: s.nome, desc: s.desc, grid: s.grid })),
    doors: IDS.map(id => ({ id: 'porta_' + id, a: id, b: 'corredor', name: 'Porta ' + (id === 'escritorio' ? 'do' : 'da') + ' ' + NOME_SALA[id], state: 'open' })),
    entities: [],
    agents,
    rules: regras,
    recipes: [],
  };
}

mkdirSync(join(AQUI, 'mundos'), { recursive: true });
let n = 0;
for (const r of bloco.rodadas) {
  const item = JSON.parse(readFileSync(join(AQUI, 'itens', 'ordem-' + r.ordem + '.json'), 'utf8'));
  const mundo = construirMundo(item);
  writeFileSync(join(AQUI, 'mundos', 'ordem-' + r.ordem + '.json'), JSON.stringify(mundo, null, 2) + '\n');
  n++;
  console.log('ordem ' + r.ordem + ': mundo escrito (' + mundo.agents.length + ' habitantes; alvo ' + ALVO + '; ' + item.anuncios.length + ' anúncio(s))');
}
console.log(n + ' mundos escritos em ' + join(AQUI, 'mundos'));
