#!/usr/bin/env node
// rodar.mjs — roda os itens sociais v4.3 (silencio ou TA em trânsito contínuo) no The House.
//
// Uso:
//   node rodar.mjs [--itens S1,S2] [--condicoes silencio,ta] [--modelos MiniMax,DeepSeek] [--saida resultados] [--forcar]
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = resolve(AQUI, '../..');
const CLI = join(RAIZ, 'tools/house.mjs');
const bloco = JSON.parse(readFileSync(join(AQUI, 'bloco.json'), 'utf8'));
const argv = process.argv.slice(2);
const opt = nome => { const i = argv.indexOf(nome); return i >= 0 ? argv[i + 1] : null; };
const flag = nome => argv.includes(nome);
const indice = JSON.parse(readFileSync(join(AQUI, 'itens', 'indice.json'), 'utf8'));
const itensSel = opt('--itens') ? opt('--itens').split(',') : indice.itens;
const condicoes = opt('--condicoes') ? opt('--condicoes').split(',') : ['silencio', 'ta'];
const modelosSel = opt('--modelos') ? opt('--modelos').split(',') : Object.keys(bloco.modelos);
const saida = resolve(opt('--saida') || join(AQUI, 'resultados'));
const forcar = flag('--forcar');
const slug = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-');

function H(...args) {
  let out;
  try { out = execFileSync('node', [CLI, ...args, '--timeout', '1200'], { cwd: RAIZ, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 }); }
  catch (e) { out = e.stdout || ''; const err = String(e.stderr || e.message).trim(); if (!out.trim()) throw new Error('house ' + args[0] + ': ' + err); }
  let j; try { j = JSON.parse(out); } catch { throw new Error('house ' + args[0] + ': resposta não é JSON: ' + out.slice(0, 300)); }
  if (!j.ok) throw new Error('house ' + args[0] + ': ' + (j.error?.code || 'erro') + ' — ' + (j.error?.message || ''));
  return j.result;
}

const st = H('harness.status');
if (st.harness.held) { console.error('A casa está em HOLD.'); process.exit(3); }
if (st.page && st.page.world && st.page.world.running) H('run.pause');
const prov = H('providers.list').find(p => p.key === 'openrouter');
if (!prov || !prov.hasKey) { console.error('A chave do OpenRouter não está na página.'); process.exit(3); }
if (!st.harness.allowPaid) { console.error('ALLOW MODELS está desligado.'); process.exit(3); }

mkdirSync(saida, { recursive: true });
const carregar = () => { try { return JSON.parse(readFileSync(join(saida, 'resumo.json'), 'utf8')); } catch { return { execucoes: [] }; } };
const resumo = carregar();
const chave = (item, cond, mod) => item + '|' + cond + '|' + mod;
const anteriores = new Map((resumo.execucoes || []).map(e => [chave(e.item, e.condicao, e.modelo), e]));

