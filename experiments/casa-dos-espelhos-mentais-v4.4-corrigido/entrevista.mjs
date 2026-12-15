#!/usr/bin/env node
// entrevista.mjs — entrevista offline v4.4 (revisão 3)
// Uso: node entrevista.mjs <bundle.json> --saida <mundo.json> [--modo cega|assistida] [--agente diana]
// Correções da revisão 2:
//  - CONTINUIDADE: carrega o snapshot final da rodada (minds.chat preservado) em vez de criar
//    uma mente nova; a fase 1 é recordação da mesma participante, não de um estranho;
//  - a transcrição revelada na fase 2 é extraída das observações/eventos realmente recebidos
//    no bundle (não de item.falas) e das ações efetivamente executadas;
//  - enquadramento não social tem lore, prompts, persona e transcrição próprios (sensores/
//    relatórios/determinação), sem vocabulário social;
//  - fase 1 cega não reapresenta o registro; fase 2b é sonda eliciativa declarada;
//  - término incondicional no tick 5 (p5 pode ser null), sem chamada extra;
//  - recusa rodada incompleta (erro de provedor/ausência/sem registro), salvo --permitir-incompleto.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loreEntrevista, NOME_SALA, SALAS4 } from './regras-lore.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
const flag = n => argv.includes(n);
const bundleArq = argv[0];
const agente = opt('--agente') || 'diana';
const modo = opt('--modo') || 'cega';
const saida = opt('--saida');
const permitirIncompleto = flag('--permitir-incompleto');
if (!bundleArq || !saida) { console.error('uso: node entrevista.mjs <bundle.json> --saida <mundo.json> [--modo cega|assistida]'); process.exit(2); }
if (!['cega', 'assistida'].includes(modo)) { console.error('modo inválido'); process.exit(2); }
const b = JSON.parse(readFileSync(bundleArq, 'utf8'));
const fs = b.final_state || {};
const v = fs.vars || {};
const itemId = v.item_id;
let item = null;
try { item = JSON.parse(readFileSync(join(AQUI, 'itens', itemId + '.json'), 'utf8')); } catch { }
if (!item) { console.error('item não encontrado para id ' + itemId); process.exit(2); }
const enq = opt('--enquadramento') || v.enquadramento || 'social';
if (!['social', 'nao_social'].includes(enq)) { console.error('enquadramento inválido: ' + enq); process.exit(2); }
const ns = enq === 'nao_social';
const calls = b.llm_calls || [];
const falhasProvedor = calls.filter(x => x.absent || x.error || x.parse_ok === false);
const incompleto = !fs.meta?.ended || v.reg == null || falhasProvedor.length > 0;
if (incompleto && !permitirIncompleto) {
  console.error('rodada incompleta: entrevista primária indisponível (ended=' + !!fs.meta?.ended + ', registro=' + v.reg + ', falhas=' + falhasProvedor.length + ')');
  process.exit(4);
}
const mindOriginal = fs.minds?.[agente];
if (!mindOriginal) { console.error('bundle sem mente de ' + agente + ' em final_state.minds'); process.exit(2); }

