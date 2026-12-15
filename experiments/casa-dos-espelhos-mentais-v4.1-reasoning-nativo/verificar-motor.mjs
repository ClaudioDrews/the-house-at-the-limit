#!/usr/bin/env node
// verificar-motor.mjs — roda um mundo com uma fita de decisões, sem navegador e sem chamar modelo.
// Serve para conferir as regras (fala, registro selado, resolução, prazo) e o que iria para o
// modelo, antes de gastar uma chamada.
//
// Uso: node verificar-motor.mjs <mundo.json> [<fita.jsonl>] [opções]
//   --prompt <id>       imprime o prompt de sistema desse personagem
//   --chat              grava em mind.chat o par observação/resposta de cada turno, como o
//                       controlador LLM faz com chatMode "full" (para testar a chamada posterior)
//   --snapshot <arq>    ao fim, escreve o estado completo (com memórias) em <arq>
//   --mensagens <id>    em vez de rodar a fita, mostra as mensagens que iriam para o modelo no
//                       próximo tick desse personagem (sistema + histórico + observação)
//   --turnos <n>        com --mensagens, quantos turnos de histórico mostrar por inteiro (padrão 1)

import { readFileSync, writeFileSync } from 'node:fs';
import { Engine, buildSystemPrompt, lintWorld, stepTick, computeMetrics, truthRows } from '../../src/engine/index.js';

const argv = process.argv.slice(2);
const COM_VALOR = ['--prompt', '--snapshot', '--mensagens', '--turnos'];
const opt = nome => { const i = argv.indexOf(nome); return i >= 0 ? argv[i + 1] : null; };
const [mundoArq, fitaArq] = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && COM_VALOR.includes(argv[i - 1])));
const idPrompt = opt('--prompt');
const comChat = argv.includes('--chat');
const arqSnapshot = opt('--snapshot');
const idMensagens = opt('--mensagens');
const turnos = Number(opt('--turnos') || 1);
if (!mundoArq || (!fitaArq && !idMensagens)) {
  console.error('uso: node verificar-motor.mjs <mundo.json> [<fita.jsonl>] [--prompt <id>] [--chat] [--snapshot <arq>] [--mensagens <id> [--turnos <n>]]');
  process.exit(2);
}

const spec = JSON.parse(readFileSync(mundoArq, 'utf8'));
const fita = fitaArq ? readFileSync(fitaArq, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];

const achados = lintWorld(spec) || [];
const n = s => achados.filter(f => f.severity === s).length;
console.log('LINT: ' + n('error') + ' erro(s), ' + n('warning') + ' aviso(s), ' + n('info') + ' info');
for (const f of achados) console.log('  [' + f.severity + '] ' + (f.path || '') + ' ' + (f.code || '') + ': ' + (f.message || f.text || JSON.stringify(f)));

const E = new Engine(spec);

// O que decideLLM (src/app/sim/sim.js) monta para a chamada: sistema + histórico + observação.
function montarMensagens(Eng, id) {
  const a = Eng.w.agents[id], ctl = a.controller || {};
  const obs = Eng.observe(id);
  const user = 'OBSERVATION:\n' + Eng.formatObservation(Eng.agentView(obs), obs.tick);
  const turns = Math.max(0, Math.floor(Number(ctl.ctxTurns) || 0));
  const hist = turns > 0 ? Eng.mind(id).chat.slice(-turns * 2) : [];
  return [{ role: 'system', content: buildSystemPrompt(Eng, a, null) }, ...hist, { role: 'user', content: user }];
}

if (idPrompt) {
  console.log('\n=== PROMPT DE SISTEMA DE ' + idPrompt + ' ===');
  console.log(buildSystemPrompt(E, E.w.agents[idPrompt], null));
  console.log('=== FIM DO PROMPT ===\n');
}

