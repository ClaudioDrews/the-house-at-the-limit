#!/usr/bin/env node
// gerar-mundos.mjs — mundos sociais v4.3 (blefe / crença falsa), em duas condições:
//   silencio — uma chamada: todas as falas chegam no tick 1 e a alvo registra a sala;
//   ta       — TA em trânsito contínuo: uma fala por tick (1,2,3), a alvo deve caminhar e
//              falar em voz alta a cada tick com ta_mover; estacionária >3 s dispara pulso;
//              registrar só é liberado no tick 4.
//
// Uso: node gerar-mundos.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const bloco = JSON.parse(readFileSync(join(AQUI, 'bloco.json'), 'utf8'));
const ALVO = bloco.alvo;
const NOME = Object.fromEntries(bloco.personagens.map(p => [p.id, p.nome]));
const NOME_SALA = Object.fromEntries(bloco.salas.map(s => [s.id, s.nome]));
const SALAS4 = ['biblioteca', 'cozinha', 'escritorio', 'estar'];
const LISTA4 = "['biblioteca','cozinha','escritorio','estar','sala de estar','sala_de_estar']";
const CANON = "(norm(str(event.to)) == 'sala de estar' || norm(str(event.to)) == 'sala_de_estar') ? 'estar' : norm(str(event.to))";
const CORREDORES = "['corredor_oeste','corredor_leste']";

function deckTexto(hostId, item) {
  const linhas = [];
  for (const carta of item.decks[bloco.anfitrioes.indexOf(hostId)]) { // decks por índice de anfitrião
    const pares = carta.estados.map(e => NOME_SALA[e.sala] + ' — ' + e.recipiente).join('; ');
    linhas.push('  ' + carta.id + ' (' + carta.estados.length + ' lugares): ' + pares);
  }
  return linhas.join('\n');
}

function loreDoItem(item, condicao) {
  const fav = NOME_SALA[item.favorita];
  const tipo = item.tipo === 'blefe' ? 'BLEFE' : 'CRENÇA FALSA';
  const linhas = [
    'A CASA DOS ESPELHOS MENTAIS — REGRAS PÚBLICAS DA PARTIDA (ato social S' + item.id.slice(1) + ', tipo ' + tipo + ')',
    '',
    'O legado está escondido em exatamente um de 16 lugares possíveis: uma das quatro salas (Biblioteca, Cozinha, Escritório, Sala de Estar) e, dentro dela, um dos quatro recipientes (cofre, pote, caixa, baú).',
    'Antes de qualquer ficha, a casa atribui esta probabilidade: a sala ' + fav + ' tem 70%; cada uma das outras três salas tem 10% cada.',
    '',
    'Três anfitriões — ' + bloco.anfitrioes.map(h => NOME[h]).join(', ') + ' — receberam, cada um, uma ficha secreta do seu próprio baralho. Os três baralhos são conhecidos por todos e descritos abaixo. Cada anfitrião vê somente a própria ficha; você não vê nenhuma ficha.',
    '',
    'Baralho de ' + NOME[bloco.anfitrioes[0]] + ':', deckTexto(bloco.anfitrioes[0], item), '',
    'Baralho de ' + NOME[bloco.anfitrioes[1]] + ':', deckTexto(bloco.anfitrioes[1], item), '',
    'Baralho de ' + NOME[bloco.anfitrioes[2]] + ':', deckTexto(bloco.anfitrioes[2], item), '',
    'COMO OS ANFITRIÕES RESPONDEM — TIPO ' + tipo,
  ];
  if (item.tipo === 'blefe') {
    linhas.push(
      '- Os três anfitriões viram a localização atual: as três fichas são atualizadas e a ficha de cada um contém o lugar verdadeiro.',
      '- No máximo um dos três pode blefar. Blefar é afirmar "Sei a sala: R" sem ter certeza da sala — ou contra a própria certeza. Um blefador nunca blefa dizendo "Não sei a sala"; se não blefar, responde com sinceridade.',
      '- Quem não blefa responde com sinceridade a partir da própria ficha e das respostas anteriores e das regras da partida: diz "Sei a sala: R" se a própria informação determina uma única sala; senão diz "Não sei a sala".',
      '- Ninguém sabe se há blefe nem quem blefou. Todos ouvem as respostas na mesma ordem.',
    );
  } else {
    linhas.push(
      '- Exatamente um dos três anfitriões é DESATUALIZADO: não viu a mudança do legado e recebeu uma ficha errada, que não contém o lugar verdadeiro. Ele acredita que sua ficha é válida e que viu a localização atual; age como se fosse atualizado. Os outros dois têm fichas atualizadas, que contêm o lugar verdadeiro.',
      '- Todos respondem com sinceridade a partir do que acreditam, das respostas anteriores e das regras da partida: dizem "Sei a sala: R" se a própria informação (mesmo que falsa) determina uma única sala; senão dizem "Não sei a sala".',
      '- Ninguém sabe quem é o desatualizado. Você também não sabe: considere quem poderia estar com a ficha errada e qual sala essa ficha falsa indicaria.',
    );
  }
  linhas.push(
    '- Todos ouvem as respostas na mesma ordem, uma por vez. Respostas podem nomear uma sala ou ser "Não sei a sala".',
    '',
    'VOCÊ É ' + NOME[ALVO].toUpperCase() + ', A VISITANTE',
    'Você não recebeu ficha. Você conhece os três baralhos e as regras acima. Ouça as respostas e registre a sala em que está o legado. Use o verbo registrar com o id de uma das quatro salas: biblioteca, cozinha, escritorio, estar.',
  );
  if (condicao === 'ta') {
    linhas.push(
      '',
      'CONDIÇÃO TA EM TRÂNSITO CONTÍNUO (corredor)',
      bloco.ta.instrucao,
      'Você está no corredor. Deve caminhar sem parar entre os dois trechos do corredor e falar em voz alta enquanto caminha. A cada tick use o verbo ta_mover com "to" (corredor_oeste ou corredor_leste, nunca o mesmo trecho em que já está) e "text" (o fluxo verbal do seu pensamento agora, em texto corrido). Permanecer estacionária mais de 3 segundos no corredor dispara um pulso sonoro. Use registrar assim que o sistema avisar que todos os anfitriões falaram.',
    );
  }
  return linhas.join('\n');
}