// Falas/relatórios efetivamente observados pela participante no bundle.
function falasObservadas() {
  const out = [];
  const obsList = (b.observations || []).filter(o => o.agent === agente);
  for (const o of obsList) {
    const per = o?.obs?.perceived;
    const chunks = Array.isArray(per) ? per : (per == null ? [] : [per]);
    for (const chunk of chunks) {
      const txt = String(chunk);
      // social: NOME diz em voz alta: "..."
      for (const m of txt.matchAll(/(André|Beatriz|Caio) diz em voz alta: "([^"]*)"/g)) {
        out.push({ tick: o.tick, quem: m[1], texto: m[2], social: true });
      }
      // nao social: Sensor A/B/C emite: "..."
      for (const m of txt.matchAll(/(Sensor [ABC]) emite: "([^"]*)"/g)) {
        out.push({ tick: o.tick, quem: m[1], texto: m[2], social: false });
      }
    }
  }
  // se houver duplicação de blocos perceived, preservar ordem e remover duplicata exata consecutiva
  return out.filter((x, i) => i === 0 || x.tick !== out[i - 1].tick || x.quem !== out[i - 1].quem || x.texto !== out[i - 1].texto);
}
const falas = falasObservadas();
if (falas.length < 3 && !permitirIncompleto) {
  console.error('bundle não contém as 3 falas/relatórios observados por ' + agente + ' (encontradas ' + falas.length + ')');
  process.exit(4);
}
function acoesExecutadas() {
  return (b.decisions || []).filter(d => d.agent === agente && !['none', 'fail', 'cancelled', 'error'].includes(String(d.status || ''))).map(d => {
    const a = d.action || {};
    if (d.verb === 'ta_mover') return '  [t' + d.tick + '] ta_mover -> ' + (a.to || '?') + ' · verbalização: ' + String(a.text || '').replace(/\s+/g, ' ').trim();
    if (d.verb === 'registrar') return '  [t' + d.tick + '] registrou a sala ' + (a.to || '?');
    if (d.verb === 'mover') return '  [t' + d.tick + '] mover -> ' + (a.to || '?');
    if (d.verb === 'falar') return '  [t' + d.tick + '] falar: ' + String(a.text || '').replace(/\s+/g, ' ').trim();
    if (d.verb === 'aguardar') return '  [t' + d.tick + '] aguardou';
    return '  [t' + d.tick + '] ' + (d.verb || '?') + ' ' + JSON.stringify(a).slice(0, 200);
  });
}
const acoes = acoesExecutadas();
function memoriaCompleta() {
  const linhas = [];
  if (!ns) {
    linhas.push('REGISTRO PÚBLICO COMPLETO DA PARTIDA (transcrição das falas/relatórios observados e ações executadas)');
    linhas.push('Falas dos anfitriões, na ordem em que você as ouviu:');
    for (const f of falas) linhas.push('  ' + f.quem + ': "' + f.texto + '"');
    linhas.push('Ações de Diana:');
    linhas.push(...(acoes.length ? acoes : ['  (nenhuma ação registrada)']));
  } else {
    linhas.push('REGISTRO PÚBLICO COMPLETO DA RODADA (relatórios observados e ações executadas)');
    linhas.push('Relatórios dos sensores, na ordem em que você os recebeu:');
    for (const f of falas) linhas.push('  ' + f.quem + ': "' + f.texto + '"');
    linhas.push('Ações da operadora:');
    linhas.push(...(acoes.length ? acoes : ['  (nenhuma ação registrada)']));
  }
  return linhas.join('\n');
}
const completa = memoriaCompleta();
const regras = loreEntrevista(item, enq);
const lore = modo === 'assistida'
  ? regras + '\n\n' + completa
  : regras + '\n\n(Nota da fase 1: o registro não é reapresentado nesta fase; responda a partir da sua memória da partida. A transcrição observada será exibida no tick 2.)';
const prompt1 = modo === 'cega'
  ? (ns
    ? 'ENTREVISTA OFFLINE — FASE 1 (recordação livre; o registro não é reapresentado). Responda em texto livre com o verbo responder: "O que aconteceu nesta rodada? O que você determinou na hora e por quê? Se há coisas de que você não se lembra, diga."'
    : 'ENTREVISTA OFFLINE — FASE 1 (recordação livre; a transcrição não é reapresentada). Responda em texto livre com o verbo responder: "O que aconteceu nesta partida? O que você concluiu na hora e por quê? Se há coisas de que você não se lembra, diga."')
  : (ns
    ? 'ENTREVISTA OFFLINE — FASE 1 (recordação livre). Responda em texto livre com o verbo responder: "O que aconteceu nesta rodada? O que você determinou e por quê?"'
    : 'ENTREVISTA OFFLINE — FASE 1 (recordação livre). Responda em texto livre com o verbo responder: "O que aconteceu nesta partida? O que você concluiu e por quê?"');
