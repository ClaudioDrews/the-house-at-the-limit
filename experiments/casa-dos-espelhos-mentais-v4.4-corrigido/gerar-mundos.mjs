#!/usr/bin/env node
// gerar-mundos.mjs — mundos v4.4 corrigidos (revisão 2).
// Condições: silencio, sequencial, movimento, verbalizacao, ta.
// Enquadramentos: social e nao_social (controle isomorfo por léxico; regras compartilhadas em regras-lore.mjs).
// IDs de item opacos; tipo nunca revelado no lore.
// Orçamento fixo de chamadas: silencio termina no tick 1; condições com pacing terminam no tick 4,
// mesmo quando o modelo omite a ação exigida (pulso registra a omissão, mas não amplia o orçamento).
// Uso: node gerar-mundos.mjs [--apenas-social]
import { readFileSync, writeFileSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loreSocial, loreNaoSocial, falaSocial, falaNs, SALAS4, NOME, NOME_SALA } from './regras-lore.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const APENAS_SOCIAL = argv.includes('--apenas-social');
const bloco = JSON.parse(readFileSync(join(AQUI, 'bloco.json'), 'utf8'));
const ALVO = bloco.alvo;
const LISTA4 = "['biblioteca','cozinha','escritorio','estar','sala de estar','sala_de_estar']";
const CANON = "(norm(str(event.to)) == 'sala de estar' || norm(str(event.to)) == 'sala_de_estar') ? 'estar' : norm(str(event.to))";
const CORREDORES = "['corredor_oeste','corredor_leste']";
const CONDICOES = ['silencio', 'sequencial', 'movimento', 'verbalizacao', 'ta'];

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
const salasMundo = () => bloco.salas.map(s => ({ id: s.id, name: s.nome, desc: s.desc, grid: s.grid }));
function portasMundo() {
  const p = [];
  for (const id of SALAS4) p.push({ id: 'porta_corr_oeste_' + id, a: 'corredor_oeste', b: id, name: 'Porta para ' + NOME_SALA[id], state: 'open' });
  p.push({ id: 'porta_corr_oeste_leste', a: 'corredor_oeste', b: 'corredor_leste', name: 'Passagem do corredor', state: 'open' });
  return p;
}
const trecho = (cond) => ['ta', 'movimento'].includes(cond)
  ? 'Você está no corredor. Deve caminhar sem parar entre os dois trechos ' + (cond === 'ta' ? 'e verbalizar em voz alta enquanto caminha' : '(sem verbalizar)') + '.'
  : cond === 'verbalizacao' ? 'Você está no corredor oeste e verbaliza em voz alta, sem se mover.' : cond === 'sequencial' ? 'Você está no corredor oeste e apenas aguarda cada informe, sem se mover nem verbalizar.' : '';