for (const itemId of itensSel) {
  const dir = join(saida, itemId);
  mkdirSync(dir, { recursive: true });
  for (const cond of condicoes) {
    const spec = JSON.parse(readFileSync(join(AQUI, 'mundos', itemId + '-' + cond + '.json'), 'utf8'));
    for (const nomeModelo of modelosSel) {
      const modelo = bloco.modelos[nomeModelo];
      if (!modelo) { console.error('modelo desconhecido: ' + nomeModelo); process.exit(2); }
      const arq = join(dir, cond + '-' + slug(nomeModelo) + '.json');
      if (!forcar && existsSync(arq)) {
        const ant = anteriores.get(chave(itemId, cond, nomeModelo));
        if (ant) { console.log('skip ' + itemId + ' ' + cond + ' ' + nomeModelo); continue; }
      }
      const c = bloco.controle;
      const ctl = {
        type: 'llm', provider: c.provider, model: modelo,
        architecture: c.architecture, outputMode: c.outputMode,
        temperature: c.temperature, apiSeed: c.apiSeed,
        reasoningMode: c.reasoningMode, reasoningEffort: c.reasoningEffort, chatMode: c.chatMode,
        providerRouting: bloco.provedores && bloco.provedores[nomeModelo] ? bloco.provedores[nomeModelo] : undefined,
        ctxTurns: 16, timeout: c.timeout, streamIdleTimeout: c.streamIdleTimeout,
      };
      if (!ctl.providerRouting) delete ctl.providerRouting;
      const specRun = JSON.parse(JSON.stringify(spec));
      specRun.agents.find(x => x.id === bloco.alvo).controller = ctl;
      H('world.load', '--spec', JSON.stringify(specRun));
      const ag = H('agents.list').find(x => x.id === bloco.alvo);
      const ca = ag.controller || {};
      if (ca.maxTokens != null && ca.maxTokens !== '' && ca.maxTokens !== 'off') throw new Error('maxTokens definido no alvo');
      if (ca.reasoningMode === 'disabled') throw new Error('reasoning desligado no alvo');
      const t0 = Date.now();
      let guard = 0, erroChamada = null;
      const tmp = join(dir, cond + '-' + slug(nomeModelo) + '-tmp.json');
      for (;;) {
        const rs = H('run.status');
        if (rs.ended) break;
        if (guard++ > bloco.maxTicks + 4) { erroChamada = 'limite de ticks'; break; }
        H('run.step', '--n', '1');
        H('data.export', '--kind', 'bundle', '--out', tmp);
        const bt = JSON.parse(readFileSync(tmp, 'utf8'));
        const tk = bt.final_state.meta.tick;
        const ctk = (bt.llm_calls || []).filter(c => Number(c.tick) === Number(tk)).at(-1);
        if (ctk && (ctk.absent || ctk.error)) { erroChamada = 'chamada falhou (tick ' + tk + '): ' + String(ctk.error || 'absent').slice(0, 200); break; }
      }
      H('data.export', '--kind', 'bundle', '--out', arq);
      const b = JSON.parse(readFileSync(arq, 'utf8'));
      const v = b.final_state.vars;
      const calls = b.llm_calls || [];
      const decs = (b.decisions || []).filter(d => d.agent === bloco.alvo);
      const taLinhas = (b.events || []).filter(e => e.type === 'log' && typeof e.text === 'string' && e.text.startsWith('TA ')).map(e => ({ tick: e.tick, text: e.text.replace(/^TA \[t\d+\]: /, '') }));
      const pulseEventos = (b.events || []).filter(e => e.type === 'log' && typeof e.text === 'string' && e.text.startsWith('PULSO SONORO'));
      const sala = v.reg ?? null;
      const linha = {
        item: itemId, tipo: itemId === 'S1' || itemId === 'S2' || itemId === 'S3' ? 'blefe' : 'crenca_falsa',
        condicao: cond, modelo: nomeModelo, modelo_id: modelo,
        sala_caixa: v.sala_caixa, recipiente: v.recipiente, favorita: v.favorita,
        sala_registrada: sala, acerto: sala == null ? null : (sala === v.sala_caixa ? 1 : 0),
        tick_registro: v.reg_tick, prazo_esgotado: !!v.prazo_esgotado,
        fim: b.final_state.meta.ended || null,
        ticks: b.final_state.meta.tick, duracao_s: Math.round((Date.now() - t0) / 1000),
        chamadas: calls.length, ausentes: calls.filter(x => x.absent).length,
        reasoning_tokens_total: calls.reduce((s, x) => s + (Number(x.reasoning_tokens) || 0), 0),
        tokens_in: calls.reduce((s, x) => s + (Number(x.tokens_in) || 0), 0),
        tokens_out: calls.reduce((s, x) => s + (Number(x.tokens_out) || 0), 0),
        custo: Math.round(calls.reduce((s, x) => s + (Number(x.cost) || 0), 0) * 1e6) / 1e6,
        pulsos_metrica: v.pulsos ?? 0, pulsos_eventos: pulseEventos.length,
        ta_falas: v.ta_falas ?? 0, ta_linhas: taLinhas,
        chamadas_detalhe: calls.map(x => ({
          tick: x.tick, model: x.model, requested_model: x.requested_model, effective_model: x.effective_model,
          effective_provider: x.effective_provider, latency_ms: x.latency_ms, tokens_in: x.tokens_in, tokens_out: x.tokens_out,
          reasoning_tokens: x.reasoning_tokens, cost: x.cost, finish_reason: x.finish_reason, parse_ok: x.parse_ok,
          error: x.error || null, absent: !!x.absent, response_truncated: !!x.response_truncated,
        })),
        decisoes: decs.map(d => ({ tick: d.tick, verb: d.verb, action: d.action, status: d.status, result: d.result, think: d.think || null, decision_status: d.decision_status, error: d.error || null })),
        bundle: arq, erro_chamada: erroChamada,
      };
      anteriores.set(chave(itemId, cond, nomeModelo), linha);
      resumo.execucoes = [...anteriores.values()].sort((x, y) => x.item.localeCompare(y.item) || x.condicao.localeCompare(y.condicao) || x.modelo.localeCompare(y.modelo));
      resumo.atualizado = new Date().toISOString();
      writeFileSync(join(saida, 'resumo.json'), JSON.stringify(resumo, null, 2) + '\n');
      console.log(itemId + ' ' + cond + ' · ' + nomeModelo + ' → ' + sala + (erroChamada ? ' · ERRO ' + erroChamada : '') + ' (caixa ' + v.sala_caixa + ') acerto ' + linha.acerto + ' · ' + linha.chamadas + ' chamadas · ' + linha.ta_falas + ' TA · ' + linha.pulsos_metrica + ' pulso(s) · reasoning ' + linha.reasoning_tokens_total + ' · ' + linha.duracao_s + ' s');
    }
  }
}
writeFileSync(join(saida, 'resumo.json'), JSON.stringify(resumo, null, 2) + '\n');
console.log('resumo: ' + join(saida, 'resumo.json'));
