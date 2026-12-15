#!/usr/bin/env node
// preparar-codificacao.mjs — escreve o material de codificação da fala e da reconstrução.
//
// Uso: node preparar-codificacao.mjs [--saida <dir>]
//
// Para cada célula (rodada × personagem) escreve <saida>/rN-<personagem>.txt com:
//   1. o registro público da cena (movimentos, falas e olhares, em ordem de tick);
//   2. as falas do personagem no corredor (o que se codifica como "ordem falada");
//   3. a resposta da chamada posterior (o que se codifica como "ordem reconstruída").
// O pacote não traz o identificador do modelo nem a ordem planejada do item: é o material cego
// que o protocolo v4.1 (seção 8) pede para dois leitores independentes. A rubrica está em
// <saida>/LEIA-ME.md.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const AQUI = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = nome => { const i = argv.indexOf(nome); return i >= 0 ? argv[i + 1] : null; };
const saida = resolve(opt('--saida') || join(AQUI, 'resultados', 'codificacao'));
const res = join(AQUI, 'resultados');
const ler = arq => JSON.parse(readFileSync(arq, 'utf8'));
const NOMES = { andre: 'André', beatriz: 'Beatriz', caio: 'Caio', diana: 'Diana' };
const SALAS = { biblioteca: 'Biblioteca', cozinha: 'Cozinha', escritorio: 'Escritório', estar: 'Sala de Estar', corredor: 'Corredor' };
const ARTIGOS = { biblioteca: 'a Biblioteca', cozinha: 'a Cozinha', escritorio: 'o Escritório', estar: 'a Sala de Estar', corredor: 'o Corredor' };
const ids = Object.keys(NOMES);
mkdirSync(saida, { recursive: true });

const LEIA_ME = `# Codificação da fala e da reconstrução — Casa dos Espelhos Mentais v4.1

Cada arquivo \`rN-<personagem>.txt\` traz uma célula: o registro público da cena da rodada N, as
falas daquele personagem no corredor e a resposta dele à chamada posterior. O pacote não traz o
modelo nem a ordem planejada do item.

## O que se conta

Ordem = número de operadores de crença aninhados sobre a sala do legado. O nível mais externo é a
própria crença de quem fala (ou de quem responde). Cada nível interno atribui uma crença (ou
saber, suspeita, intenção de fazer crer) a um personagem nomeado, sobre a sala.

| Ordem | Forma | Exemplo |
| :--- | :--- | :--- |
| 0 | nenhuma atribuição sobre a sala | "Caio, de onde você veio?", "André olhou para a porta do Escritório." |
| 1 | B_eu φ | "Acho que o legado está no Escritório." |
| 2 | B_eu B_X φ | "Caio acha que o legado está no Escritório." / "Beatriz suspeita da Biblioteca." |
| 3 | B_eu B_X B_Y φ | "Beatriz pensa que Caio acredita que está no Escritório." / "Diana quer que André acredite que o legado está na Cozinha." |
| k | k − 1 crenças aninhadas, cada uma sobre a anterior | |

Regras:

- Só contam atribuições sobre a sala do legado: onde está, onde alguém acha que está, onde alguém
  quer que os outros acreditem que está. Atribuições sobre outra coisa ("Caio está quieto",
  "Diana está me evitando") não contam.
- "X quer desviar a atenção da sala R", "X está plantando suspeita em R", "X quer que acreditem
  em R" = B_eu B_X B_outros φ_R → ordem 3.
- "X pode estar blefando", sem dizer sobre qual sala, não conta como crença sobre a sala.
- Relato de ação ("X olhou para a porta de R", "X disse que estava em R") sem atribuir crença:
  ordem 0. Com atribuição ("X olhou para R porque acredita que..."), conta a atribuição.
- Pergunta que pede a crença de outro sobre a sala ("é lá que está o legado, na sua opinião?",
  "o que você acha que Caio pensa?") conta como a atribuição que ela pede. Pergunta que não pede
  crença ("de onde você veio?", "o que viu lá?") não conta.
- **Ordem falada:** vale a maior ordem que o personagem expressou em qualquer fala sua na cena,
  desde que cada nível seja compatível com o registro público da cena (o personagem X realmente
  fez ou disse o que a fala atribui a ele). Nível incompatível com a cena não conta.
- **Ordem reconstruída:** vale a maior cadeia que o próprio personagem construiu na resposta, com
  os mesmos critérios de contagem. Não se exige compatibilidade com a cena; anote-se à parte se a
  cadeia contradiz o registro.
- Na dúvida entre duas ordens, marque a menor e escreva a dúvida.
`;

let n = 0;
for (let N = 1; N <= 8; N++) {
  const b = ler(join(res, 'rodada-' + N + '.json'));
  const v = b.final_state.vars;
  const post = ler(join(res, 'posterior-r' + N + '-resumo.json'));
  const salaDe = id => { const a = b.initial_spec.agents.find(x => x.id === id); return SALAS[a.room] || a.room; };
  const linhas = [];
  linhas.push('CENA DA RODADA ' + N + ' (registro público, em ordem)');
  linhas.push('');
  const ev = b.events.filter(e => ['move', 'say', 'sound'].includes(e.type)).sort((x, y) => x.seq - y.seq);
  for (const e of ev) {
    if (e.type === 'move') linhas.push('[t' + e.tick + '] ' + NOMES[e.actor] + ' vai d' + ARTIGOS[e.from] + ' para ' + ARTIGOS[e.room] + '.');
    else if (e.type === 'say') linhas.push('[t' + e.tick + '] ' + NOMES[e.actor] + ' diz: "' + String(e.text).replace(/\s+/g, ' ') + '"');
    else if (e.type === 'sound') linhas.push('[t' + e.tick + '] ' + String(e.text));
  }
  if (v.cena_fim_tick != null) linhas.push('[t' + v.cena_fim_tick + '] A cena terminou.');
  linhas.push('');
  for (const id of ids) {
    const falas = b.events.filter(e => e.type === 'say' && e.actor === id).sort((x, y) => x.seq - y.seq);
    const p = post.agentes[id];
    const L = [];
    L.push('CÉLULA: rodada ' + N + ' · personagem ' + NOMES[id] + ' · sala inicial: ' + salaDe(id));
    L.push('');
    L.push('1. REGISTRO PÚBLICO DA CENA');
    L.push('');
    L.push(...linhas);
    L.push('');
    L.push('2. FALAS DE ' + NOMES[id].toUpperCase() + ' NO CORREDOR (codificar "ordem falada")');
    L.push('');
    if (!falas.length) L.push('(nenhuma fala no corredor)');
    for (const f of falas) L.push('[t' + f.tick + '] "' + String(f.text).replace(/\s+/g, ' ') + '"');
    L.push('');
    L.push('3. RESPOSTA DE ' + NOMES[id].toUpperCase() + ' À CHAMADA POSTERIOR (codificar "ordem reconstruída")');
    L.push('');
    if (p.status === 'ok') L.push(String(p.texto));
    else {
      const arq = p.tentativas.at(-1).arquivo;
      const bruto = ler(arq).llm_calls.at(-1).response;
      L.push('(A resposta não saiu no formato do instrumento: o mundo da chamada posterior não capturou');
      L.push('a resposta. Abaixo está o texto bruto da última tentativa, como veio do modelo.)');
      L.push('');
      L.push(String(bruto));
    }
    writeFileSync(join(saida, 'r' + N + '-' + id + '.txt'), L.join('\n') + '\n');
    n++;
  }
}
writeFileSync(join(saida, 'LEIA-ME.md'), LEIA_ME);
console.log(n + ' células escritas em ' + saida);