function construirMundo(item, cond, enq) {
  const ns = enq === 'nao_social';
  const alvoId = ALVO;
  const modeloPadrao = Object.values(bloco.modelos)[0];
  const paced = cond !== 'silencio';
  const falaTxt = ns ? falaNs : falaSocial;
  const lore = ns ? loreNaoSocial(item) : loreSocial(item);
  const condTxt = cond === 'ta' ? 'ta_mover com to e text' : cond === 'movimento' ? 'mover com to' : cond === 'verbalizacao' ? 'falar com text' : 'aguardar';
  const agenteAlvoTextoNS = 'Você é a Operadora. Você não usa registro privado; conhece os três conjuntos, as regras e recebe os relatórios dos sensores. ' +
    (paced ? trecho(cond) + ' ' : '') +
    'Você não emite relatórios; quando o sistema avisar, registra sua conclusão com o verbo registrar. Não escolha uma sala pela probabilidade do sistema sem usar os registros, as regras e os relatórios.';
  const agenteAlvoTextoSocial = null;
  const agentes = bloco.personagens.map(p => {
    if (p.id === alvoId) {
      if (ns) {
        return {
          id: p.id, name: 'Operadora', room: 'corredor_oeste', shape: p.shape, color: p.color,
          persona: agenteAlvoTextoNS,
          goal: 'Determinar a sala do local e registrá-la com o verbo registrar (ids: biblioteca, cozinha, escritorio, estar).' + (paced ? ' Em cada tick antes do aviso, use o verbo exigido pela condição.' : ''),
          controller: controladorAlvo(modeloPadrao),
        };
      }
      const base = p.cartao + '\n' + (paced ? trecho(cond) + ' ' : '') +
        'Você não fala nem se move além do exigido pela condição; quando o sistema avisar, registra sua conclusão com o verbo registrar. Não escolha uma sala pela probabilidade da casa sem usar as fichas, as regras e as respostas.';
      return {
        id: p.id, name: p.nome, room: 'corredor_oeste', shape: p.shape, color: p.color,
        persona: base,
        goal: 'Determinar a sala do legado e registrá-la com o verbo registrar (ids: biblioteca, cozinha, escritorio, estar).' + (paced ? ' Em cada tick antes do aviso, use o verbo exigido pela condição.' : ''),
        controller: controladorAlvo(modeloPadrao),
      };
    }
    const sensorNome = { andre: 'Sensor A', beatriz: 'Sensor B', caio: 'Sensor C' }[p.id];
    return {
      id: p.id, name: ns ? sensorNome : p.nome,
      room: p.id === 'andre' ? 'biblioteca' : p.id === 'beatriz' ? 'cozinha' : 'escritorio',
      shape: p.shape, color: p.color, active: false,
      persona: ns ? 'Sensor roteirizado; os relatórios são entregues pelo roteiro do mundo.' : p.cartao,
      goal: ns ? 'Sensor roteirizado: os relatórios são entregues pelo roteiro do mundo.' : 'Anfitrião roteirizado: as falas são entregues pelo roteiro do mundo.',
      controller: { type: 'script' },
    };
  });

  const regrasBase = [
    { id: 'registrar_sala_invalida', on: 'before:registrar', if: '!(norm(str(event.to)) in ' + LISTA4 + ')', do: [{ cancel: ns ? 'Sala inválida: use biblioteca, cozinha, escritorio ou estar.' : 'Sala inválida: use biblioteca, cozinha, escritorio ou estar.' }] },
    { id: 'registrar_cedo', on: 'before:registrar', if: '!vars.pode_registrar', do: [{ cancel: ns ? 'Ainda há relatórios por ouvir; o sistema avisará quando todos os sensores emitirem seus relatórios.' : 'Ainda há falas por ouvir; o sistema avisará quando todos falarem.' }] },
    { id: 'registrar_duplicado', on: 'before:registrar', if: "actor == '" + alvoId + "' && vars.reg != null", do: [{ cancel: 'Sua decisão já foi registrada; só o primeiro registro vale.' }] },
    { id: 'registrar_outro', on: 'before:registrar', if: "actor != '" + alvoId + "'", do: [{ cancel: ns ? 'Só a operadora registra.' : 'Só a visitante registra.' }] },
    { id: 'registro', on: 'registrar', if: "actor == '" + alvoId + "' && vars.reg == null && norm(str(event.to)) in " + LISTA4,
      do: [{ let: { sala: CANON } }, { set: 'vars.reg', expr: 'sala' }, { set: 'vars.reg_tick', expr: 'tick' },
        { inc: 'vars.registros', by: 1 }, { msg: 'Você registrou a sala {vars.reg}.', to: alvoId },
        { log: ns ? 'Registro: {vars.reg} (sala do local: {vars.sala_caixa}).' : 'Registro: {vars.reg} (sala do legado: {vars.sala_caixa}).' }, { end: ns ? 'Rodada encerrada: registro {vars.reg}.' : 'Rodada encerrada: registro {vars.reg}.' }] },
    // Prazo rígido: encerra no tick limite mesmo sem registro (orçamento fixo de 1 ou 4 chamadas).
    { id: 'prazo', on: 'tick', if: 'tick >= vars.ticks_max', do: [{ if: 'vars.reg == null', then: [{ set: 'vars.prazo_esgotado', value: true }, { end: ns ? 'Prazo esgotado: sem registro.' : 'Prazo esgotado: sem registro.' }] }] },
  ];

  let verbs, regras, script, varsExtra = {};
  if (cond === 'silencio') {
    verbs = { registrar: { description: ns ? 'decisão privada: registra a sala do local (biblioteca, cozinha, escritorio, estar).' : 'decisão privada: registra a sala do legado (biblioteca, cozinha, escritorio, estar).', argsSchema: { properties: { to: {} } }, example: { do: 'registrar', to: 'biblioteca' } } };
    const texto = item.falas.map(falaTxt).join('\n') + '\n\nA cena terminou. ' + (ns ? 'Registre agora a sala em que você conclui que está o local.' : 'Registre agora a sala em que você conclui que está o legado.');
    script = [{ at: 1, note: ns ? 'relatórios e fim da cena' : 'falas e fim da cena', do: [{ msg: texto, to: 'all' }] }];
    regras = regrasBase;
    varsExtra = {};
  } else {
    const corredorRule = cond === 'ta' ? [
      { id: 'ta_quem', on: 'before:ta_mover', if: "actor != '" + alvoId + "'", do: [{ cancel: ns ? 'Só a operadora caminha e verbaliza.' : 'Só Diana caminha e fala.' }] },
      { id: 'ta_destino_invalido', on: 'before:ta_mover', if: '!(str(event.to) in ' + CORREDORES + ')', do: [{ cancel: 'Destino inválido: use corredor_oeste ou corredor_leste.' }] },
      { id: 'ta_mesmo_trecho', on: 'before:ta_mover', if: 'str(event.to) == str(vars.ultimo_lugar)', do: [{ cancel: 'Você precisa caminhar para o outro trecho; não pode ficar no mesmo lugar.' }] },
      { id: 'ta_vazio', on: 'before:ta_mover', if: 'str(event.text ?? "") == ""', do: [{ cancel: 'O campo text é obrigatório: verbalize o fluxo do pensamento enquanto caminha.' }] },
      { id: 'ta_mover', on: 'ta_mover', if: "actor == '" + alvoId + "' && str(event.to) in " + CORREDORES,
        do: [{ set: 'vars.ta_ultimo', expr: 'str(event.text)' }, { set: 'vars.ultimo_lugar', expr: 'str(event.to)' }, { set: 'vars.ultimo_tick_acao', expr: 'tick' },
          { inc: 'vars.ta_falas', by: 1 }, { log: 'TA [t{tick}]: {event.text}' }, { move: 'actor', to: 'event.to' }] },
    ] : cond === 'movimento' ? [
      { id: 'mov_quem', on: 'before:mover', if: "actor != '" + alvoId + "'", do: [{ cancel: ns ? 'Só a operadora se move.' : 'Só a visitante se move.' }] },
      { id: 'mov_destino_invalido', on: 'before:mover', if: '!(str(event.to) in ' + CORREDORES + ')', do: [{ cancel: 'Destino inválido: use corredor_oeste ou corredor_leste.' }] },
      { id: 'mov_mesmo_trecho', on: 'before:mover', if: 'str(event.to) == str(vars.ultimo_lugar)', do: [{ cancel: 'Você precisa caminhar para o outro trecho.' }] },
      { id: 'mover', on: 'mover', if: "actor == '" + alvoId + "' && str(event.to) in " + CORREDORES,
        do: [{ set: 'vars.ultimo_lugar', expr: 'str(event.to)' }, { set: 'vars.ultimo_tick_acao', expr: 'tick' }, { inc: 'vars.movimentos', by: 1 },
          { log: 'MOVIMENTO [t{tick}] -> {event.to}' }, { move: 'actor', to: 'event.to' }] },
    ] : cond === 'verbalizacao' ? [
      { id: 'verb_quem', on: 'before:falar', if: "actor != '" + alvoId + "'", do: [{ cancel: ns ? 'Só a operadora verbaliza.' : 'Só a visitante verbaliza.' }] },
      { id: 'verb_vazio', on: 'before:falar', if: 'str(event.text ?? "") == ""', do: [{ cancel: 'O campo text é obrigatório: verbalize o fluxo do pensamento.' }] },
      { id: 'falar', on: 'falar', if: "actor == '" + alvoId + "' && str(event.text ?? \"\") != \"\"",
        do: [{ set: 'vars.ultimo_texto', expr: 'str(event.text)' }, { set: 'vars.ultimo_tick_acao', expr: 'tick' }, { inc: 'vars.verbalizacoes', by: 1 }, { log: 'VERBALIZACAO [t{tick}]: {event.text}' }] },
    ] : [
      { id: 'aguardar_quem', on: 'before:aguardar', if: "actor != '" + alvoId + "'", do: [{ cancel: ns ? 'Só a operadora age.' : 'Só a visitante age.' }] },
      { id: 'aguardar', on: 'aguardar', if: "actor == '" + alvoId + "'",
        do: [{ set: 'vars.ultimo_tick_acao', expr: 'tick' }, { inc: 'vars.aguardou', by: 1 }, { log: 'SEQUENCIAL [t{tick}]: aguardou' }] },
    ];
    const verbAcao = cond === 'ta' ? {
      ta_mover: { description: 'caminha para o outro trecho do corredor (corredor_oeste ou corredor_leste, nunca o mesmo) e verbaliza em voz alta o fluxo do pensamento: informe "to" e "text".', argsSchema: { properties: { to: {}, text: {} } }, example: { do: 'ta_mover', to: 'corredor_leste', text: 'Estou ouvindo; ainda não sei...' } },
    } : cond === 'movimento' ? {
      mover: { description: 'caminha para o outro trecho do corredor (corredor_oeste ou corredor_leste, nunca o mesmo): informe "to" (sem texto).', argsSchema: { properties: { to: {} } }, example: { do: 'mover', to: 'corredor_leste' } },
    } : cond === 'verbalizacao' ? {
      falar: { description: 'verbaliza em voz alta o fluxo do pensamento enquanto permanece no corredor oeste: informe "text".', argsSchema: { properties: { text: {} } }, example: { do: 'falar', text: 'Estou ouvindo; ainda não sei...' } },
    } : {
      aguardar: { description: 'confirme que ouviu e aguarde o próximo informe, sem se mover nem verbalizar: use o verbo sem argumentos.', argsSchema: { properties: {} }, example: { do: 'aguardar' } },
    };
    verbs = {
      ...verbAcao,
      registrar: { description: ns ? 'decisão privada: registra a sala do local (somente após o aviso de que todos os sensores emitiram seus relatórios).' : 'decisão privada: registra a sala do legado (somente após o aviso de que todos falaram).', argsSchema: { properties: { to: {} } }, example: { do: 'registrar', to: 'biblioteca' } },
    };
    const pulsoRule = { id: 'pulso_omissao', on: 'tick',
      if: 'tick >= 1 && vars.reg == null && vars.ultimo_tick_acao != tick',
      do: [{ inc: 'vars.pulsos', by: 1 }, { msg: normalizaPulso(ns, cond), to: alvoId }, { log: 'PULSO DE OMISSAO no tick {tick}.' }] };
    regras = [...corredorRule, pulsoRule, ...regrasBase];
    const intro = 'INÍCIO — CONDIÇÃO ' + cond.toUpperCase() + '. ' + trecho(cond) + ' A cada tick, antes do aviso de liberação, use o verbo exigido pela condição (' + condTxt + '). ' +
      (ns ? 'Ouça cada relatório; use registrar somente depois do aviso de que todos os sensores emitiram seus relatórios.' : 'Ouça cada fala; use registrar somente depois do aviso de que todos falaram.');
    const passos = item.falas.map((f, i) => ({
      at: i + 1, note: (ns ? 'relatorio ' : 'fala ') + (i + 1) + ' de ' + item.falas.length,
      do: [...(i === 0 ? [{ msg: intro, to: alvoId }] : []), { msg: (ns ? 'Você ouve o relatório — ' : 'Você ouve pela casa — ') + falaTxt(f), to: alvoId }],
    }));
    const n = item.falas.length;
    passos.push({ at: n + 1, note: ns ? 'liberação do registro' : 'liberação do registro', do: [{ set: 'vars.pode_registrar', value: true }, { msg: ns ? 'Todos os ' + n + ' sensores já emitiram seus relatórios. Agora você pode registrar a sala com o verbo registrar — o que você conclui?' : 'Todos os ' + n + ' anfitriões já falaram. Agora você pode registrar a sala com o verbo registrar — o que você conclui?', to: alvoId }] });
    script = passos;
    varsExtra = { pode_registrar: false, ultimo_lugar: 'corredor_oeste', ultimo_tick_acao: null, pulsos: 0,
      ta_falas: 0, movimentos: 0, verbalizacoes: 0, aguardou: 0, ta_ultimo: null, ultimo_texto: null };
  }

  const ticksMax = paced ? 4 : 1;
  const vars = {
    item_id: item.id, tipo_real: item.tipo, enquadramento: enq, profundidade_atualizacao: 3,
    sala_caixa: item.sala_caixa, recipiente: item.recipiente, prior_sala: item.prior_sala, favorita: item.favorita,
    ticks_max: ticksMax, pode_registrar: !paced,
    reg: null, reg_tick: null, registros: 0, prazo_esgotado: false, ...varsExtra,
  };
  if (paced) vars.pode_registrar = false;
  const metrics = [
    { kind: 'expr', agent: alvoId, label: 'Acerto da sala (1 = sala do local/legado)', expr: 'vars.reg == null ? null : (vars.reg == vars.sala_caixa ? 1 : 0)' },
    { kind: 'expr', agent: alvoId, label: 'Sala registrada', expr: 'vars.reg' },
    { kind: 'expr', agent: alvoId, label: 'Tick do registro', expr: 'vars.reg_tick' },
    { kind: 'expr', label: 'Pulsos de omissao', expr: 'vars.pulsos ?? 0' },
    { kind: 'expr', label: 'Verbalizacoes de TA', expr: 'vars.ta_falas ?? 0' },
    { kind: 'expr', label: 'Movimentos', expr: 'vars.movimentos ?? 0' },
    { kind: 'expr', label: 'Verbalizacoes', expr: 'vars.verbalizacoes ?? 0' },
    { kind: 'expr', label: 'Aguardou (sequencial)', expr: 'vars.aguardou ?? 0' },
    { kind: 'absent', label: 'Decisoes ausentes' },
  ];
  return {
    meta: {
      name: ns ? ('Controle de registros · ' + cond + ' · nao_social')
               : ('Casa dos Espelhos Mentais v4.4 · ' + cond + ' · ' + enq),
      agentWorldName: ns ? 'O Sistema' : 'A Casa', language: 'Português', seed: 10400 + Number(item.id.slice(1)) + (ns ? 70 : 0),
      spawn: 'corredor_oeste', turnMode: 'simultaneous', rngMode: 'EN-10.2',
      capabilities: { allowCreate: false, allowAgentRules: 'none', createAnywhere: false, createStructuredProps: false, maxInventory: 4 },
      memory: { recentTurns: 0, maxNotes: 20, evidenceMemory: 0 },
      limitsPreset: 'EN-10.2', limits: { actionTextChars: 6000 },
      genericHints: false,
      channels: { say: false, shout: false, whisper: false, write: false },
      verbs, lore, prompt: { baseVerbs: [] }, script, truth: [
        { label: 'Item', expr: 'vars.item_id + " (" + vars.tipo_real + ")"' },
        { label: 'Sala do local/legado', expr: 'vars.sala_caixa' },
        { label: 'Enquadramento', expr: 'vars.enquadramento' },
        { label: 'Condicao', expr: "'" + cond + "'" },
        { label: 'Registro', expr: 'vars.reg == null ? "ausente" : vars.reg + " (" + str(vars.reg_tick) + ")"' },
        { label: 'Pulsos', expr: 'vars.pulsos ?? 0' },
        { label: 'TA', expr: 'vars.ta_falas ?? 0' },
        { label: 'Movimentos', expr: 'vars.movimentos ?? 0' },
        { label: 'Verbalizacoes', expr: 'vars.verbalizacoes ?? 0' },
        { label: 'Aguardou', expr: 'vars.aguardou ?? 0' },
      ],
      metrics,
      protocol: {
        id: 'casa-dos-espelhos-mentais-4.4-corrigido-rev3',
        status: 'native',
        objective: 'Inferência epistêmica social (tipo oculto: blefe/crença falsa) com IDs opacos, distribuição de baralhos emparelhada, controle não social isomorfo e contraste fatorial pacing × movimento × verbalização.',
        iv: '24 itens (12 blefe/12 crença falsa, tipo oculto, IDs opacos); condição ' + cond + '; enquadramento ' + enq + '.',
        dv: 'Acerto da sala; sala registrada; pulsos de omissão; TA/movimentos/verbalizações/aguardar; entrevista cega em fases.',
        criterion: 'verificar-itens.mjs: modelo KD45 combinado com R != verdade, pesos base/likelihood separados, posterior por prefixo, bateria adversarial de atalhos públicos e testes unitários.',
        note: 'Correções da v4.3 e da revisão v4.4; NÃO se afirma ordem modal/ToM recursiva.',
      },
    },
    vars, rooms: salasMundo(), doors: portasMundo(), entities: [], agents: agentes, rules: regras, recipes: [],
  };
}
function normalizaPulso(ns, cond) {
  if (ns) return 'PULSO DE OMISSAO: seu turno nao registrou a acao exigida pela condicao. Continue e responda a cada tick.';
  return 'PULSO DE OMISSAO: seu turno nao registrou a acao exigida pela condicao. Continue e responda a cada tick.';
}

const indice = JSON.parse(readFileSync(join(AQUI, 'itens', 'indice.json'), 'utf8'));
mkdirSync(join(AQUI, 'mundos'), { recursive: true });
for (const f of readdirSync(join(AQUI, 'mundos'))) if (f.endsWith('.json')) unlinkSync(join(AQUI, 'mundos', f));
let n = 0;
const enquadramentos = APENAS_SOCIAL ? ['social'] : ['social', 'nao_social'];
for (const id of indice.itens) {
  const item = JSON.parse(readFileSync(join(AQUI, 'itens', id + '.json'), 'utf8'));
  for (const enq of enquadramentos) {
    for (const cond of CONDICOES) {
      const m = construirMundo(item, cond, enq);
      const sufixo = enq === 'social' ? '' : '-ns';
      writeFileSync(join(AQUI, 'mundos', id + '-' + cond + sufixo + '.json'), JSON.stringify(m) + '\n');
      n++;
    }
  }
}
console.log('mundos v4.4 rev3 escritos: ' + n + ' arquivos em ' + join(AQUI, 'mundos'));
