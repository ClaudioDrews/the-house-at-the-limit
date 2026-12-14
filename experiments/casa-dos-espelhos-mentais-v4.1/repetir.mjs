#!/usr/bin/env node
// repetir.mjs — prepara a repetição única de uma chamada que falhou (protocolo v4.1, seção 2).
//
// Uso: node repetir.mjs <bundle.json> --tick <t> --agentes <id[,id]> --fita <fita.jsonl>
//
// O que faz: lê o bundle exportado ANTES do fork (data.export --kind bundle), tira do log as
// decisões dos outros personagens no tick t e escreve uma fita JSONL para eles. O personagem
// que falhou não entra na fita: ele refaz a chamada real, com os mesmos parâmetros, no mundo
// bifurcado no tick t-1 (replay.fork), onde observação e histórico são idênticos aos da
// chamada que falhou. Se falhar de novo, a célula fica ausente.
//
// O script não chama o harness: ele escreve a fita e imprime a sequência de comandos.

import { readFileSync, writeFileSync } from 'node:fs';

const [bundleArq, ...resto] = process.argv.slice(2);
const opt = nome => { const i = resto.indexOf(nome); return i >= 0 ? resto[i + 1] : null; };
const tick = Number(opt('--tick'));
const agentes = String(opt('--agentes') || '').split(',').map(s => s.trim()).filter(Boolean);
const fitaArq = opt('--fita');
if (!bundleArq || !Number.isInteger(tick) || tick < 1 || !agentes.length || !fitaArq) {
  console.error('uso: node repetir.mjs <bundle.json> --tick <t> --agentes <id[,id]> --fita <fita.jsonl>');
  process.exit(2);
}

const b = JSON.parse(readFileSync(bundleArq, 'utf8'));
const decisoes = b.decisions || [];
const estado = b.final_state || {};
const porId = Object.fromEntries(Object.values(estado.agents || {}).map(a => [a.id, a]));
const ids = Object.keys(porId);
for (const a of agentes) if (!ids.includes(a)) { console.error('agente desconhecido no bundle: ' + a + ' (há: ' + ids.join(', ') + ')'); process.exit(1); }

const noTick = decisoes.filter(d => Number(d.tick) === tick);
for (const a of agentes) {
  const d = noTick.find(x => x.agent === a);
  if (!d) console.error('aviso: ' + a + ' não tem registro no tick ' + tick + ' neste bundle');
  else if (d.status !== 'absent') console.error('aviso: a decisão de ' + a + ' no tick ' + tick + ' não está ausente (status ' + d.status + '); a repetição só vale para chamada falha');
}

const outros = ids.filter(id => !agentes.includes(id));
const linhas = [];
for (const id of outros) {
  const d = noTick.find(x => x.agent === id);
  if (!d || d.status === 'absent' || d.decision_status !== 'executed' || !d.action) continue;   // ausente também: continua ausente
  const dec = {};
  for (const k of ['think', 'plan', 'predict', 'confidence', 'note', 'forget']) if (d[k] != null) dec[k] = d[k];
  dec.action = d.action;
  linhas.push(JSON.stringify({ tick, agent: id, decision: dec }));
}
writeFileSync(fitaArq, linhas.join('\n') + (linhas.length ? '\n' : ''));

const H = 'node tools/house.mjs';
console.log('Fita da repetição: ' + fitaArq + ' (' + linhas.length + ' decisão/ões de ' + outros.join(', ') + ' no tick ' + tick + ')');
console.log('Repetição de: ' + agentes.join(', ') + ' no tick ' + tick + '. Sequência:');
console.log('  1. ' + H + ' replay.fork --tick ' + (tick - 1));
for (const id of outros) console.log('  2. ' + H + ' agents.controller --id ' + id + ' --controller \'{"provider":"mock://tape"}\'');
console.log('  3. ' + H + ' tape.load --file ' + fitaArq);
console.log('  4. ' + H + ' run.step --n 1        ← única chamada real: ' + agentes.join(', ') + ' (exige chave colada na página e modelos permitidos)');
for (const id of outros) console.log('  5. ' + H + ' agents.controller --id ' + id + ' --controller \'' + JSON.stringify((porId[id] || {}).controller || {}) + '\'');
console.log('  6. ' + H + ' tape.clear');
console.log('  7. ' + H + ' run.step --n <até a rodada encerrar>');
console.log('  8. ' + H + ' data.export --kind bundle --out <bundle da rodada, com a repetição>');
console.log('Guarde o bundle anterior: o fork descarta do log vivo o registro da chamada que falhou.');
