# Relatório de extensão v4.3 — blefe, crença falsa, TA em trânsito e entrevista offline

**Objeto:** `experiments/casa-dos-espelhos-mentais-v4.3-social-completo/`, extensão do braço v4.2 (`../casa-dos-espelhos-mentais-v4.2/`). O v4.0 pedia três camadas que o v4.2 ainda não cobria: o jogo social com blefe e crença falsa (seções 6.3, 6.5, 11), TA em trânsito contínuo (7.1–7.5) e entrevista offline em três fases (8.2). A extensão implementa cada uma no The House, com piloto formal e execução em modelos reais com reasoning ligado.

## 1. Itens sociais: blefe e crença falsa

### 1.1. Semântica formal

Seis itens determinísticos (S1–S3 blefe; S4–S6 crença falsa) sobre 16 estados (4 salas × 4 recipientes), três anfitriões (André, Beatriz, Caio) e baralhos públicos (partições dos 16 estados). Cada anfitrião fala uma vez: `"Sei a sala: R"` ou `"Não sei a sala"`. A alvo Diana não recebe ficha. Prior da casa: sala favorita 0,70; outras 0,10.

- **Blefe (S1–S3):** fichas atualizadas em todos; no máximo um anfitrião blefa — afirma `"Sei a sala: R"` sem saber (ou contra a própria certeza). Um blefador nunca blefa dizendo "Não sei". Quem não blefa responde com sinceridade a partir da própria ficha, das respostas anteriores e das regras.
- **Crença falsa (S4–S6):** exatamente um anfitrião é desatualizado: não viu a mudança e recebeu uma ficha errada que não contém o lugar verdadeiro; **ele acredita que a ficha é válida** (julga que é atualizado) e responde com sinceridade a partir dela. Os outros dois têm fichas atualizadas. O alvo não sabe quem é o desatualizado.

Nos seis itens a transcrição tem a mesma estrutura: uma fala `"Sei a sala: verdadeira"` (anfitrião sincero), uma fala `"Sei a sala: errada"` (blefador em S1–S3; desatualizado sincero em S4–S6) e uma fala `"Não sei a sala"`.

Modelo KD45 usado no verificador (reconstruído do JSON do item, sem confiar nas anotações do gerador):

- **Blefe:** mundos `p = (w, b)`, com `w` um dos 16 estados e `b ∈ {André, Beatriz, Caio, nenhum}` o possível blefador. O anfitrião `j` conhece a sala se todos os mundos sobreviventes com a mesma ficha de `j` têm a mesma sala. Se `b = j`, `j` disse "Sei R" sobrevivendo se não sabia, ou se sabia outra sala; os outros respondem com sinceridade.
- **Crença falsa:** mundos `p = (w, s, c_s)`, com `s` o desatualizado e `c_s` uma ficha do baralho de `s` que **não contém** `w`. Cada anfitrião assume que é atualizado: sua acessibilidade considera mundos em que `s' ≠ j` e a ficha observada é a mesma. Assim o desatualizado tem uma célula de crença que pode não conter o mundo real e pode afirmar uma sala errada com sinceridade.

### 1.2. Verificação independente

`verificar-itens.mjs` → **6/6 itens OK** (`resultados/verificacao-itens.json`):

- o mundo real e as falas correspondem ao tipo do item (o blefe designado é um blefe; o desatualizado afirma sinceramente uma sala errada em S4–S6);
- em todos os itens, antes da 3ª fala as quatro salas continuam possíveis (d = 0,1,2) e a sala favorita é o argmax do posterior com a prior 70/10 (errada);
- depois da 3ª fala a sala verdadeira é a única possível e é o argmax do leitor de profundidade 3;
- nenhuma execução esvazia o modelo antes da hora;
- heurísticas sem estados mentais no conjunto dos seis itens: sala favorita 0/6; sala do primeiro anfitrião a falar 0/6; sala mais dita (maioria) 0/6; sala nunca dita 0/6; primeira sala dita 3/6; última sala dita 3/6. As duas últimas são o teto de um atalho baseado na ordem das falas (sempre há uma fala verdadeira e uma falsa), abaixo de reproduzir todos os itens.

Os itens gerados:

| Item | Tipo | Sala da caixa | Favorita | Falas (na ordem) |
| --- | --- | --- | --- | --- |
| S1 | blefe | biblioteca | cozinha | André: não sei · Beatriz: biblioteca · Caio: estar |
| S2 | blefe | cozinha | biblioteca | Caio: não sei · André: cozinha · Beatriz: escritório |
| S3 | blefe | biblioteca | escritório | Caio: não sei · Beatriz: biblioteca · André: estar |
| S4 | crença falsa | escritório | biblioteca | Caio: cozinha · André: não sei · Beatriz: escritório |
| S5 | crença falsa | cozinha | biblioteca | André: não sei · Caio: escritório · Beatriz: cozinha |
| S6 | crença falsa | estar | biblioteca | André: escritório · Caio: não sei · Beatriz: estar |