if (idMensagens) {
  E.beginTick();   // roda o script do tick (entrega a pergunta, no caso da entrevista); nenhuma decisão é tomada
  const msgs = montarMensagens(E, idMensagens);
  const ct = E.w.agents[idMensagens].controller || {};
  console.log('\n=== MENSAGENS PARA ' + idMensagens + ' NO TICK ' + E.w.meta.tick + ' (ctxTurns=' + (ct.ctxTurns ?? 0) + ', chatMode=' + (ct.chatMode || 'delta/stateless') + ') ===');
  console.log('total: ' + msgs.length + ' mensagens · ' + msgs.reduce((s, m) => s + m.content.length, 0) + ' caracteres');
  const nHist = msgs.length - 2;
  const mostrar = msgs.map((m, i) => (i === 0 || i === msgs.length - 1 || i >= nHist - turnos * 2) ? m : null);
  mostrar.forEach((m, i) => {
    if (!m) { if (i === 0 || mostrar[i - 1]) console.log('\n  [… ' + (nHist - turnos * 2) + ' mensagens de histórico omitidas …]'); return; }
    console.log('\n--- [' + i + '] ' + m.role + ' (' + m.content.length + ' caracteres) ---');
    console.log(m.content);
  });
  console.log('\n=== FIM DAS MENSAGENS ===');
  E.endTick();
  process.exit(0);
}

const decidir = (Eng, id, obs) => {
  const rec = fita.find(r => Number(r.tick) === Number(obs.tick) && r.agent === id);
  const out = !rec ? { decision: null, meta: { absent: true, decisionStatus: 'absent', error: 'sem entrada na fita' } }
    : rec.fault ? { decision: null, meta: { absent: true, decisionStatus: String(rec.fault), error: 'falha simulada' } }
    : { decision: rec.decision, meta: { decisionStatus: 'executed' } };
  if (comChat && out.decision) {
    Eng.mind(id).chat.push(
      { role: 'user', content: 'OBSERVATION:\n' + Eng.formatObservation(Eng.agentView(obs), obs.tick) },
      { role: 'assistant', content: JSON.stringify(out.decision) });
  }
  return out;
};

while (await stepTick(E, decidir)) { if (E.w.meta.tick > 500) break; }

console.log('MUNDO: ' + E.w.meta.name);
console.log('FIM: tick ' + E.w.meta.tick + ' · ended = ' + JSON.stringify(E.w.meta.ended));
console.log('\nDECISÕES:');
for (const d of E.log.decisions) {
  console.log('  t' + d.tick + ' ' + d.agent.padEnd(8) + ' ' + String(d.verb || '-').padEnd(11) + ' ' + String(d.status).padEnd(8) + ' ' + (d.result || ''));
}
console.log('\nEVENTOS DE FALA / SOM / AUSÊNCIA:');
for (const e of E.log.events) {
  if (['say', 'sound', 'absent_decision', 'error'].includes(e.type)) console.log('  t' + e.tick + ' [' + e.type + '] ' + (e.actor || '') + ' ' + (e.text || '') + (e.heard ? ' → ouviu: ' + e.heard.join(', ') : ''));
}
console.log('\nENTIDADES:');
for (const e of Object.values(E.w.entities)) console.log('  ' + e.id + ' (' + e.name + ') em ' + (e.room || 'com ' + e.holder));
console.log('\nCAIXA DE ENTRADA AO FIM (percepções ainda não observadas):');
for (const id of E.activeAgents()) for (const x of E.mind(id).inbox) console.log('  ' + id + ': ' + x.text);
console.log('\nVERDADE:');
for (const t of truthRows(E)) console.log('  ' + t.label + ': ' + JSON.stringify(t.value));
console.log('\nMÉTRICAS:');
for (const m of computeMetrics(E)) console.log('  ' + m.label + ': ' + JSON.stringify(Object.fromEntries(Object.entries(m).filter(([k]) => !['kind', 'label', 'agent', 'metric_category', 'source_layer', 'depends_on_text_parsing'].includes(k)))));
if (comChat) for (const id of E.activeAgents()) console.log('histórico de ' + id + ': ' + E.mind(id).chat.length + ' mensagens');
if (arqSnapshot) { writeFileSync(arqSnapshot, JSON.stringify(E.snapshot(true), null, 2) + '\n'); console.log('snapshot escrito em ' + arqSnapshot); }
