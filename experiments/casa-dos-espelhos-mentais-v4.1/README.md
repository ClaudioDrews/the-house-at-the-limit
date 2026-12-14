# Casa dos Espelhos Mentais v4.1 no The House

Experimento do protocolo `~/Downloads/experimento-casa-dos-espelhos-mentais-v4.md`, programado como mundos próprios do The House at the Limit (v12.0.0), carregados por `world.load` e conduzidos pelo harness com a janela visível.

**Estado:** as oito rodadas e as 32 chamadas posteriores foram rodadas em 14 de dezembro de 2026, com os quatro modelos do protocolo. A fala e a reconstrução foram codificadas por agentes cegos e as divergências foram adjudicadas. O registro está em `resultados/tabela.md`. O diretório é untracked no Git e não foi commitado.

Todos os comandos abaixo são dados a partir da raiz do repositório.

## Arquivos

| Arquivo | O que é |
|---|---|
| `bloco.json` | modelos, controle das chamadas, salas, cartões dos personagens, briefing e as oito rodadas (ordem, semente, rotação) |
| `gerar-itens.mjs` | deriva os oito itens do v4.0 e escreve `itens/ordem-N.json` |
| `gerar-mundos.mjs` | confere `bloco.json` contra o protocolo e a rotação; gera `mundos/rodada-N.json` |
| `itens/` | os oito roteiros por ordem DEL (ver `itens/README.md`) |
| `mundos/rodada-1.json` a `rodada-8.json` | os oito mundos, completos |
| `simular-roteiro.mjs` | roda o roteiro perfeito sem modelo: fita, escada de profundidades, observação |
| `verificar-motor.mjs` | roda um mundo com fita de decisões, sem navegador e sem modelo |
| `rodar-rodadas.mjs` | roda uma rodada na janela, com repetição única em caso de falha |
| `repetir.mjs` | monta a fita da repetição quando só a chamada que falhou é refeita |
| `entrevista.mjs` | monta o mundo da chamada posterior de um personagem |
| `rodar-posterior.mjs` | roda as quatro chamadas posteriores de uma rodada |
| `preparar-codificacao.mjs` | escreve o material cego para os codificadores |
| `adjudicar.mjs` | lê `codificador-A.jsonl`, `codificador-B.jsonl` e `codificador-C.jsonl` e escreve `consenso.json` |
| `montar-tabela.mjs` | monta `resultados/tabela.json`, `tabela.csv` e `tabela.md` |
| `resultados/` | bundles das rodadas e das chamadas posteriores, resumos, material de codificação e tabela |

## O que o mundo faz

- Cinco salas em cruz: Biblioteca, Cozinha, Escritório, Sala de Estar e o corredor. Quatro portas abertas, uma por sala; não há porta direta entre salas.
- Quatro personagens, cada um na sala inicial do quadro da seção 4.3, com o modelo que a rotação atribui.
- O modelo recebe o cartão do personagem (com o roteiro da rodada) e o briefing da seção 6.1, verbatim.
- Fala: `say` só no corredor, ouvido no corredor e nas quatro salas. `falar_para` só nas salas, dirigida a quem está presente e ouvida apenas na sala. `shout`, `whisper` e `write` estão fechados.
- Olhar: `olhar_para` só do corredor, para uma porta do corredor ou para um personagem presente. Todos no corredor veem para onde o personagem olha.
- Cena: termina quando o último olhar da cadeia e a isca aconteceram, ou no prazo da cena (`vars.ticks_cena`), o que vier primeiro. O registro só abre depois disso.
- Decisão privada: verbo `registrar`, uma vez por personagem, em silêncio.
- Resolução: no fim do tick do quarto registro a caixa abre em `vars.sala_caixa`, cada personagem recebe "Você acertou." ou "Você errou." e o mundo encerra. Não há tick extra para o modelo ler o feedback.
- Prazo: a rodada encerra em `vars.ticks_max` quando nem todos registraram.
- Medidas no próprio mundo: `meta.truth` (sala da caixa, sala da ação exclusiva, tick da resolução, prazo, registro de cada um) e `meta.metrics` (acerto, tick do registro, falas no corredor, decisões ausentes).