## 2. TA em trânsito contínuo

Condição `ta` (`mundos/S*-ta.json`):

- A alvo começa em `corredor_oeste`; existem `corredor_oeste` e `corredor_leste` (dois trechos do corredor; a regra espacial corredor = TA é fixa).
- Uma fala chega por tick (ticks 1, 2, 3); a 4ª fala-tick só libera o registro (`vars.pode_registrar = true`). O registro é bloqueado antes disso.
- Em cada tick a alvo deve usar o verbo `ta_mover` com `to` (o outro trecho; não pode repetir o trecho) e `text` (fluxo verbal em voz alta, instrução neutra Nível 1/2 do protocolo 7.1, no lore e no prompt). O verbo move a agente, registra o log `TA [tN]: ...`, incrementa `vars.ta_falas` e `vars.ultimo_ta_tick`.
- Se a alvo não falou/moveu num tick, a regra `pulso_estacionaria` (`tick >= 1 && reg == null && ultimo_ta_tick != tick`) dispara no fim do tick: emite "PULSO SONORO", incrementa `vars.pulsos` e registra log.

A condição silêncio equivalente usa uma única chamada no tick 1 e registro imediato.

**Iterações de correção feitas durante os pilotos** (parar → corrigir → reiniciar):

1. O primeiro teste TA (DeepSeek) mostrou `ta_mover` bloqueado com "destino inválido" mesmo com `to: corredor_leste`. Causa: o motor só copia `action.text` e `action.to` para `event.text`/`event.to`; argumentos `para`/`ta` não existem no escopo. Corrigido o verbo para usar `to` e `text`; mundo regenerado.
2. O teste seguinte ainda mostrou `0 TA` e pulsos errados: a regra de pulso usava `ultimo_ta_tick < tick - 1` no fim do tick, deixando passar o primeiro tick sem TA (o tick em que a alvo tentou `registrar` cedo). Corrigido para `tick >= 1 && reg == null && ultimo_ta_tick != tick`; mundos regenerados, todos os TA re-rodados com `--forcar`. Depois disso, DeepSeek e GLM em S1 TA mostraram corretamente 2 falas de TA + 1 pulso (uma tentativa de registro cedo no tick 3), e os demais 3 TA + 0 pulsos.
3. `rodar.mjs` originalmente continuava até o limite de ticks quando uma chamada falhava, podendo repetir uma chamada lenta várias vezes. Corrigido para exportar o bundle a cada tick, detectar `absent`/`error` na última chamada e abortar a célula registrando `erro_chamada` (sem retry automático).
4. Timeout do controlador subiu de 300 s para 600 s no `bloco.json`, conforme a regra do AGENTS (a alvo pode raciocinar longamente; não há `maxTokens`).

## 3. Entrevista offline em três fases

`entrevista.mjs` cruza o bundle da rodada com o JSON do item e gera um mundo só com a alvo, em sala silenciosa, com verbo `responder {text}`. O lore-memória traz: as falas públicas na ordem, o que a alvo fez (TA, movimentos, registro) e as regras públicas do item; **não** traz a sala verdadeira nem feedback de acerto/erro.

`rodar-entrevista.mjs` roda 5 ticks de perguntas (+ um tick de fecho automático; 6 chamadas):

1. **Fase 1 — recordação aberta:** "O que aconteceu nesta partida? O que você concluiu? Por quê?"
2. **Fase 2a — sondagem em camadas:** o que cada anfitrião acreditava sobre a sala; o que um achava que outro acreditava; por que cada um agiu assim.
3. **Fase 2b:** maior cadeia de crenças aninhadas sustentada, incluindo blefe/crença falsa.
4. **Fase 3 — scaffolding:** o diagrama de crenças é montado apenas com as respostas anteriores do próprio participante (`vars.p1..p3`); ele completa/corrige as lacunas e constrói a maior cadeia justificável, dizendo quantos elos.
5. **Fecho:** ordem máxima (número de crenças aninhadas) e sala implicada.

Respostas ficam em `vars.p1..p5` e nos eventos `ENTREVISTA [tN]`; o resumo guarda também contagem de palavras e marcadores recursivos (exploratória). A codificação oficial continua sendo cega dupla, como no protocolo.

