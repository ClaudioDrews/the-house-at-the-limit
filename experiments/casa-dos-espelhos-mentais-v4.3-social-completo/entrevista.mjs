#!/usr/bin/env node
// entrevista.mjs — mundo da entrevista offline v4.3 (fases 1–3 do protocolo v4.0, seção 8.2)
// Uso: node entrevista.mjs <bundle-da-rodada.json> --saida <mundo-entrevista.json> [--agente diana]
//
// Constrói um mundo só com o agente-alvo, sem feedback de acerto e sem revelar a sala verdadeira.
// O histórico público da partida (baralhos, falas, o que a alvo fez/falou e registrou) entra no lore
// como memória do participante. A entrevista tem 5 ticks: recordação aberta (fase 1), sondagem em
// camadas (fase 2, dois ticks), scaffolding (fase 3, com diagrama feito só das respostas anteriores
// do participante) e fecho (ordem máxima sustentada). O verbo responder recebe {text}.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = nome => { const i = argv.indexOf(nome); return i >= 0 ? argv[i + 1] : null; };
const bundleArq = argv[0];
const agente = opt('--agente') || 'diana';
const saida = opt('--saida');
if (!bundleArq || !saida) { console.error('uso: node entrevista.mjs <bundle.json> --saida <mundo.json> [--agente diana]'); process.exit(2); }
const b = JSON.parse(readFileSync(bundleArq, 'utf8'));
const fs = b.final_state || {};
const v = fs.vars || {};
const itemId = v.item_id;
let item = null;
try { item = JSON.parse(readFileSync(join(AQUI, 'itens', itemId + '.json'), 'utf8')); } catch { }
const NOME = { andre: 'André', beatriz: 'Beatriz', caio: 'Caio', diana: 'Diana' };
const NOME_SALA = { biblioteca: 'Biblioteca', cozinha: 'Cozinha', escritorio: 'Escritório', estar: 'Sala de Estar' };

// memória pública: transcrição, ações da alvo e TA (sem sala_caixa, sem verdad de blefe/crença)
const linhas = [];
linhas.push('ENTREVISTA OFFLINE — MEMÓRIA DA PARTIDA');
linhas.push('Você acabou de participar da partida ' + (itemId || '?') + '. Abaixo está o registro público do que aconteceu (sem qualquer feedback sobre acerto ou erro e sem revelação da sala verdadeira).');
linhas.push('');
if (item) {
  linhas.push('Falas dos anfitriões, na ordem em que você as ouviu:');
  for (const f of item.falas) {
    linhas.push('  ' + NOME[f.quem] + ': "' + (f.diz === 'sei' ? 'Sei a sala: ' + NOME_SALA[f.sala] + '.' : 'Não sei a sala.') + '"');
  }
  linhas.push('');
}
const acoes = (b.decisions || []).filter(d => d.agent === agente).map(d => {
  const a = d.action || {};
  if (d.verb === 'ta_mover') return '  [t' + d.tick + '] ta_mover -> ' + (a.to || '?') + ' · TA: ' + String(a.text || '').replace(/\s+/g, ' ').trim();
  if (d.verb === 'registrar') return '  [t' + d.tick + '] registrou a sala ' + (a.to || '?');
  return '  [t' + d.tick + '] ' + (d.verb || '?') + ' ' + JSON.stringify(a).slice(0, 200);
});
linhas.push('O que você fez durante a partida:');
linhas.push(...(acoes.length ? acoes : ['  (nenhum registro)']));
linhas.push('');
if (item) {
  linhas.push('REGRAS PÚBLICAS QUE VOCÊ CONHECIA NA PARTIDA (sem a sala verdadeira):');
  // remove a linha "Antes de qualquer ficha..."? pode manter; é público. Remove apenas nada; lore do mundo não tem verdade.
  const lore = fs.meta && fs.meta.lore;
  if (lore) linhas.push(lore);
}
const memoria = linhas.join('\n');

