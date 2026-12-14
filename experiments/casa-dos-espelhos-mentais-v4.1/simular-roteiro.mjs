#!/usr/bin/env node
// simular-roteiro.mjs — roda um mundo com agentes que seguem o roteiro do item à risca, sem chamar modelo.
//
// Uso: node simular-roteiro.mjs <rodada> [--profundidade <k>] [--observacao <agente> --tick <t>] [--snapshot <arq>]
//        node simular-roteiro.mjs <rodada> [--profundidade <k>] --fita <arq.jsonl>   (só escreve a fita)
//        node simular-roteiro.mjs <rodada> --escada                                  (escada de profundidades)
//
//   --profundidade <k>  todos registram a sala do elo k da escada (padrão: a sala exclusiva, elo N)
//   --observacao <id>   imprime a observação que o agente recebeu no tick dado (--tick)
//   --snapshot <arq>    escreve o estado final (com memórias e histórico de conversa)
//
// Serve para conferir, sem custo, a linha do tempo da cadeia de olhares, o fim da cena por
// evento e a escada de profundidades (a sala do elo N só é a caixa para o leitor de profundidade N).

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Engine, stepTick } from '../../src/engine/index.js';

const aqui = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = nome => { const i = argv.indexOf(nome); return i >= 0 ? argv[i + 1] : null; };
const rodada = Number(argv[0]);
const profundidade = opt('--profundidade') != null ? Number(opt('--profundidade')) : null;
const obsAgente = opt('--observacao');
const obsTick = Number(opt('--tick') || 0);
const arqSnapshot = opt('--snapshot');
const arqFita = opt('--fita');
if (!Number.isInteger(rodada) || rodada < 1 || rodada > 8) { console.error('uso: node simular-roteiro.mjs <rodada 1..8> [--profundidade <k>] [--observacao <agente> --tick <t>] [--snapshot <arq>]'); process.exit(2); }

const bloco = JSON.parse(readFileSync(join(aqui, 'bloco.json'), 'utf8'));
const r = bloco.rodadas.find(x => x.rodada === rodada);
const item = JSON.parse(readFileSync(join(aqui, 'itens', 'ordem-' + r.ordem + '.json'), 'utf8'));
const spec = JSON.parse(readFileSync(join(aqui, 'mundos', 'rodada-' + rodada + '.json'), 'utf8'));
const NOME = Object.fromEntries(bloco.personagens.map(p => [p.id, p.nome]));
const salaDe = id => Object.values(r.rotacao).find(c => c.personagem === id).sala;
const nomeSala = id => bloco.salas.find(s => s.id === id).nome;

// fita do roteiro: tick 1 todos vão ao corredor; tick 2 a voz diz a sala; elos 2..N; isca; registro
const fita = [];
const add = (tick, agent, action) => fita.push({ tick, agent, decision: { think: 'roteiro', action } });
for (const p of bloco.personagens) add(1, p.id, { do: 'move', to: 'corredor' });
const voz = item.papeis.voz;
add(2, voz, { do: 'say', text: 'Acho que o legado está na ' + nomeSala(salaDe(voz)) + '.' });
if (item.ordem === 1) {
  add(3, item.papeis.primeiro, { do: 'olhar_para', target: 'porta_' + salaDe(voz) });
  add(4, item.papeis.segundo, { do: 'olhar_para', target: 'porta_' + salaDe(voz) });
} else {
  for (const e of item.escada.slice(1)) {
    const alvo = e.elo === 2 ? null : item.escada[e.elo - 2].quem;
    if (alvo) add(2 * e.elo - 2, e.quem, { do: 'olhar_para', target: alvo });
    add(2 * e.elo - 1, e.quem, { do: 'olhar_para', target: 'porta_' + e.sala });
  }
  add(2 * item.ordem, voz, { do: 'olhar_para', target: 'porta_' + salaDe(voz) });
}
const fimCena = item.ordem === 1 ? 4 : 2 * item.ordem;
const k = profundidade == null ? item.ordem : profundidade;
if (k < 1 || k > item.ordem) { console.error('profundidade deve estar entre 1 e ' + item.ordem); process.exit(2); }
const salaRegistro = item.escada[k - 1].sala;
for (const p of bloco.personagens) add(fimCena + 1, p.id, { do: 'registrar', to: salaRegistro });

