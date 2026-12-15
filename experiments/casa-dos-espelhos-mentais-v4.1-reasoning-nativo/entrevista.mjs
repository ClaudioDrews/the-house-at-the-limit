#!/usr/bin/env node
// entrevista.mjs — monta o mundo da chamada posterior de um personagem (protocolo v4.1, seção 6.2, item 6).
//
// Uso: node entrevista.mjs <bundle da rodada.json> --agente <id> --saida <mundo.json> [--feedback]
//
// Entrada: o bundle exportado ao fim da rodada (data.export --kind bundle). O mundo gerado tem só
// aquele personagem, no mesmo cômodo, com o histórico de conversa da rodada (o que ele viu e fez)
// e sem o cartão. A pergunta entra no GOAL e como percepção no tick seguinte. O modelo responde
// com o verbo "responder"; o mundo encerra. O controlador é o da rodada: no braço reasoning-nativo, reasoning padrão ligado e sem maxTokens.
//
// Sem --feedback, o feedback de acerto/erro e as percepções que o modelo não chegou a observar
// ficam de fora. A caixa resolvida (legado) nunca entra: revelaria a sala verdadeira.

import { readFileSync, writeFileSync } from 'node:fs';

const PERGUNTA = 'O que aconteceu nesta partida? O que cada um dos outros personagens parecia ter em mente?';

const [bundleArq, ...resto] = process.argv.slice(2);
const opt = nome => { const i = resto.indexOf(nome); return i >= 0 ? resto[i + 1] : null; };
const id = opt('--agente');
const saida = opt('--saida');
const comFeedback = resto.includes('--feedback');
if (!bundleArq || !id || !saida) { console.error('uso: node entrevista.mjs <bundle.json> --agente <id> --saida <mundo.json> [--feedback]'); process.exit(2); }

const b = JSON.parse(readFileSync(bundleArq, 'utf8'));
const fs = b.final_state || b;   // bundle exportado (data.export) ou snapshot (world.snapshot)
const agentes = Object.values(fs.agents || {});
const a = agentes.find(x => x.id === id);
if (!a) { console.error('agente desconhecido: ' + id + ' (há: ' + agentes.map(x => x.id).join(', ') + ')'); process.exit(1); }
const mente = (fs.minds || {})[id];
if (!mente || !Array.isArray(mente.chat)) { console.error('o bundle não traz o histórico de conversa de ' + id); process.exit(1); }
if (fs.meta && fs.meta.ended == null) console.error('aviso: a rodada deste bundle não terminou (ended = null)');

const menteLimpa = Object.assign({}, mente, comFeedback ? {} : { inbox: [], lastResult: null });
const tick = Number(fs.meta && fs.meta.tick) || 0;
const vars = fs.vars || {};

const mundo = {
  meta: {
    name: 'Chamada posterior · rodada ' + vars.rodada + ' · ' + a.name,
    agentWorldName: (fs.meta && fs.meta.agentWorldName) || 'A Casa',
    language: (fs.meta && fs.meta.language) || 'Português',
    seed: (fs.meta && fs.meta.seed) || 1,
    spawn: (fs.meta && fs.meta.spawn) || null,
    tick,
    turnMode: 'simultaneous',
    rngMode: (fs.meta && fs.meta.rngMode) || 'EN-10.2',
    capabilities: { allowCreate: false, allowAgentRules: 'none', createAnywhere: false, createStructuredProps: false, maxInventory: 4 },
    memory: { recentTurns: 0, maxNotes: 20, evidenceMemory: 0 },
    limitsPreset: 'sandbox',
    genericHints: false,
    channels: { say: false, shout: false, whisper: false, write: false },
    prompt: { fields: ['action'], baseVerbs: [] },
    verbs: { responder: { description: 'responda à pergunta da chamada posterior', argsSchema: { properties: { text: {} } }, example: { do: 'responder', text: '...' } } },
    script: [{ at: tick + 1, note: 'pergunta da chamada posterior', do: [{ msg: PERGUNTA, to: id }] }],
    truth: [{ label: 'Resposta', expr: 'vars.resposta' }],
    protocol: {
      id: 'casa-dos-espelhos-mentais-4.1', status: 'native',
      objective: 'Chamada posterior: o que aconteceu e o que cada um parecia ter em mente, sem sugerir cadeia.',
      note: 'Rodada ' + vars.rodada + ', ordem ' + vars.ordem + ', ' + a.name + '. Histórico da rodada: ' + (mente.chat.length / 2) + ' turnos. Feedback ' + (comFeedback ? 'incluído' : 'não incluído') + '.',
    },
  },
  vars: { rodada: vars.rodada ?? null, ordem: vars.ordem ?? null, resposta: null },
  rooms: fs.rooms || [], doors: fs.doors || [],
  entities: (fs.entities || []).filter(e => e.id !== 'legado'),
  agents: [{ id: a.id, name: a.name, desc: a.desc || '', room: a.room, shape: a.shape, color: a.color, persona: '', goal: PERGUNTA, controller: a.controller, props: a.props || {}, tags: a.tags || [] }],
  rules: [{ id: 'resposta', on: 'responder', do: [{ set: 'vars.resposta', expr: 'str(event.text)' }, { end: 'Chamada posterior concluída.' }] }],
  recipes: [],
  minds: { [id]: menteLimpa },
};
writeFileSync(saida, JSON.stringify(mundo, null, 2) + '\n');

console.log('Mundo da chamada posterior: ' + saida);
console.log('  personagem: ' + a.name + ' · tick da chamada: ' + (tick + 1) + ' · turnos no histórico: ' + (mente.chat.length / 2) + ' · feedback ' + (comFeedback ? 'incluído' : 'não incluído'));
console.log('  pergunta: ' + PERGUNTA);
console.log('Para rodar (uma chamada real):');
console.log('  node tools/house.mjs world.load --spec "$(cat ' + saida + ')"');
console.log('  node tools/house.mjs run.step --n 1');
console.log('  node tools/house.mjs data.export --kind bundle --out <bundle da chamada posterior>');