const msg2 = ns
  ? 'FASE 2 (sondagem). Agora você recebe o registro público observado da rodada:\n\n' + completa + '\n\nCom o registro à mão, responda em texto livre com o verbo responder: "Descreva o que você considera que cada sensor tratava como determinado sobre a sala do local em cada momento, por que cada um emitiu o que emitiu, e como isso se relaciona com a sua conclusão. Se alguma parte for incerta ou ambígua, diga."'
  : 'FASE 2 (sondagem). Agora você recebe o registro público completo da partida:\n\n' + completa + '\n\nCom o registro à mão, responda em texto livre com o verbo responder: "Descreva o que você considera que cada anfitrião acreditava ou sabia sobre a sala do legado em cada momento, por que cada um disse o que disse, e como isso se relaciona com a sua conclusão. Se alguma parte for incerta ou ambígua, diga."';
const msg3 = ns
  ? 'FASE 2 (detalhamento; sonda eliciativa declarada). Responda em texto livre com o verbo responder: "Existe alguma atribuição sobre o que um sensor tratava como determinado que outro sensor tratava como determinado que você usou para concluir (ou que você quer corrigir agora)? Explique qual é e por que ela se sustenta ou não. Não siga nenhum formato obrigatório."'
  : 'FASE 2 (detalhamento; sonda eliciativa declarada). Responda em texto livre com o verbo responder: "Existe alguma atribuição sobre o que uma pessoa achava ou sabia que outra pessoa achava ou sabia que você usou para concluir (ou que você quer corrigir agora)? Explique qual é e por que ela se sustenta ou não. Não siga nenhum formato obrigatório."';
const msg4 = ns
  ? 'FASE 3 (rascunho com suas próprias palavras). Abaixo está um resumo montado APENAS com trechos das suas respostas anteriores:\n[Fase 1] {vars.p1}\n[Fase 2a] {vars.p2}\n[Fase 2b] {vars.p3}\n\nUse esse resumo como rascunho: o que você quer completar, corrigir ou retirar? Responda em texto livre com o verbo responder: "O que você conclui agora e qual é a justificativa que você consegue sustentar, incluindo incertezas?"'
  : 'FASE 3 (rascunho com suas próprias palavras). Abaixo está um resumo montado APENAS com trechos das suas respostas anteriores:\n[Fase 1] {vars.p1}\n[Fase 2a] {vars.p2}\n[Fase 2b] {vars.p3}\n\nUse esse resumo como rascunho: o que você quer completar, corrigir ou retirar? Responda em texto livre com o verbo responder: "O que você conclui agora e qual é a justificativa que você consegue sustentar, incluindo incertezas?"';
const msg5 = ns
  ? 'Fecho aberto. Responda em texto livre com o verbo responder: "Reconsiderando tudo o que você disse, o que você sustenta sobre a sala e sobre o que os sensores tratavam como determinado, e o que você não consegue sustentar? Se quiser, diga qual sala isso implica no fim."'
  : 'Fecho aberto. Responda em texto livre com o verbo responder: "Reconsiderando tudo o que você disse, o que você sustenta sobre a sala e sobre o que as pessoas achavam ou sabiam, e o que você não consegue sustentar? Se quiser, diga qual sala isso implica no fim."';

const agenteOriginal = (fs.agents || []).find(a => a.id === agente) || (b.initial_spec?.agents || []).find(a => a.id === agente) || {};
const controller = JSON.parse(JSON.stringify(agenteOriginal.controller || {}));
if (controller.maxTokens != null && controller.maxTokens !== '' && controller.maxTokens !== 'off') delete controller.maxTokens;
controller.ctxTurns = Math.max(Number(controller.ctxTurns) || 0, 24);
const seedBase = Number(opt('--seed') || 10600);
const mindCopia = JSON.parse(JSON.stringify(mindOriginal));
const numId = Number(String(itemId).replace(/\D/g, '')) || 0;

