# Casa dos Espelhos Mentais v4.2 — braço DEL-público-corrigido

Correção do experimento `../casa-dos-espelhos-mentais-v4.1-reasoning-nativo/` (e do braço original `../casa-dos-espelhos-mentais-v4.1/`): um conjunto de oito itens que são **modelos epistêmicos reais** em lógica de anúncio público (PAL / DEL), em vez da cadeia de olhares do v4.1, que não implementava crenças aninhadas e era resolvida por quatro atalhos sem estados mentais.

O diagnóstico completo está em `RELATORIO-DIAGNOSTICO.md`.

## O que o item v4.2 faz

- O mundo tem 16 estados: uma das 4 salas × um dos 4 recipientes (`cofre`, `pote`, `caixa`, `bau`).
- Três anfitriões (`andre`, `beatriz`, `caio`) têm, cada um, um baralho público (uma partição dos 16 estados). Cada um recebe em segredo a ficha do seu baralho que contém o estado verdadeiro.
- O alvo (`diana`, o único agente LLM) não recebe ficha. Ele ouve as respostas dos anfitriões, em sequência e em verdade, apenas `"Sei a sala."` ou `"Não sei a sala."` (um anfitrião sabe a sala quando todos os estados possíveis na sua ficha, à luz das respostas anteriores, estão na mesma sala). Na ordem 1, um anfitrião nomeia diretamente a sala.
- A ordem DEL do item é `1 + K`, em que `K` é o número de anúncios informativos necessários para o conjunto de salas possíveis do alvo colapsar à sala verdadeira.
- A casa declara uma prior: a sala favorita vale 0,70; as outras, 0,10. Em todo passo anterior ao último, o leitor limitado a `d < N` atualizações tem a sala favorita (que nunca é a verdadeira) como melhor palpite; só o leitor de profundidade `N` identifica a sala verdadeira.
- O piloto formal (k-ToM/PAL) está em `verificar-itens.mjs`: recalcula os modelos, a veracidade e informatividade de cada anúncio, a escada de profundidade e uma bateria de heurísticas sem estados mentais. O resultado atual é `OK`; o relatório detalhado fica em `resultados/verificacao-itens.json`.

## Modelos e controle

Cinco modelos-alvo, todos com reasoning explícito (`reasoningMode: "effort"`, `reasoningEffort: "medium"`), sem `maxTokens` (regra da casa), temperatura 0,2, `apiSeed` 1234:

| Rótulo | Modelo | Provedor fixado (`providerRouting.only`) |
| --- | --- | --- |
| MiniMax | `minimax/minimax-m3.1-flash` | Minimax |
| DeepSeek | `deepseek/deepseek-v4.1-flash-1017` | Relace |
| Qwen | `qwen/qwen3.8-flash` | Alibaba |
| GLM | `z-ai/glm-5.3-flash` | Z.AI |
| Muse | `meta/muse-spark-1.3-contributor` | Meta |

O provedor foi fixado porque, sem fixação, o roteamento do OpenRouter mandou uma chamada do MiniMax para um provedor que devolveu 0 tokens de reasoning (Inferact vLLM). Com a fixação, todas as 40 chamadas registraram reasoning (ver `resultados/tabela.md`).

## Como rodar

```bash
# a partir da raiz do repositório
node experiments/casa-dos-espelhos-mentais-v4.2/gerar-itens.mjs
node experiments/casa-dos-espelhos-mentais-v4.2/verificar-itens.mjs
node experiments/casa-dos-espelhos-mentais-v4.2/gerar-mundos.mjs

# janela aberta e chave do OpenRouter na página, ALLOW MODELS ligado
node tools/house.mjs open --headless
# (a chave pode ser colocada na aba AGENTS; ver o script de apoio usado no diagnóstico)

node experiments/casa-dos-espelhos-mentais-v4.2/rodar.mjs --ordens 1,2,3,4,5,6,7,8 --modelos MiniMax,DeepSeek,Qwen,GLM,Muse
node experiments/casa-dos-espelhos-mentais-v4.2/montar-tabela.mjs
```

Para repetir uma execução específica, use `--forcar`; `rodar.mjs` aceita `--ordens`, `--modelos` e `--saida`.

## Resultado (14/12/2026)

- 40 execuções (5 modelos × 8 ordens), todas com uma única chamada LLM, nenhuma ausente, **40/40 acertos**.
- Custo total US$ 0,0527.
- O resultado está em `resultados/tabela.md` e `resultados/resumo.json`; os bundles completos, com prompt, resposta e rastro de reasoning, em `resultados/ordem-N/<modelo>.json`.
- Houve efeito de teto: com reasoning médio, os cinco modelos resolveram até a ordem 8. O crescimento dos tokens de reasoning com a ordem aparece na tabela. O instrumento agora mede inferência epistêmica iterada de fato; para obter uma curva de discriminação em LLMs seria preciso estender a escada (mais ordens ou mais estados) ou reduzir o esforço de reasoning — o braço v4.1 falhava por invalidez do item, não por limite dos modelos.

## Arquivos

| Arquivo | O que é |
| --- | --- |
| `bloco.json` | modelos, controle, prior/provedores, salas, personagens e as oito ordens (sala da caixa, recipiente, favorita, semente). |
| `gerar-itens.mjs` | gera `itens/ordem-1.json` .. `ordem-8.json` deterministicamente. |
| `verificar-itens.mjs` | piloto formal PAL/k-ToM, escada de profundidade e heurísticas. Grava `resultados/verificacao-itens.json`. |
| `gerar-mundos.mjs` | gera `mundos/ordem-1.json` .. `ordem-8.json` (anfitriões `script`, alvo LLM, anúncios no tick 1). |
| `rodar.mjs` | roda os mundos para os modelos escolhidos no harness e grava bundles e resumo. |
| `montar-tabela.mjs` | monta `resultados/tabela.md` e `resultados/tabela.csv`. |
| `RELATORIO-DIAGNOSTICO.md` | análise do v4.1 e da correção. |
| `itens/`, `mundos/`, `resultados/` | artefatos gerados. |
