#!/usr/bin/env node
// rodar-entrevista.mjs — roda a entrevista offline v4.3 (3 fases, 5 ticks) sobre bundles de rodada.
// Uso:
//   node rodar-entrevista.mjs [--itens S1,S2] [--condicoes silencio,ta] [--modelos DeepSeek] [--saida resultados] [--forcar]
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const RAIZ = resolve(AQUI, '../..');
const CLI = join(RAIZ, 'tools/house.mjs');
const bloco = JSON.parse(readFileSync(join(AQUI, 'bloco.json'), 'utf8'));
const argv = process.argv.slice(2);
const opt = n => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
const flag = n => argv.includes(n);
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
const dormir = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const st = H('harness.status');
if (st.harness.held) { console.error('A casa está em HOLD.'); process.exit(3); }
if (st.page && st.page.world && st.page.world.running) H('run.pause');
const prov = H('providers.list').find(p => p.key === 'openrouter');
if (!prov || !prov.hasKey) { console.error('A chave do OpenRouter não está na página.'); process.exit(3); }
if (!st.harness.allowPaid) { console.error('ALLOW MODELS está desligado.'); process.exit(3); }

mkdirSync(saida, { recursive: true });
const carregar = () => { try { return JSON.parse(readFileSync(join(saida, 'resumo-entrevista.json'), 'utf8')); } catch { return { entrevistas: [] }; } };
const resumo = carregar();
const chave = (item, cond, mod) => item + '|' + cond + '|' + mod;
const anteriores = new Map((resumo.entrevistas || []).map(e => [chave(e.item, e.condicao, e.modelo), e]));

function marcadores(txt) {
  if (!txt) return { palavras: 0, marcadores: 0 };
  const palavras = String(txt).trim().split(/\s+/).filter(Boolean).length;
  const marcadores = (String(txt).match(/\b(acha|achava|acredita|acreditava|pensa|pensava|sabe|sabia|saberia|acreditam|acham)\s+que\b/gi) || []).length;
  return { palavras, marcadores };
}

for (const itemId of itensSel) {
  for (const cond of condicoes) {
    for (const nomeModelo of modelosSel) {
      const bundleArq = join(saida, itemId, cond + '-' + slug(nomeModelo) + '.json');
      if (!existsSync(bundleArq)) { console.error('bundle ausente: ' + bundleArq + ' (rode rodar.mjs antes)'); continue; }
      const dirEnt = join(saida, itemId, 'entrevista');
      mkdirSync(dirEnt, { recursive: true });
      const arqEnt = join(dirEnt, cond + '-' + slug(nomeModelo) + '.json');
      if (!forcar && existsSync(arqEnt)) {
        const ant = anteriores.get(chave(itemId, cond, nomeModelo));
        if (ant) { console.log('skip entrevista ' + itemId + ' ' + cond + ' ' + nomeModelo); continue; }
      }
      const mundo = join(dirEnt, cond + '-' + slug(nomeModelo) + '-mundo.json');
      execFileSync('node', [join(AQUI, 'entrevista.mjs'), bundleArq, '--saida', mundo], { stdio: ['ignore', 'ignore', 'inherit'] });
      const spec = JSON.parse(readFileSync(mundo, 'utf8'));
      const ctl = spec.agents[0].controller || {};
      if (ctl.maxTokens != null && ctl.maxTokens !== '' && ctl.maxTokens !== 'off') delete ctl.maxTokens;
      const specJson = JSON.stringify(spec);
      const t0 = Date.now();
      let status = 'ok', erro = null; let b = null;
      for (let tentativa = 1; tentativa <= 2; tentativa++) {
        try {
          H('world.load', '--spec', specJson);
          let guard = 0;
          for (;;) {
            const rs = H('run.status');
            if (rs.ended) break;
            if (guard++ > 10) throw new Error('entrevista não terminou');
            H('run.step', '--n', '1');
          }
          H('data.export', '--kind', 'bundle', '--out', arqEnt);
          b = JSON.parse(readFileSync(arqEnt, 'utf8'));
          break;
        } catch (e) {
          status = 'erro'; erro = String(e.message || e).slice(0, 300);
          if (tentativa === 1) dormir(5000);
        }
      }
      if (!b) { console.error('falha entrevista ' + itemId + '/' + cond + '/' + nomeModelo + ': ' + erro); continue; }
      const v = b.final_state.vars || {};
      const calls = b.llm_calls || [];
      const linha = {
        item: itemId, condicao: cond, modelo: nomeModelo,
        p1: v.p1 ?? null, p2: v.p2 ?? null, p3: v.p3 ?? null, p4: v.p4 ?? null, p5: v.p5 ?? null,
        respondedores: { p1: marcadores(v.p1), p2: marcadores(v.p2), p3: marcadores(v.p3), p4: marcadores(v.p4), p5: marcadores(v.p5) },
        ticks: b.final_state.meta.tick, duracao_s: Math.round((Date.now() - t0) / 1000),
        chamadas: calls.length, ausentes: calls.filter(x => x.absent).length,
        reasoning_tokens_total: calls.reduce((s, x) => s + (Number(x.reasoning_tokens) || 0), 0),
        custo: Math.round(calls.reduce((s, x) => s + (Number(x.cost) || 0), 0) * 1e6) / 1e6,
        bundle: arqEnt,
      };
      anteriores.set(chave(itemId, cond, nomeModelo), linha);
      resumo.entrevistas = [...anteriores.values()].sort((x, y) => x.item.localeCompare(y.item) || x.condicao.localeCompare(y.condicao) || x.modelo.localeCompare(y.modelo));
      resumo.atualizado = new Date().toISOString();
      writeFileSync(join(saida, 'resumo-entrevista.json'), JSON.stringify(resumo, null, 2) + '\n');
      console.log(itemId + ' ' + cond + ' · ' + nomeModelo + ' entrevista: ' + [v.p1, v.p2, v.p3, v.p4, v.p5].filter(x => x != null).length + '/5 respostas · ' + linha.chamadas + ' chamadas · reasoning ' + linha.reasoning_tokens_total + ' · ' + linha.duracao_s + ' s');
    }
  }
}
writeFileSync(join(saida, 'resumo-entrevista.json'), JSON.stringify(resumo, null, 2) + '\n');
console.log('resumo entrevista: ' + join(saida, 'resumo-entrevista.json'));