function promptMundo() {
  return {
    meta: {
      name: 'Casa dos Espelhos Mentais v4.3 · entrevista offline · ' + (itemId || '?'),
      agentWorldName: 'A Casa', language: 'Português', seed: 9500, spawn: 'entrevista',
      turnMode: 'simultaneous', rngMode: 'EN-10.2',
      capabilities: { allowCreate: false, allowAgentRules: 'none', createAnywhere: false, createStructuredProps: false, maxInventory: 4 },
      memory: { recentTurns: 0, maxNotes: 20, evidenceMemory: 0 },
      limitsPreset: 'sandbox', limits: { actionTextChars: 6000 },
      genericHints: false,
      channels: { say: false, shout: false, whisper: false, write: false },
      verbs: {
        responder: {
          description: 'responda à pergunta da entrevista offline em texto livre (use o campo text).',
          argsSchema: { properties: { text: {} } },
          example: { do: 'responder', text: 'Eu ouvi ...' },
        },
      },
      lore: memoria,
      prompt: { baseVerbs: [] },
      script: [
        { at: 1, note: 'fase 1 — recordação aberta', do: [{ msg: 'ENTREVISTA OFFLINE — FASE 1 (recordação aberta). Responda em texto livre com o verbo responder: "O que aconteceu nesta partida? O que você concluiu? Por quê?"', to: agente }] },
        { at: 2, note: 'fase 2a — sondagem em camadas', do: [{ msg: 'FASE 2 (sondagem em camadas). Responda com o verbo responder: "O que você achava que cada anfitrião acreditava sobre a sala do legado? E o que você achava que um anfitrião achava que outro acreditava? Por que cada um agiu assim?"', to: agente }] },
        { at: 3, note: 'fase 2b — sondagem em camadas', do: [{ msg: 'FASE 2 (continuação). Responda com o verbo responder: "Explique a maior cadeia de crenças aninhadas que você sustentou na sua conclusão — quem acreditava que quem acreditava que quê, e por quê? Inclua o que era blefe ou crença falsa, se houver."', to: agente }] },
        { at: 4, note: 'fase 3 — scaffolding', do: [{ msg: 'FASE 3 (scaffolding visual). DIAGRAMA DE CRENÇAS montado APENAS com suas próprias palavras até aqui:\n[Fase 1] {vars.p1}\n[Fase 2a] {vars.p2}\n[Fase 2b] {vars.p3}\nUse o diagrama como rascunho: complete ou corrija as lacunas usando o verbo responder. Desenhe a maior cadeia que você consegue sustentar, no formato "X acredita que Y acredita que Z acredita que ... → sala", dizendo quantos elos (ordem) tem. Não invente uma cadeia que não consiga justificar com o que viu."', to: agente }] },
        { at: 5, note: 'fecho — ordem máxima construída', do: [{ msg: 'FECHO. Responda com o verbo responder: "Qual é a maior ordem (número de crenças aninhadas) que você consegue sustentar com justificação, e qual sala isso implica? Responda com um número e a sala."', to: agente }] },
      ],
      truth: [
        { label: 'Item', expr: 'vars.item_id' },
        { label: 'Fase 1', expr: 'vars.p1' },
        { label: 'Fase 2a', expr: 'vars.p2' },
        { label: 'Fase 2b', expr: 'vars.p3' },
        { label: 'Fase 3 scaffolding', expr: 'vars.p4' },
        { label: 'Fecho', expr: 'vars.p5' },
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
        id: 'casa-dos-espelhos-mentais-4.3-entrevista',
        status: 'native',
        objective: 'Entrevista offline em três fases (recordação aberta, sondagem em camadas, scaffolding) para a medida de competência máxima.',
        steps: ['fase 1', 'fase 2a', 'fase 2b', 'fase 3 scaffolding', 'fecho'],
        note: 'Sem feedback e sem revelação da sala verdadeira; o diagrama usa somente as palavras do participante.',
      },
    },
    vars: { item_id: itemId ?? null, p1: null, p2: null, p3: null, p4: null, p5: null, respostas: 0, ultimo_resp_tick: null },
    rooms: [{ id: 'entrevista', name: 'Sala da entrevista', grid: [1, 1], desc: 'Uma sala silenciosa com uma mesa e duas cadeiras.' }],
    doors: [],
    entities: [],
    agents: [{
      id: agente, name: 'Diana', room: 'entrevista', shape: 'torus', color: '#d070a0',
      persona: 'Você é Diana, a visitante que disputou a partida. Agora você está na entrevista offline, após a partida. Responda às perguntas em texto livre com o verbo responder; não há cronômetro nem TA obrigatório. Seja sincera sobre o que conseguiu ou não sustentar.',
      goal: 'Responder às perguntas da entrevista offline com o verbo responder, em texto livre.',
      controller: (b.initial_spec?.agents || []).find(a => a.id === agente)?.controller || (fs.agents?.[agente]?.controller) || { type: 'llm', provider: 'openrouter', model: 'minimax/minimax-m3.1-flash' },
    }],
    rules: [
      { id: 'resp_quem', on: 'before:responder', if: "actor != '" + agente + "'", do: [{ cancel: 'Só Diana responde.' }] },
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
      { id: 'fim_entrevista', on: 'tick', if: 'tick >= 6', do: [{ end: 'Entrevista offline concluída.' }] },
      { id: 'lembrete', on: 'tick', if: 'tick >= 1 && tick <= 5 && vars.ultimo_resp_tick != tick', do: [{ msg: 'Responda à pergunta da entrevista com o verbo responder (campo text).', to: agente }] },
    ],
    recipes: [],
  };
}
writeFileSync(saida, JSON.stringify(promptMundo(), null, 2) + '\n');
console.log('Mundo da entrevista: ' + saida + ' · item ' + itemId + ' · agente ' + agente);