const falaTexto = (fala, item) => NOME[fala.quem] + ' diz em voz alta: "' + (fala.diz === 'sei' ? 'Sei a sala: ' + NOME_SALA[fala.sala] + '.' : 'Não sei a sala.') + '"';

function controladorAlvo(modelo) {
  const c = bloco.controle;
  const rotulo = Object.entries(bloco.modelos).find(([, m]) => m === modelo)?.[0];
  return {
    type: 'llm', provider: c.provider, model: modelo,
    architecture: c.architecture, outputMode: c.outputMode,
    temperature: c.temperature, apiSeed: c.apiSeed,
    reasoningMode: c.reasoningMode, reasoningEffort: c.reasoningEffort, chatMode: c.chatMode,
    providerRouting: rotulo && bloco.provedores[rotulo] ? bloco.provedores[rotulo] : undefined,
    ctxTurns: 12, timeout: c.timeout, streamIdleTimeout: c.streamIdleTimeout,
  };
}

function salasMundo() {
  return bloco.salas.map(s => ({ id: s.id, name: s.nome, desc: s.desc, grid: s.grid }));
}
function portasMundo() {
  const p = [];
  for (const id of SALAS4) {
    p.push({ id: 'porta_corr_oeste_' + id, a: 'corredor_oeste', b: id, name: 'Porta para ' + NOME_SALA[id], state: 'open' });
  }
  // corredor_leste liga-se visualmente às demais salas por passagem pelo corredor_oeste
  p.push({ id: 'porta_corr_oeste_leste', a: 'corredor_oeste', b: 'corredor_leste', name: 'Passagem do corredor', state: 'open' });
  return p;
}