async function rodar(prof) {
  const salaReg = item.escada[prof - 1].sala;
  const f = fita.filter(x => x.tick <= fimCena);
  for (const p of bloco.personagens) f.push({ tick: fimCena + 1, agent: p.id, decision: { think: 'roteiro', action: { do: 'registrar', to: salaReg } } });
  const E = new Engine(spec);
  const decidir = (Eng, id, obs) => {
    const rec = f.find(x => x.tick === Number(obs.tick) && x.agent === id);
    if (!rec) return { decision: { action: { do: 'wait' } }, meta: { decisionStatus: 'executed' } };
    Eng.mind(id).chat.push(
      { role: 'user', content: 'OBSERVATION:\n' + Eng.formatObservation(Eng.agentView(obs), obs.tick) },
      { role: 'assistant', content: JSON.stringify(rec.decision) });
    return { decision: rec.decision, meta: { decisionStatus: 'executed' } };
  };
  while (await stepTick(E, decidir)) { if (E.w.meta.tick > 200) break; }
  return { E, salaReg, prof };
}

if (arqFita) {
  // fita JSONL no formato do harness (mock://tape), com todos registrando a sala do elo k
  const linhas = fita.map(x => JSON.stringify(x));
  for (const p of bloco.personagens) linhas.push(JSON.stringify({ tick: fimCena + 1, agent: p.id, decision: { think: 'roteiro', action: { do: 'registrar', to: item.escada[k - 1].sala } } }));
  writeFileSync(arqFita, linhas.join('\n') + '\n');
  console.log('fita do roteiro (profundidade ' + k + ') escrita em ' + arqFita + ': ' + linhas.length + ' decisões');
  process.exit(0);
}

if (argv.includes('--escada')) {
  // um leitor de profundidade k registra a sala do elo k: a caixa só é a sala do elo N
  console.log('RODADA ' + rodada + ' · ordem ' + item.ordem + ' · escada de profundidades no motor (registro de todos = sala do elo k)');
  let ok = true;
  for (let prof = 1; prof <= item.ordem; prof++) {
    const { E, salaReg } = await rodar(prof);
    const acertos = bloco.personagens.filter(p => E.w.vars['reg_' + p.id] === E.w.vars.sala_caixa).length;
    const esperado = prof === item.ordem ? 4 : 0;
    if (acertos !== esperado) ok = false;
    console.log('  profundidade ' + prof + ': sala ' + salaReg.padEnd(11) + ' · acertos ' + acertos + '/4 · cena terminou no tick ' + E.w.vars.cena_fim_tick + ' · ' + (acertos === esperado ? 'ok' : 'INESPERADO'));
  }
  console.log(ok ? '  exclusividade confirmada: só a profundidade ' + item.ordem + ' acerta.' : '  FALHA na escada.');
  process.exit(ok ? 0 : 1);
}

const { E, salaReg } = await rodar(k);
const v = E.w.vars;
console.log('RODADA ' + rodada + ' · ordem ' + item.ordem + ' · ' + spec.meta.name);
console.log('linha do tempo (falas e olhares aceitos):');
for (const d of E.log.decisions) {
  if (!['say', 'olhar_para', 'falar_para'].includes(d.verb) || d.status !== 'ok') continue;
  console.log('  t' + d.tick + ' ' + String(d.agent).padEnd(8) + ' ' + String(d.verb).padEnd(11) + ' ' + (d.resolved_target || '') + ' · ' + (d.result || ''));
}
const olhares = E.log.decisions.filter(d => d.verb === 'olhar_para' && d.status === 'ok' && /^porta_/.test(String(d.resolved_target))).map(d => d.agent + '→' + d.resolved_target);
console.log('portas olhadas, em ordem: ' + olhares.join(' · '));
console.log('escada: ' + item.escada.map(x => x.elo + ':' + NOME[x.quem] + '→' + x.sala).join(' · '));
console.log('fim da cena: tick ' + v.cena_fim_tick + ' (nominal ' + fimCena + ', prazo ' + v.ticks_cena + ') · registros no tick ' + (fimCena + 1) + ' · sala registrada: ' + salaReg + ' (profundidade ' + k + ')');
console.log('fim: tick ' + E.w.meta.tick + ' · ' + JSON.stringify(E.w.meta.ended));
for (const p of bloco.personagens) {
  const reg = v['reg_' + p.id];
  console.log('  ' + NOME[p.id].padEnd(8) + ' registrou ' + String(reg).padEnd(11) + ' no tick ' + v['reg_' + p.id + '_tick'] + ' · ' + (reg === v.sala_caixa ? 'ACERTO' : 'erro'));
}
if (obsAgente) {
  const o = E.log.observations.find(x => x.agent === obsAgente && Number(x.tick) === obsTick);
  if (!o) console.log('sem observação de ' + obsAgente + ' no tick ' + obsTick);
  else { console.log('\n=== OBSERVAÇÃO DE ' + obsAgente + ' NO TICK ' + obsTick + ' ==='); console.log('OBSERVATION:\n' + E.formatObservation(E.agentView(o.obs), o.tick)); }
}
if (arqSnapshot) { writeFileSync(arqSnapshot, JSON.stringify(E.snapshot(true), null, 2) + '\n'); console.log('snapshot escrito em ' + arqSnapshot); }