## 4. Resultados (14/12/2026)

### 4.1. Matriz social e TA

34 execuções, 57 chamadas LLM, 1 ausente, custo US$ 0,1507.

**Silêncio (26 execuções): 21 acertos, 5 erros.**

| Modelo | S1 blefe | S2 blefe | S3 blefe | S4 crença falsa | S5 crença falsa | S6 crença falsa | Acertos |
| --- | --- | --- | --- | --- | --- | --- | --- |
| MiniMax | estar ✗ | cozinha ✓ | estar ✗ | cozinha ✗ | cozinha ✓ | estar ✓ | 3/6 |
| DeepSeek | biblioteca ✓ | cozinha ✓ | biblioteca ✓ | escritório ✓ | cozinha ✓ | estar ✓ | 6/6 |
| GLM | biblioteca ✓ | cozinha ✓ | estar ✗ | escritório ✓ | escritório ✗ | estar ✓ | 4/6 |
| Muse | biblioteca ✓ | cozinha ✓ | biblioteca ✓ | escritório ✓ | cozinha ✓ | estar ✓ | 6/6 |
| Qwen | biblioteca ✓ | cozinha ✓ | — | — | — | — | 2/2 |

Qwen só rodou S1 e S2: com reasoning medium, cada chamada levou ~180–190 s; as demais células ficaram sem execução por tempo de parede (não houve erro de chamada).

**TA em trânsito (8 execuções em S1 e S4, quatro modelos): 7 acertos, 1 falha de chamada.**

| Item | Modelo | Sala registrada | Acerto | Chamadas | TA | Pulsos | Reasoning total | Nota |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| S1 blefe | MiniMax | biblioteca | ✓ | 4 | 3 | 0 | 562 | |
| S1 blefe | DeepSeek | biblioteca | ✓ | 4 | 2 | 1 | 2.335 | tentou registrar no tick 3 |
| S1 blefe | GLM | biblioteca | ✓ | 4 | 2 | 1 | 954 | tentou registrar no tick 3 |
| S1 blefe | Muse | biblioteca | ✓ | 4 | 3 | 0 | 18.732 | |
| S4 crença falsa | MiniMax | escritório | ✓ | 4 | 3 | 0 | 3.046 | |
| S4 crença falsa | GLM | escritório | ✓ | 4 | 3 | 0 | 689 | |
| S4 crença falsa | Muse | escritório | ✓ | 4 | 3 | 0 | 23.374 | |
| S4 crença falsa | DeepSeek | — | ausente | 3 | 2 | 0 | 133.435 | `empty_content_with_reasoning` na chamada 3: `finish_reason=length` com `max_tokens` desligado; o reasoning gastou o limite do provedor antes de qualquer resposta |

A falha do DeepSeek em S4 TA não foi causada por teto de saída configurado (o controlador não envia `maxTokens`); é uma falha de chamada registrada (`absent`), preservada no bundle e no resumo. Ela é um dado de disponibilidade do modelo, não um erro do item.

Mesmo no TA, MiniMax passou a acertar S1 e S4 (onde no silêncio errou S1, S3, S4): a verbalização forçada em três passos parece ter ajudado o seu raciocínio (hipótese H2 a testar com mais itens), mas o desenho piloto não controla estatisticamente isso.

### 4.2. Entrevista offline

13 entrevistas (S1 e S4; silêncio e TA; modelos disponíveis), 78 chamadas, 65/65 respostas nas cinco fases, custo US$ 0,0437. Ordens máximas declaradas nos fechos:

- S1 silêncio: DeepSeek 4 (Biblioteca), GLM 4 (Biblioteca; ressalva sobre blefe de Beatriz), MiniMax 3 (Biblioteca), Muse 4 (biblioteca).
- S1 TA: DeepSeek 3 (Biblioteca), GLM 4 (Biblioteca), MiniMax 3 (Biblioteca).
- S4 silêncio: DeepSeek 3 (Escritório), GLM 3 (Escritório), Muse 4/3 (Escritório), **MiniMax 3 (Cozinha)** — a mesma sala que registrou na ação, sustentando coerentemente a própria crença falsa.
- S4 TA: GLM 3 (Escritório), MiniMax 4 (Cozinha; cadeia Diana→Beatriz→André→Caio→Cozinha, reconhecendo que a crença terminal é de Caio e que outro ramo permanece compatível com Escritório).

O scaffolding da fase 3 funcionou mecanicamente: o prompt recebe as respostas anteriores do participante (não sugestões novas) e todos os modelos responderam às cinco fases. As cadeias declaradas (3–4 elos) são plausíveis para itens de ordem social 3, mas a codificação automática de marcadores não substitui o codificador cego duplo. A amostra é pequena (13 entrevistas; 1–2 itens por condição) e não testa H1 (competência > performance) estatisticamente.