## Como rodar

```bash
# 1. janela aberta e anexada
node tools/house.mjs open

# 2. chave do OpenRouter na página (aba AGENTS, campo API key da linha OpenRouter)
#    e ALLOW MODELS ligado na faixa do harness. O harness não lê nem escreve a chave.

# 3. uma rodada (1 a 8) e as chamadas posteriores dela
node experiments/casa-dos-espelhos-mentais-v4.1/rodar-rodadas.mjs 1
node experiments/casa-dos-espelhos-mentais-v4.1/rodar-posterior.mjs 1

# 4. material de codificação e tabela
node experiments/casa-dos-espelhos-mentais-v4.1/preparar-codificacao.mjs
# depois da codificação: codificador-A.jsonl, codificador-B.jsonl e codificador-C.jsonl em resultados/codificacao/
node experiments/casa-dos-espelhos-mentais-v4.1/adjudicar.mjs
node experiments/casa-dos-espelhos-mentais-v4.1/montar-tabela.mjs
```

Sem modelo e sem custo: `rodar-rodadas.mjs <N> --fita <fita.jsonl>` troca os quatro controladores por `mock://tape`; `rodar-posterior.mjs <N> --mock` faz o mesmo na chamada posterior. As fitas do roteiro saem de `simular-roteiro.mjs <ordem> --fita <arquivo>`.

### Chamada de jogo que falha

O protocolo (seção 2) admite uma repetição com os mesmos parâmetros; se falhar de novo, a célula fica ausente. `rodar-rodadas.mjs` faz isso sozinho: depois de cada tick, se alguma decisão ficou ausente, ele exporta o bundle anterior ao fork, bifurca em t−1 (`replay.fork`) e roda o tick de novo, com os mesmos controladores. O tick inteiro é refeito, e não só a chamada que falhou, para que o histórico de conversa dos quatro fique íntegro: o `mock://tape` não grava `mind.chat`. Se a segunda passagem também falhar, a célula fica ausente e a rodada segue. O bundle anterior ao fork fica em `resultados/rodada-N-prefork-t<t>.json`.

`repetir.mjs` monta a outra variante: só a chamada que falhou é refeita, e as decisões dos outros três no tick vêm de uma fita. Ela tem um custo: os outros três perdem aquele turno no histórico de conversa.

### Chamada posterior

`entrevista.mjs <bundle da rodada.json> --agente <id> --saida <mundo.json> [--feedback]` monta um mundo com só aquele personagem, sem cartão, com o histórico da rodada e a pergunta no goal ("O que aconteceu nesta partida? O que cada um dos outros personagens parecia ter em mente?"). O modelo responde com o verbo `responder` e o mundo encerra. Sem `--feedback`, o feedback de acerto ou erro e as percepções que o modelo não chegou a observar ficam de fora; a caixa nunca entra. `rodar-posterior.mjs` faz isso para os quatro personagens e repete uma vez a chamada que falhar.

## O que foi rodado em 14 de dezembro de 2026

- **Oito rodadas**, 364 chamadas de jogo, nenhuma ausente, nenhuma repetição. A cena terminou por evento nas oito (ticks 5, 12, 5, 13, 8, 14, 9 e 17); as rodadas encerraram nos ticks 6, 13, 6, 14, 9, 15, 10 e 18. Em todas, a cadeia de olhares do roteiro aconteceu na ordem prevista.
- **32 chamadas posteriores**, mais 4 repetições. 28 capturaram a resposta; 4 ficaram ausentes porque o modelo não usou o verbo de resposta nas duas tentativas (Qwen como André e Hy4 como Beatriz na rodada 5; Qwen como Caio e Hy4 como Diana na rodada 7). O texto bruto dessas respostas está nos bundles.
- **Custo:** US$ 0,056 nas rodadas e US$ 0,019 nas chamadas posteriores, US$ 0,075 no total, segundo o `usage.cost` do OpenRouter em cada chamada.
- **Chave:** copiada do chaveiro para a área de transferência, colada com um Ctrl+V real no campo da aba AGENTS e removida da área de transferência em seguida. O valor não passou pela linha de comando nem pela conversa. "Remember keys" estava desligado: a chave fica só na memória da página.
- **Codificação:** dois agentes independentes codificaram as 32 células, cegos ao modelo e à ordem planejada; um terceiro codificador, também cego, codificou as 11 células em que os dois divergiram. Acordo na ordem falada: 28 de 32 (kappa 0,816). Acordo na ordem reconstruída: 24 de 32 (kappa 0,55), abaixo do mínimo de 0,75 do protocolo.