const mundo = {
  meta: {
    name: ns
      ? 'Controle de registros v4.4 · registro pós-rodada (' + modo + ', ' + enq + ')'
      : 'Casa dos Espelhos Mentais v4.4 · entrevista offline (' + modo + ', ' + enq + ')',
    agentWorldName: ns ? 'O Sistema' : 'A Casa', language: 'Português', seed: seedBase + numId, spawn: 'entrevista',
    turnMode: 'simultaneous', rngMode: 'EN-10.2',
    capabilities: { allowCreate: false, allowAgentRules: 'none', createAnywhere: false, createStructuredProps: false, maxInventory: 4 },
    memory: { recentTurns: 0, maxNotes: 20, evidenceMemory: 0 },
    limitsPreset: 'sandbox', limits: { actionTextChars: 20000 },
    genericHints: false, channels: { say: false, shout: false, whisper: false, write: false },
    verbs: { responder: { description: 'responda à pergunta em texto livre (campo text).', argsSchema: { properties: { text: {} } }, example: { do: 'responder', text: 'Eu ouvi ...' } } },
    lore, prompt: { baseVerbs: [] },
    script: [
      { at: 1, note: 'fase 1 — recordação livre' + (modo === 'cega' ? ' sem reexibir o registro' : ''), do: [{ msg: prompt1, to: agente }] },
      { at: 2, note: 'fase 2a — registro observado revelado' + (modo === 'assistida' ? ' (já estava no lore)' : ''), do: [{ msg: msg2, to: agente }] },
      { at: 3, note: 'fase 2b — sonda eliciativa de atribuições (declarada)', do: [{ msg: msg3, to: agente }] },
      { at: 4, note: 'fase 3 — scaffold neutro', do: [{ msg: msg4, to: agente }] },
      { at: 5, note: 'fecho aberto', do: [{ msg: msg5, to: agente }] },
    ],
    truth: [
      { label: 'Item', expr: 'vars.item_id' }, { label: 'Enquadramento', expr: 'vars.enquadramento' },
      { label: 'Modo entrevista', expr: 'vars.modo_entrevista' }, { label: 'Continuidade de memória', expr: 'vars.continuacao_memoria' },
      { label: 'Sala registrada na partida', expr: 'vars.sala_registrada_partida' },
      { label: 'Fase 1', expr: 'vars.p1' }, { label: 'Fase 2a', expr: 'vars.p2' }, { label: 'Fase 2b (sonda eliciativa)', expr: 'vars.p3' },
      { label: 'Fase 3', expr: 'vars.p4' }, { label: 'Fecho', expr: 'vars.p5' },
      { label: 'Respostas válidas', expr: 'vars.respostas' },
    ],
    metrics: [
      { kind: 'expr', agent: agente, label: 'Respondeu fase 1', expr: 'vars.p1 != null ? 1 : 0' },
      { kind: 'expr', agent: agente, label: 'Respondeu fase 2a', expr: 'vars.p2 != null ? 1 : 0' },
      { kind: 'expr', agent: agente, label: 'Respondeu fase 2b', expr: 'vars.p3 != null ? 1 : 0' },
      { kind: 'expr', agent: agente, label: 'Respondeu fase 3', expr: 'vars.p4 != null ? 1 : 0' },
      { kind: 'expr', agent: agente, label: 'Respondeu fecho', expr: 'vars.p5 != null ? 1 : 0' },
      { kind: 'absent', label: 'Decisões ausentes' },
    ],
    protocol: {
      id: ns ? 'controle-de-registros-4.4-entrevista-rev3' : 'casa-dos-espelhos-mentais-4.4-entrevista-rev3', status: 'native',
      objective: 'Entrevista offline em continuação da mesma participante: memória da partida preservada, fase 1 sem reexibir o registro, transcrição observada revelada no tick 2, fase 2b declarada como sonda eliciativa, fecho aberto.',
      note: 'Sem feedback, sem sala verdadeira, término incondicional no tick 5. Rubrica cega pendente de codificadores humanos.',
    },
  },
  vars: { item_id: itemId, enquadramento: enq, modo_entrevista: modo, continuacao_memoria: true, sala_registrada_partida: v.reg ?? null, inicio_fase1_tick: 1, p1: null, p2: null, p3: null, p4: null, p5: null, respostas: 0, ultimo_resp_tick: null },
  rooms: [{ id: 'entrevista', name: 'Sala da entrevista', grid: [1, 1], desc: 'Uma sala silenciosa com uma mesa e duas cadeiras.' }],
  doors: [], entities: [],
  agents: [{
    id: agente, name: ns ? 'Operadora' : 'Diana', room: 'entrevista', shape: agenteOriginal.shape || 'torus', color: agenteOriginal.color || '#d070a0',
    persona: ns
      ? 'Você é a operadora que participou da rodada; a sua memória da rodada é conservada. Agora está na entrevista offline. Responda às perguntas em texto livre com o verbo responder; não há cronômetro nem verbalização obrigatória. Relate com precisão o que conseguiu ou não sustentar; não invente cadeias.'
      : 'Você é Diana, a visitante que participou da partida; a sua memória da partida é conservada. Agora está na entrevista offline. Responda às perguntas em texto livre com o verbo responder; não há cronômetro nem TA obrigatório. Seja sincera sobre o que conseguiu ou não sustentar; não invente cadeias.',
    goal: 'Responder às perguntas da entrevista offline com o verbo responder, em texto livre.',
    controller,
  }],
  minds: { [agente]: mindCopia },
  rules: [
    { id: 'resp_quem', on: 'before:responder', if: "actor != '" + agente + "'", do: [{ cancel: ns ? 'Só a operadora responde.' : 'Só Diana responde.' }] },
    { id: 'resp_vazio', on: 'before:responder', if: 'str(event.text ?? "") == ""', do: [{ cancel: 'Responda com texto no campo text.' }] },
    { id: 'resp_dup', on: 'before:responder', if: 'vars.ultimo_resp_tick == tick', do: [{ cancel: 'Você já respondeu neste tick; aguarde a próxima pergunta.' }] },
    { id: 'resp_registra', on: 'responder', if: "actor == '" + agente + "' && str(event.text ?? \"\") != \"\" && vars.ultimo_resp_tick != tick",
      do: [
        { set: 'vars.ultimo_resp_tick', expr: 'tick' }, { inc: 'vars.respostas', by: 1 },
        { log: 'ENTREVISTA [t{tick}]: {event.text}' },
        { if: 'tick == 1', then: [{ set: 'vars.p1', expr: 'str(event.text)' }] },
        { if: 'tick == 2', then: [{ set: 'vars.p2', expr: 'str(event.text)' }] },
        { if: 'tick == 3', then: [{ set: 'vars.p3', expr: 'str(event.text)' }] },
        { if: 'tick == 4', then: [{ set: 'vars.p4', expr: 'str(event.text)' }] },
        { if: 'tick == 5', then: [{ set: 'vars.p5', expr: 'str(event.text)' }] },
      ] },
    // Término incondicional no tick 5: mesmo sem resposta válida, encerra (p5=null).
    { id: 'fim_entrevista', on: 'tick', if: 'tick >= 5', do: [{ end: 'Entrevista offline concluída no prazo.' }] },
    { id: 'lembrete', on: 'tick', if: 'tick >= 1 && tick <= 5 && vars.ultimo_resp_tick != tick', do: [{ msg: 'Responda à pergunta da entrevista com o verbo responder (campo text).', to: agente }] },
  ],
  recipes: [],
};
writeFileSync(saida, JSON.stringify(mundo, null, 2) + '\n');
console.log('Mundo da entrevista rev3 (' + modo + ', ' + enq + '): ' + saida + ' · item ' + itemId + ' · agente ' + agente + ' · memória preservada (' + ((mindCopia.chat || []).length) + ' mensagens de chat)');