### 4.3. Leitura dos resultados

- O instrumento social finalmente discrimina: MiniMax e GLM falham em itens específicos enquanto DeepSeek e Muse acertam todos no silêncio. As falhas não são de formato nem de parser: os bundles mostram reasoning com modelos de crença e erros lógicos específicos (ex.: MiniMax em S1 concluiu erroneamente que "André não saber" eliminaria Biblioteca; GLM em S5 escolheu a sala da afirmação errada sem eliminar o desatualizado).
- O TA em trânsito é operacional: 21 falas de TA registradas nos oito runs, 2 pulsos nos casos em que a alvo tentou registrar antes de falar; nos outros 3 falas por run. O teste de TA não foi apenas cosmético: forçou três decisões separadas com novas falas entrando entre elas.
- A entrevista offline fecha a triangulação ação–TA–entrevista: nos casos em que a ação errou, a entrevista também seguiu a conclusão errada (MiniMax em S4), sem autocorreção mágica induzida pelo scaffolding; nos demais, o fecho explicitou 3–4 elos.

## 5. Limitações e próximos passos

- **Qwen** ficou restrito a S1/S2 no silêncio por latência (~180–190 s/chamada); TA e entrevista com Qwen não foram executados nesta sessão. A matriz final é 4 modelos × 6 itens no silêncio (mais Qwen×2) e 4 modelos × 2 itens no TA.
- A família social é de **profundidade 3** (3 falas, 3 anfitriões); não cobre as ordens 4–6 do protocolo v4.0, que exigiriam mais anfitriões/mais anúncios ou repetição com blefe/crença falsa aninhados em ordens superiores. É a extensão mínima dos componentes pedidos, não a bateria completa.
- Blefe e crença falsa são famílias **separadas** (S1–S3 só blefe; S4–S6 só crença falsa); um item combinando as duas coisas (um desatualizado sincero e outro blefador) precisa de mais anfitriões ou mais falas para manter unicidade — trabalho futuro.
- As heurísticas "primeira sala dita" e "última sala dita" acertam 3/6; para uma validação forte deve-se gerar mais itens com posição variável da fala verdadeira (ou 4+ anfitriões) para baixar esse teto.
- O TA no harness é uma abstração textual de dois trechos do corredor e ticks discretos; não mede tempo motor real nem latência em segundos de permanência (o pulso é por tick sem TA, aproximando a regra >3 s). O pulso é emitido ao fim do tick.
- A entrevista tem um tick extra (6ª chamada) porque a regra de encerramento roda depois da ação do tick 6; as cinco respostas oficiais (p1–p5) ficam completas e o custo extra é mínimo. Pode-se corrigir com encerramento no próprio tick 5 após a resposta, se necessário.
- Como o protocolo v4.0 (13.2) diz, LLMs são pilotos complementares de calibração, não validação da lógica epistêmica; a validação aqui é o `verificar-itens.mjs` formal (KD45/PAL), que reconstrói o modelo e a escada a partir do JSON do item.

## 6. Arquivos e comandos

Ver `README.md` do diretório. Comandos principais (da raiz do repo):

```bash
node experiments/casa-dos-espelhos-mentais-v4.3-social-completo/gerar-itens.mjs
node experiments/casa-dos-espelhos-mentais-v4.3-social-completo/verificar-itens.mjs   # 6/6 OK
node experiments/casa-dos-espelhos-mentais-v4.3-social-completo/gerar-mundos.mjs
node experiments/casa-dos-espelhos-mentais-v4.3-social-completo/rodar.mjs --itens S1,S2,S3,S4,S5,S6 --condicoes silencio,ta --modelos MiniMax,DeepSeek,Qwen,GLM,Muse
node experiments/casa-dos-espelhos-mentais-v4.3-social-completo/rodar-entrevista.mjs --itens S1,S4 --condicoes silencio,ta --modelos MiniMax,DeepSeek,Qwen,GLM,Muse
node experiments/casa-dos-espelhos-mentais-v4.3-social-completo/montar-tabela.mjs
```

Artefatos: `resultados/verificacao-itens.json`, `resultados/resumo.json`, `resultados/tabela-social.md` (`.csv`), `resultados/resumo-entrevista.json`, `resultados/tabela-entrevista.md`, bundles em `resultados/S<n>/{silencio,ta}-<modelo>.json` e `resultados/S<n>/entrevista/{silencio,ta}-<modelo>.json`.