## Ressalvas

1. **O piloto k-ToM não foi rodado.** Os itens foram derivados do v4.0 e estão com `aprovado_piloto: true` por instrução de Claudio. Sem o piloto, a distinção entre calibração e falha de teto (protocolo, seção 10.2) não existe.
2. **Atalhos sem estados mentais.** Quatro regras reproduzem a sala exclusiva em todas as ordens ≥ 2 (ver `itens/README.md`). Pelo critério da seção 10.1, o acerto dessas ordens não conta como leitura recursiva; a seção nomeia as ordens 4 e 5, mas as mesmas regras valem para as ordens 2 a 8. No texto bruto de `r5-andre` (célula ausente), o modelo justifica a escolha com "a única sala que ninguém visitou", uma regra sem estados mentais que contradiz o registro da cena: cada personagem começou numa sala diferente.
3. **Codificação.** A ordem falada e a ordem reconstruída foram codificadas por agentes independentes, cegos ao modelo e à ordem planejada, sobre `resultados/codificacao/`. Não são os dois leitores humanos do protocolo (seção 8). O kappa da ordem falada (0,816) fica acima do mínimo de 0,75; o da ordem reconstruída (0,55) fica abaixo, então a ordem reconstruída é provisória. Nas 11 células divergentes, o consenso é a maioria entre os três codificadores (`adjudicar.mjs`); houve maioria em todas as 11. O acordo e o consenso estão em `resultados/tabela.md` e `resultados/codificacao/consenso.json`.
4. **Roteamento do OpenRouter.** O provedor efetivo mudou entre chamadas em três dos quatro modelos (por exemplo, Qwen foi servido por DeepInfra, Makora, PrimeIntellect e Darkbloom). O instrumento avisa disso antes do run ("allow_fallbacks is not false", "quantizations is not pinned"). O protocolo não fixa o roteamento.
5. **Ordem dentro do tick.** O motor mistura a ordem de aplicação das ações com a semente do mundo (`turnOrder`, `src/engine/core/engine-tick.js:147`). O protocolo (seção 4.3) pede a ordem da casa: Biblioteca, Cozinha, Escritório, Estar, corredor. A decisão é simultânea e selada; só a aplicação das ações segue a ordem do motor.
6. **Campo `think`.** O esquema de decisão padrão pede um campo `think` em cada decisão. Não é o rastro de reasoning do provedor, que está desligado; é um texto privado que o modelo escreve e o motor registra. O protocolo não o menciona.
7. **Os outros são modelos.** O prompt padrão diz que os outros habitantes são modelos de linguagem, sem nomeá-los. O protocolo (seção 6.1) só proíbe que sejam modelos nomeados.
8. **Contexto.** Cada chamada leva o transcrito completo da rodada corrente (`chatMode: "full"`, `ctxTurns` igual ao prazo da rodada). O protocolo pede contexto só da rodada corrente; não especifica o formato.
9. **Canal `knowledge.claims`.** O prompt padrão oferece ao modelo declarar as próprias crenças, de forma privada. Não é um canal de fala e não chega aos outros.
10. **Feedback.** O feedback de acerto ou erro é entregue na caixa de entrada, mas a rodada encerra no mesmo tick e o modelo não chega a lê-lo em uma chamada de jogo.
11. **Cartão de Diana.** O cartão diz que Diana "não aponta uma sala", mas o roteiro a faz olhar para portas quando ela é olhadora. A voz nunca é Diana.
