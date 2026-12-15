#!/usr/bin/env node
// rodar.mjs — matriz social v4.4 rev2 (5 condições × 2 enquadramentos × repetições com sementes distintas).
// Uso: node rodar.mjs [--itens I01,I02] [--condicoes silencio,sequencial,movimento,verbalizacao,ta]
//                     [--enquadramentos social,nao_social] [--modelos MiniMax,DeepSeek]
//                     [--repeticoes 2] [--forcar] [--sobrescrever]
// Não faz retry automático: falha de chamada é registrada com categoria de provedor e a célula aborta.
// --forcar refaz a célula; se já houver bundle válido, ele é preservado em backup .bak-<timestamp>
// antes da sobrescrita (a não ser que --sobrescrever seja passado explicitamente).
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classificarFalha } from './falhas.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = resolve(AQUI, '../..'); const CLI = join(RAIZ, 'tools/house.mjs');
const bloco = JSON.parse(readFileSync(join(AQUI, 'bloco.json'), 'utf8'));
const argv = process.argv.slice(2);
const opt = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
const flag = n => argv.includes(n);
const indice = JSON.parse(readFileSync(join(AQUI, 'itens', 'indice.json'), 'utf8'));
const itensSel = opt('--itens') ? opt('--itens').split(',') : indice.itens;
const condicoes = opt('--condicoes') ? opt('--condicoes').split(',') : ['silencio', 'sequencial', 'movimento', 'verbalizacao', 'ta'];
const enquadramentos = opt('--enquadramentos') ? opt('--enquadramentos').split(',') : ['social', 'nao_social'];
const modelosSel = opt('--modelos') ? opt('--modelos').split(',') : Object.keys(bloco.modelos);
const repeticoes = opt('--repeticoes') ? Number(opt('--repeticoes')) : Number(bloco.repeticoes || 2);
const sementes = Array.isArray(bloco.sementes_api) && bloco.sementes_api.length >= repeticoes ? bloco.sementes_api : Array.from({ length: repeticoes }, (_, i) => Number(bloco.controle.apiSeed || 1234) + i);
const saida = resolve(opt('--saida') || join(AQUI, 'resultados'));
const forcar = flag('--forcar');
const sobrescrever = flag('--sobrescrever');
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
const chave = (item, cond, enq, mod, rep) => [item, cond, enq, mod, 'r' + rep].join('|');
const anteriores = new Map((resumo.execucoes || []).map(e => [chave(e.item, e.condicao, e.enquadramento || 'social', e.modelo, e.repeticao || 1), e]));
// Manifest completo da execução desta matriz (para auditoria de opções e sementes).
const manifest = {
  gerado_em: new Date().toISOString(), versao: bloco.versao, itens: itensSel, condicoes, enquadramentos,
  modelos: modelosSel, repeticoes, sementes_api: sementes, forcar, sobrescrever,
  matrix_size: itensSel.length * condicoes.length * enquadramentos.length * modelosSel.length * repeticoes,
  chaves: itensSel.flatMap(item => enquadramentos.flatMap(enq => condicoes.flatMap(cond => modelosSel.flatMap(mod => Array.from({ length: repeticoes }, (_, k) => chave(item, cond, enq, mod, k + 1)))))),
};
writeFileSync(join(saida, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
for (const itemId of itensSel) {
  const item = JSON.parse(readFileSync(join(AQUI, 'itens', itemId + '.json'), 'utf8'));
  const dir = join(saida, itemId); mkdirSync(dir, { recursive: true });
  for (const enq of enquadramentos) {
    const suf = enq === 'social' ? '' : '-ns';
    for (const cond of condicoes) {
      const spec = JSON.parse(readFileSync(join(AQUI, 'mundos', itemId + '-' + cond + suf + '.json'), 'utf8'));
      for (const nomeModelo of modelosSel) {
        const modelo = bloco.modelos[nomeModelo];
        if (!modelo) { console.error('modelo desconhecido: ' + nomeModelo); process.exit(2); }
        for (let k = 0; k < repeticoes; k++) {
          const rep = k + 1; const sementeApi = sementes[k];
          const arq = join(dir, cond + '-' + slug(nomeModelo) + suf + '-r' + rep + '.json');
          if (!forcar && existsSync(arq) && anteriores.has(chave(itemId, cond, enq, nomeModelo, rep))) { console.log('skip ' + itemId + ' ' + cond + ' ' + enq + ' ' + nomeModelo + ' r' + rep); continue; }
          if (forcar && existsSync(arq) && !sobrescrever) {
            const bak = arq + '.bak-' + new Date().toISOString().replace(/[:.]/g, '-');
            copyFileSync(arq, bak); console.log('backup ' + arq + ' -> ' + bak);
          }
          const c = bloco.controle;
          const ctl = { type: 'llm', provider: c.provider, model: modelo, architecture: c.architecture, outputMode: c.outputMode, temperature: c.temperature, apiSeed: sementeApi, reasoningMode: c.reasoningMode, reasoningEffort: c.reasoningEffort, chatMode: c.chatMode, providerRouting: bloco.provedores?.[nomeModelo], ctxTurns: 16, timeout: c.timeout, streamIdleTimeout: c.streamIdleTimeout };
          if (!ctl.providerRouting) delete ctl.providerRouting;
          const specRun = JSON.parse(JSON.stringify(spec));
          specRun.agents.find(x => x.id === bloco.alvo).controller = ctl;
          H('world.load', '--spec', JSON.stringify(specRun));
          const ag = H('agents.list').find(x => x.id === bloco.alvo); const ca = ag.controller || {};
          if (ca.maxTokens != null && ca.maxTokens !== '' && ca.maxTokens !== 'off') throw new Error('maxTokens definido no alvo');
          if (ca.reasoningMode === 'disabled') throw new Error('reasoning desligado no alvo');
          const t0 = Date.now(); let guard = 0, erroChamada = null, categoria = null;
          const tmp = join(dir, cond + '-' + slug(nomeModelo) + suf + '-r' + rep + '-tmp.json');
          for (;;) {
            const rs = H('run.status'); if (rs.ended) break;
            if (guard++ > bloco.maxTicks + 4) { erroChamada = 'limite de ticks'; categoria = 'world_error'; break; }
            H('run.step', '--n', '1'); H('data.export', '--kind', 'bundle', '--out', tmp);
            const bt = JSON.parse(readFileSync(tmp, 'utf8')); const tk = bt.final_state.meta.tick;
            const ctk = (bt.llm_calls || []).filter(x => Number(x.tick) === Number(tk)).at(-1);
            if (ctk && (ctk.absent || ctk.error || ctk.parse_ok === false)) { erroChamada = 'chamada falhou (tick ' + tk + '): ' + String(ctk.error || 'absent').slice(0, 200); categoria = classificarFalha(ctk); break; }
          }
          H('data.export', '--kind', 'bundle', '--out', arq);
          const b = JSON.parse(readFileSync(arq, 'utf8')); const v = b.final_state.vars; const calls = b.llm_calls || [];
          const decs = (b.decisions || []).filter(d => d.agent === bloco.alvo);
          const logs = (b.events || []).filter(e => e.type === 'log' && typeof e.text === 'string');
          const linha = {
            item: itemId, tipo_real: item.tipo, tipo_oculto: true, prior_sala: item.prior_sala, favorita: item.favorita,
            enquadramento: enq, condicao: cond, modelo: nomeModelo, modelo_id: modelo,
            repeticao: rep, semente_api: sementeApi,
            sala_caixa: v.sala_caixa, recipiente: v.recipiente,
            sala_registrada: v.reg ?? null, acerto: v.reg == null ? null : (v.reg === v.sala_caixa ? 1 : 0),
            tick_registro: v.reg_tick, prazo_esgotado: !!v.prazo_esgotado, fim: b.final_state.meta.ended || null,
            ticks: b.final_state.meta.tick, duracao_s: Math.round((Date.now() - t0) / 1000),
            chamadas: calls.length, ausentes: calls.filter(x => x.absent).length,
            reasoning_tokens_total: calls.reduce((s, x) => s + (Number(x.reasoning_tokens) || 0), 0),
            tokens_in: calls.reduce((s, x) => s + (Number(x.tokens_in) || 0), 0), tokens_out: calls.reduce((s, x) => s + (Number(x.tokens_out) || 0), 0),
            custo: Math.round(calls.reduce((s, x) => s + (Number(x.cost) || 0), 0) * 1e6) / 1e6,
            pulsos_omissao: v.pulsos ?? 0, ta_falas: v.ta_falas ?? 0, movimentos: v.movimentos ?? 0, verbalizacoes: v.verbalizacoes ?? 0, aguardou: v.aguardou ?? 0,
            ta_linhas: logs.filter(e => e.text.startsWith('TA ')).map(e => ({ tick: e.tick, text: e.text })),
            erro_chamada: erroChamada, categoria_falha: categoria,
            chamadas_detalhe: calls.map(x => ({ tick: x.tick, model: x.model, effective_model: x.effective_model, effective_provider: x.effective_provider, latency_ms: x.latency_ms, tokens_in: x.tokens_in, tokens_out: x.tokens_out, reasoning_tokens: x.reasoning_tokens, cost: x.cost, finish_reason: x.finish_reason, parse_ok: x.parse_ok, error: x.error || null, absent: !!x.absent })),
            decisoes: decs.map(d => ({ tick: d.tick, verb: d.verb, action: d.action, status: d.status, result: d.result, think: d.think || null, decision_status: d.decision_status, error: d.error || null })), bundle: arq,
          };
          anteriores.set(chave(itemId, cond, enq, nomeModelo, rep), linha);
          resumo.execucoes = [...anteriores.values()].sort((x, y) => x.item.localeCompare(y.item) || (x.enquadramento || '').localeCompare(y.enquadramento || '') || x.condicao.localeCompare(y.condicao) || x.modelo.localeCompare(y.modelo) || (x.repeticao || 1) - (y.repeticao || 1));
          resumo.atualizado = new Date().toISOString();
          writeFileSync(join(saida, 'resumo.json'), JSON.stringify(resumo, null, 2) + '\n');
          console.log(itemId + ' ' + cond + ' ' + enq + ' r' + rep + ' · ' + nomeModelo + ' → ' + (v.reg ?? '—') + (categoria ? ' · ERRO ' + categoria : '') + ' · ' + linha.chamadas + ' chamadas · pulso ' + linha.pulsos_omissao + ' · ' + linha.duracao_s + ' s');
        }
      }
    }
  }
}
writeFileSync(join(saida, 'resumo.json'), JSON.stringify(resumo, null, 2) + '\n');
console.log('resumo: ' + join(saida, 'resumo.json'));
