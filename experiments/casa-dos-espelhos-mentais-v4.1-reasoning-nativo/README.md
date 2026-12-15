# Casa dos Espelhos Mentais v4.1 — braço reasoning-nativo

Repetição do experimento de `../casa-dos-espelhos-mentais-v4.1/` (14 de dezembro de 2026) com uma única mudança de fator: **o reasoning padrão de cada modelo fica ligado e não há teto de saída**. Mesmo protocolo (`~/Downloads/experimento-casa-dos-espelhos-mentais-v4.1.md`), mesmos quatro modelos, mesmas oito rodadas, sementes, rotação, itens, cartões e briefing.

**Estado:** preparado em 14 de dezembro de 2026. Nenhuma rodada rodada ainda. A primeira rodada calibra o tempo limite.

## O que muda em relação ao braço original

| | Original (`v4.1`) | Este braço |
|---|---|---|
| `reasoningMode` | `disabled` (`reasoning: {enabled:false}`) | `default`: o campo `reasoning` não é enviado; o provedor usa o comportamento nativo do modelo |
| `maxTokens` | 1024 | **nenhum** (o campo não é enviado) |
| `timeout` | não declarado (300 s, padrão da casa) | 300 s, declarado, calibrado na rodada 1 |
| Rastro de raciocínio | não lido | registrado pela casa em cada chamada; a codificação continua sobre a fala e a chamada posterior |
| Id do protocolo no mundo | `casa-dos-espelhos-mentais-4.1` | `casa-dos-espelhos-mentais-4.1-reasoning-nativo` |

Tudo o mais nos mundos é idêntico ao original (conferido com diff de `mundos/rodada-1.json`). O prompt que o modelo recebe não muda.

Esses desvios contrariam o protocolo (seções 1, 2 e 9, que pedem reasoning desligado e `maxTokens` 1024). Estão declarados em `bloco.json`, campo `desvios_do_protocolo`, e `gerar-mundos.mjs` aceita só esses.

Os quatro modelos anunciam `reasoning` nos `supported_parameters` do OpenRouter (consulta pública em 14/12/2026). Se cada um raciocina de fato no modo nativo, aparece nos `reasoning_tokens` da rodada 1.

## Guardas contra teto de saída

- `gerar-mundos.mjs` recusa um `bloco.json` com `maxTokens` ou com `reasoningMode: "disabled"`.
- `rodar-rodadas.mjs` recusa rodar se algum controlador do mundo ou da página tiver `maxTokens` ou reasoning desligado, e se a casa emitir o aviso `output_cap_with_reasoning` (`providers.preflight`).
- `rodar-posterior.mjs` faz a mesma recusa no controlador da chamada posterior.

## Calibração do tempo limite (rodada 1)

O tick espera os quatro modelos; uma chamada que passa de `timeout` vira decisão ausente (`timeout`), e o script repete o tick uma vez. Ao fim de cada rodada, `rodada-N-resumo.json` traz `calibracao_timeout`: por modelo, latência p50/p90/máxima, a razão máxima/timeout, os timeouts, os `finish_reason` e os `reasoning_tokens`. O console imprime o mesmo resumo.

Critério para a rodada 1: se a latência máxima passar de metade do timeout (150 s), ou houver qualquer timeout, sobe-se o `timeout` em `bloco.json` (e regeneram-se os mundos) antes da rodada 2. Uma calibração feita depois da rodada 1 vale para as oito; se a rodada 1 tiver timeout, ela é refeita com o valor novo. O tempo de espera do harness acompanha (`max(900 s, timeout + 300 s)`).

## Como rodar

A partir da raiz do repositório:

```bash
# 1. janela aberta e anexada
node tools/house.mjs open

# 2. na página: chave do OpenRouter na aba AGENTS e ALLOW MODELS ligado na faixa do harness

# 3. rodada 1 e as chamadas posteriores dela
node experiments/casa-dos-espelhos-mentais-v4.1-reasoning-nativo/rodar-rodadas.mjs 1
node experiments/casa-dos-espelhos-mentais-v4.1-reasoning-nativo/rodar-posterior.mjs 1
```

Os resultados vão para `resultados/` desta pasta. O resto (codificação, adjudicação, tabela) segue o README do braço original; os scripts são os mesmos.

## Arquivos

Os mesmos do braço original (ver `../casa-dos-espelhos-mentais-v4.1/README.md`), com estas diferenças:

- `bloco.json`: `controle` sem `maxTokens`, com `reasoningMode: "default"` e `timeout: 300`; campos `braco` e `desvios_do_protocolo`.
- `gerar-mundos.mjs`: aceita os desvios declarados, recusa teto e reasoning desligado, escreve `timeout` no controlador.
- `rodar-rodadas.mjs`: as guardas acima e o bloco `calibracao_timeout`.
- `rodar-posterior.mjs`, `entrevista.mjs`: a guarda e os comentários.
- `mundos/`: regenerados por `gerar-mundos.mjs`.