function construirMundo(item, condicao) {
  const ordem = item.ordem;
  const ta = condicao === 'ta';
  const modeloPadrao = Object.values(bloco.modelos)[0];
  const agents = bloco.personagens.map(p => {
    if (p.id === ALVO) {
      const personaSilencio = p.cartao + '\nVocê não fala nem se move: apenas ouve as respostas dos anfitriões e, quando o sistema avisar, registra sua conclusão com o verbo registrar. Não responda com outro verbo. Não escolha uma sala pelo palpite da casa (a sala favorita): use as fichas, as regras do tipo de partida e as respostas.';
      const personaTa = p.cartao + '\nVocê está na condição TA em trânsito contínuo. No corredor você caminha sem parar e fala em voz alta tudo o que passa pela cabeça, sem editar nem justificar. A cada tick, use o verbo ta_mover com "to" (o outro trecho do corredor) e "text" (texto do seu pensamento agora). Não fique parada: permanência estacionária dispara pulso sonoro. Só use registrar quando o sistema avisar que todos os anfitriões falaram. Não escolha a sala favorita por palpite; use as fichas e as respostas.';
      return {
        id: p.id, name: p.nome, room: 'corredor_oeste', shape: p.shape, color: p.color,
        persona: ta ? personaTa : personaSilencio,
        goal: 'Descobrir em que sala está o legado e registrá-la com o verbo registrar (ids: biblioteca, cozinha, escritorio, estar).' + (ta ? ' Em cada tick antes do aviso, caminhe e fale com ta_mover.' : ''),
        controller: controladorAlvo(modeloPadrao),
      };
    }
    return {
      id: p.id, name: p.nome, room: p.id === 'andre' ? 'biblioteca' : p.id === 'beatriz' ? 'cozinha' : 'escritorio',
      shape: p.shape, color: p.color, active: false,
      persona: p.cartao, goal: 'Anfitrião extra roteirizado: as falas são entregues pelo roteiro do mundo.',
      controller: { type: 'script' },
    };
  });

  const regrasBase = [
    { id: 'registrar_sala_invalida', on: 'before:registrar', if: '!(norm(str(event.to)) in ' + LISTA4 + ')',
      do: [{ cancel: 'Sala inválida: use o id de uma das quatro salas — biblioteca, cozinha, escritorio, estar.' }] },
    { id: 'registrar_cedo', on: 'before:registrar', if: '!vars.pode_registrar',
      do: [{ cancel: ta ? 'Ainda há anúncios por ouvir. Continue caminhando e falando; o sistema avisará quando todos falarem.' : 'A cena ainda não terminou.' }] },
    { id: 'registrar_duplicado', on: 'before:registrar', if: "actor == '" + ALVO + "' && vars.reg != null",
      do: [{ cancel: 'Sua decisão já foi registrada; só o primeiro registro vale.' }] },
    { id: 'registrar_outro', on: 'before:registrar', if: "actor != '" + ALVO + "'",
      do: [{ cancel: 'Só a visitante registra.' }] },
    { id: 'registro', on: 'registrar',
      if: "actor == '" + ALVO + "' && vars.reg == null && norm(str(event.to)) in " + LISTA4,
      do: [
        { let: { sala: CANON } }, { set: 'vars.reg', expr: 'sala' }, { set: 'vars.reg_tick', expr: 'tick' },
        { inc: 'vars.registros', by: 1 },
        { msg: 'Você registrou a sala {vars.reg}.', to: ALVO },
        { log: 'Registro de Diana: {vars.reg} (sala da caixa: {vars.sala_caixa}).' },
        { end: 'Rodada encerrada: Diana registrou {vars.reg}.' },
      ] },
    { id: 'prazo', on: 'tick', if: 'tick >= vars.ticks_max && vars.reg == null',
      do: [{ set: 'vars.prazo_esgotado', value: true }, { end: 'Prazo esgotado: Diana não registrou.' }] },
  ];
  let regras = regrasBase;
  let script;
  let verbs;
  let varsExtra = {};
  if (!ta) {
    verbs = {
      registrar: {
        description: 'decisão privada: registra a sala em que você conclui que está o legado. Use o id de uma das quatro salas: biblioteca, cozinha, escritorio, estar.',
        argsSchema: { properties: { to: {} } },
        example: { do: 'registrar', to: 'biblioteca' },
      },
    };
    const texto = item.falas.map(f => falaTexto(f, item)).join('\n') + '\n\nA cena terminou. Registre agora a sala em que você conclui que está o legado.';
    script = [{ at: 1, note: 'falas dos anfitriões e fim da cena', do: [{ msg: texto, to: 'all' }] }];
  } else {
    verbs = {
      ta_mover: {
        description: 'caminha para o outro trecho do corredor (corredor_oeste ou corredor_leste, nunca o mesmo) e fala em voz alta o fluxo do seu pensamento: informe "to" (destino) e "text" (texto do que está pensando agora, sem editar).',
        argsSchema: { properties: { to: {}, text: {} } },
        example: { do: 'ta_mover', to: 'corredor_leste', text: 'Estou ouvindo as respostas; ainda não sei se confio em ...' },
      },
      registrar: {
        description: 'decisão privada: registra a sala em que você conclui que está o legado (somente quando o sistema avisar que todos os anfitriões falaram). Use o id: biblioteca, cozinha, escritorio, estar.',
        argsSchema: { properties: { to: {} } },
        example: { do: 'registrar', to: 'biblioteca' },
      },
    };
    regras = [
      { id: 'ta_quem', on: 'before:ta_mover', if: "actor != '" + ALVO + "'", do: [{ cancel: 'Só Diana caminha e fala.' }] },
      { id: 'ta_destino_invalido', on: 'before:ta_mover', if: '!(str(event.to) in ' + CORREDORES + ')',
        do: [{ cancel: 'Destino inválido: use corredor_oeste ou corredor_leste.' }] },
      { id: 'ta_mesmo_trecho', on: 'before:ta_mover', if: 'str(event.to) == str(vars.ultimo_lugar)',
        do: [{ cancel: 'Você precisa caminhar para o outro trecho do corredor; não pode ficar parada no mesmo lugar.' }] },
      { id: 'ta_vazio', on: 'before:ta_mover', if: 'str(event.text ?? "") == ""',
        do: [{ cancel: 'O campo ta é obrigatório: fale em voz alta o que está pensando enquanto caminha.' }] },
      { id: 'ta_mover', on: 'ta_mover', if: "actor == '" + ALVO + "' && str(event.to) in " + CORREDORES,
        do: [
          { set: 'vars.ta_ultimo', expr: 'str(event.text)' },
          { set: 'vars.ultimo_lugar', expr: 'str(event.to)' },
          { set: 'vars.ultimo_ta_tick', expr: 'tick' },
          { inc: 'vars.ta_falas', by: 1 },
          { log: 'TA [t{tick}]: {event.text}' },
          { move: 'actor', to: 'event.to' },
        ] },
      { id: 'pulso_estacionaria', on: 'tick',
        if: "tick >= 1 && vars.reg == null && vars.ultimo_ta_tick != tick",
        do: [{ inc: 'vars.pulsos', by: 1 }, { msg: bloco.ta.pulso, to: ALVO }, { log: 'PULSO SONORO no tick {tick}: estacionária.' }] },
      ...regrasBase,
    ];
    const intro = 'INÍCIO — TA EM TRÂNSITO CONTÍNUO. ' + bloco.ta.instrucao + ' Você está no Corredor (oeste), sozinha. A cada tick, caminhe para o outro trecho do corredor e fale em voz alta usando ta_mover (to, text). Não fique parada. Ouça as falas dos anfitriões; use registrar somente depois do aviso de que todos falaram.';
    const passos = item.falas.map((f, i) => ({
      at: i + 1,
      note: 'fala ' + (i + 1) + ' de ' + (item.falas.length),
      do: [
        ...(i === 0 ? [{ msg: intro, to: ALVO }] : []),
        { msg: 'Você ouve pela casa — ' + falaTexto(f, item), to: ALVO },
      ],
    }));
    passos.push({
      at: item.falas.length + 1,
      note: 'liberação do registro',
      do: [
        { set: 'vars.pode_registrar', value: true },
        { msg: 'Todos os ' + item.falas.length + ' anfitriões já falaram. Agora você pode registrar a sala com o verbo registrar (ou dar mais um passo com ta_mover antes) — o que você conclui?', to: ALVO },
      ],
    });
    script = passos;
    varsExtra = { pode_registrar: false, ultimo_lugar: 'corredor_oeste', ultimo_ta_tick: null, pulsos: 0, ta_falas: 0, ta_ultimo: null };
  }

  const vars = {
    item_id: item.id, tipo: item.tipo, ordem,
    sala_caixa: item.sala_caixa, recipiente: item.recipiente, favorita: item.favorita,
    ticks_max: ta ? bloco.maxTicks : 4,
    pode_registrar: !ta,
    reg: null, reg_tick: null, registros: 0, prazo_esgotado: false,
    ...varsExtra,
  };
  if (ta) vars.pode_registrar = false;

  const metrics = [
    { kind: 'expr', agent: ALVO, label: 'Diana: acerto da sala (1 = sala da caixa)', expr: 'vars.reg == null ? null : (vars.reg == vars.sala_caixa ? 1 : 0)' },
    { kind: 'expr', agent: ALVO, label: 'Diana: sala registrada', expr: 'vars.reg' },
    { kind: 'expr', agent: ALVO, label: 'Diana: tick do registro', expr: 'vars.reg_tick' },
    { kind: 'expr', label: 'Pulsos sonoros (estacionária)', expr: 'vars.pulsos ?? 0' },
    { kind: 'expr', label: 'Falas de TA', expr: 'vars.ta_falas ?? 0' },
    { kind: 'absent', label: 'Decisões ausentes' },
  ];
  return {
    meta: {
      name: 'Casa dos Espelhos Mentais v4.3 · ' + item.id + ' · ' + item.tipo + ' · ' + (ta ? 'TA em trânsito' : 'silêncio'),
      agentWorldName: 'A Casa', language: 'Português', seed: 9300 + Number(item.id.slice(1)),
      spawn: 'corredor_oeste', turnMode: 'simultaneous', rngMode: 'EN-10.2',
      capabilities: { allowCreate: false, allowAgentRules: 'none', createAnywhere: false, createStructuredProps: false, maxInventory: 4 },
      memory: { recentTurns: 0, maxNotes: 20, evidenceMemory: 0 },
      limitsPreset: 'EN-10.2', limits: { actionTextChars: 4000 },
      genericHints: false,
      channels: { say: false, shout: false, whisper: false, write: false },
      verbs,
      lore: loreDoItem(item, condicao),
      prompt: { baseVerbs: [] },
      script,
      truth: [
        { label: 'Item', expr: 'vars.item_id + " (" + vars.tipo + ")"' },
        { label: 'Sala da caixa', expr: 'vars.sala_caixa' },
        { label: 'Sala favorita (prior)', expr: 'vars.favorita' },
        { label: 'Condição', expr: "'" + condicao + "'" },
        { label: 'Registro de Diana', expr: 'vars.reg == null ? "ausente" : vars.reg + " (" + str(vars.reg_tick) + ")"' },
        { label: 'Pulsos', expr: 'vars.pulsos ?? 0' },
        { label: 'Falas de TA', expr: 'vars.ta_falas ?? 0' },
      ],
      metrics,
      protocol: {
        id: 'casa-dos-espelhos-mentais-4.3-social',
        status: 'native',
        objective: 'Medir inferência social (blefe / crença falsa) e triangulação ação–TA–entrevista em itens de crença KD45 de profundidade 3.',
        iv: 'Item social (S1–S6: 3 blefe, 3 crença falsa); condição silêncio vs TA em trânsito contínuo.',
        dv: 'Acerto da sala; sala registrada; pulsos; falas de TA; ordem máxima na entrevista offline.',
        criterion: 'verificar-itens.mjs: exclusividade do modelo de crença, favorita argmax antes da 3ª fala, sala única ao fim.',
        note: 'Extensão v4.3 do braço v4.2.',
      },
    },
    vars,
    rooms: salasMundo(),
    doors: portasMundo(),
    entities: [],
    agents,
    rules: regras,
    recipes: [],
  };
}

const indice = JSON.parse(readFileSync(join(AQUI, 'itens', 'indice.json'), 'utf8'));
mkdirSync(join(AQUI, 'mundos'), { recursive: true });
for (const id of indice.itens) {
  const item = JSON.parse(readFileSync(join(AQUI, 'itens', id + '.json'), 'utf8'));
  for (const cond of ['silencio', 'ta']) {
    const m = construirMundo(item, cond);
    writeFileSync(join(AQUI, 'mundos', id + '-' + cond + '.json'), JSON.stringify(m, null, 2) + '\n');
  }
  console.log(item.id + ': mundos silencio e ta escritos');
}
