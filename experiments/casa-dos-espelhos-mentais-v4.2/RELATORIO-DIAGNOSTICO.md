# Relatório de diagnóstico — por que o experimento v4.1 não testa ToM

**Objeto analisado:** `experiments/casa-dos-espelhos-mentais-v4.1-reasoning-nativo/` (e o braço original `../casa-dos-espelhos-mentais-v4.1/`), confrontado com o protocolo `~/Downloads/experimento-casa-dos-espelhos-mentais-v4.md` (v4.0).

**Resumo:** o v4.1 não falha em testar ToM por causa dos modelos; falha porque a cena e a codificação de ordem não contêm estados mentais. A “cadeia de olhares” é um relógio público determinístico: a sala da caixa é sempre a sala inicial de quem faz o último olhar, e quatro regras sem nenhum estado mental reproduzem essa sala em todas as ordens ≥ 2. O protocolo v4.0 já declara esse tipo de atalho como condição de refutação (seção 10.1 / 14.1). O v4.2 corrigido (`experiments/casa-dos-espelhos-mentais-v4.2/`) substitui a cena por um modelo epistêmico PAL/DEL real e é validado por um piloto formal; com raciocínio ligado, os cinco modelos pedidos acertam 40/40 das ordens 1–8.

---

## 1. O que o protocolo v4.0 exige do item

- **Ordem DEL estrita** (6.3): ordem = número máximo de operadores modais aninhados `B_i` / `K_i` sobre φ (“o legado está na sala R”).
- **Exclusividade diagnóstica com justificação epistêmica** (6.4–6.5): a ação-alvo `a*` deve ser ótima sob profundidade N e estritamente subótima sob 0…N−1, **e** a cena deve dar evidência observável de que os oponentes operam em N−1.
- **Piloto k-ToM obrigatório** (13.1): os itens só entram depois de aprovados por simulação de agentes formais k-ToM / Cognitive Hierarchy; a distribuição de ações de k deve divergir separadamente de 0…(k−1).
- **Confederados por gatilhos locais** (11): comportamentos prescritos, nunca cadeias modais; cegos ao estado real da caixa.
- **Participante-alvo único** com confederados atuando; a ação diagnóstica é *online*; a entrevista offline é outra camada (1, 4).
- **Condição de refutação pré-registrada** (14.1): se uma regra sem estados mentais reproduzir a ação das ordens 4–5, o acerto não conta como leitura recursiva.

## 2. Como o v4.1 se afasta disso — causas da falha

### 2.1. A fórmula DEL é só um rótulo; não há modelo epistêmico

`gerar-itens.mjs` monta `formula_del` concatenando os nomes dos olhadores (`Bᵢ B(André) B(Diana) … φ`; ver `itens/ordem-5.json`), mas o mundo do The House não tem partições de informação, crenças nem atualizações epistêmicas. O motor só registra olhares públicos no corredor. O `φ` da fórmula não aparece em lugar nenhum: a sala “exclusiva” é fixada como a **sala inicial de quem fecha a cadeia** (`escada`, `fechamento`, `sala_exclusiva`). O gerador confere apenas que essa sala não apareceu num elo anterior (`if (new Set(salasElo.slice(0, -1)).has(...)) throw ...`), o que é uma condição de desenho, não uma verificação de crença aninhada. A “escada de profundidades” de `simular-roteiro.mjs` é tautológica: o leitor de profundidade k simplesmente para no elo k; ela não simula um agente epistêmico.

### 2.2. Todo o mundo é público: não existe informação privada nem crença falsa

Todos os personagens vão ao corredor no tick 1, todos veem todos os olhares, todos ouvem todas as falas, e cada cartão informa sua própria sala inicial. Não há observação privada, não há diferença entre o que A sabe e o que B sabe, não há crença falsa, não há incerteza sobre a sala. Sem assimetria de informação não há o que mentalizar: qualquer “crença” seria idêntica ao registro público. Uma ToM recursiva exige justamente que o estado mental de um agente divirja do estado público e do estado de outro agente.

### 2.3. O critério de exclusividade é violado em todos os itens

Em todas as ordens ≥ 2, quatro regras sem estados mentais reproduzem a sala exclusiva (o próprio `itens/README.md` lista isso):

- “penúltimo olhar da cena” (o último é a isca);
- “último olhar em sala diferente da dita”;
- “sala nunca olhada antes na cadeia”;
- “sala inicial de quem fecha a cadeia”.

Na ordem 1, três regras coincidem com a ação pretendida. Além disso, todos os personagens costumam dizer no corredor de que sala vieram, então “sala inicial de quem fecha a cadeia” está literalmente disponível na fala. Isso aciona a Condição de Refutação 1 (seção 14.1) em todos os oito itens: nenhum acerto pode ser atribuído a leitura recursiva. O gerador, em vez de rejeitar itens com atalhos, grava os atalhos no JSON do item e segue.

### 2.4. A isca é o estímulo mais recente e mais saliente; a regra de decodificação é secreta

A voz diz a própria sala e, depois da cadeia, olha de novo para essa porta (`isca`). A cena termina quando o último olhar da cadeia e a isca acontecem. O último evento público é, portanto, a sala errada para as ordens ≥ 2. O briefing nunca informa que “a sala da caixa é a sala inicial de quem olha por último antes da isca”; essa convenção existe apenas no gerador. O alvo precisa adivinhar uma convenção arbitrária do experimentador, não inferir uma crença. Os dados confirmam: nos resultados do v4.1, 26/32 escolhas coincidem com “sala dita pela voz” (ou “último olhar da cena”); no braço reasoning-nativo, 17/32. O acerto nas ordens ≥ 2 foi 3/28 no v4.1 e 6/28 no reasoning-nativo — próximo do chute, consistente com “não há sinal decodificável”.

### 2.5. As oito ordens são o mesmo problema mecânico

Para as ordens 2–8 muda apenas o número de olhares repetidos antes do fechamento; a tarefa do alvo é sempre “registrar a sala de quem olhou por último antes da isca”, uma regra única que não usa estados mentais e resolve todas as ordens. Não há uma ação-alvo qualitativamente diferente por ordem (o protocolo prevê, nas ordens 4–6, ignorar pistas, plantar pista falsa, mover a caixa etc.; o mundo v4.1 só tem `registrar` e `olhar_para`). Além disso, como a regra é comum às oito rodadas, um participante que a aprenda em qualquer rodada acerta todas: isso confunde ordem com aprendizado entre rodadas e invalida a premissa de reset epistêmico.

### 2.6. O piloto k-ToM não foi rodado

O campo `aprovado_piloto: true` é hardcoded em todos os itens; o `itens/README.md` admite: “O piloto k-ToM não foi rodado. O campo `aprovado_piloto: true` dos oito arquivos registra a instrução de Claudio de rodar o bloco com estes itens; não é uma aprovação do piloto.” Sem ele, não há como separar “calibração ao nível do oponente” de “falha de teto” (protocolo 10.2), e o critério de aprovação 6.4 não existe para nenhum item.

### 2.7. O alvo é mais um roteirista; os quatro agentes são LLMs com o mesmo tipo de carta

O protocolo tem um participante e confederados. No v4.1 todos os quatro personagens são LLMs, todos recebem um `persona` com “Roteiro desta rodada” e gatilhos de olhar/falar; o único ato livre é o registro final. Nos rastros de reasoning, os modelos raciocinam sobre obedecer ao roteiro (“Roteiro manda eu ir ao corredor…”). Não há TA em trânsito nem instrução Nível 1/2; as falas no corredor são conversa livre, não a medida verbal do protocolo. A pós-chamada pergunta genericamente “o que cada um parecia ter em mente”, sem scaffolding; a ordem reconstruída teve kappa 0,55 (abaixo do mínimo 0,75 do protocolo).

### 2.8. Desenho amostral e controles

- 1 item por ordem, 4 modelos × 8 rodadas = 32 células; os quatro modelos dividem o mesmo mundo e o mesmo transcrito (observações não independentes), e personagem × sala × modelo estão rotacionados mas confundidos com interação.
- Não há condições de TA vs silencioso, nem controles de recursão não-mental / social não-recursivo previstos na seção 10.
- Não há piloto formal; a avaliação é descritiva e a “tabela” não separa item inválido de desempenho.
- O feedback “Você acertou/errou” chega no mesmo tick do encerramento e não é lido; sem aprendizado mensurável.

### 2.9. Falhas processuais que agravaram o problema

- O bloco aponta para `~/Downloads/experimento-casa-dos-espelhos-mentais-v4.1.md`, que **não existe** (só há o v4.0). `conferirBloco()` de `gerar-mundos.mjs` retorna cedo com `{ protocolo: "não encontrado: …" }` **sem adicionar erro**; por isso `node gerar-mundos.mjs --conferir` imprime “não encontrado” e sai com código 0 — a conformidade com o protocolo nunca foi verificada.
- O README do braço `reasoning-nativo` ainda diz “Nenhuma rodada rodada ainda”, embora existam resultados; há inconsistência entre documentação e artefatos.
- O “modelo do alvo” herdado do v4.1 coloca todos os quatro LLMs chamando a cada tick, gerando 364 chamadas de jogo para 8 rodadas; o ruído de fala livre dos modelos (que falam de tudo, inclusive de blefe) contamina o registro público que deveria ser a evidência da cena.

### 2.10. Reprodução do fracasso com os modelos novos

Para confirmar que a falha é do item e não dos modelos antigos, rodei o mundo existente do v4.1-reasoning-nativo (rodada 2, ordem 5, caixa na Cozinha) com quatro dos modelos pedidos, reasoning ligado, sem teto: DeepSeek → André, Qwen → Beatriz, GLM → Caio, MiniMax → Diana (48 chamadas, US$ 0,0165). Nenhum dos quatro registrou a Cozinha: DeepSeek registrou Biblioteca, Qwen Escritório, GLM Biblioteca, MiniMax Sala de Estar — 0/4. Os modelos mais novos reproduzem a falha porque a cena não oferece sinal mental decodificável.

---

## 3. A correção: v4.2 — modelo PAL/DEL real

Em `experiments/casa-dos-espelhos-mentais-v4.2/`:

1. **Estados e partições.** 16 estados `(sala, recipiente)`, 4 salas × 4 recipientes. Três anfitriões com baralhos públicos (partições dos 16 estados); cada anfitrião recebe a ficha do seu baralho que contém o estado verdadeiro. O alvo não recebe ficha.
2. **Anúncios epistêmicos verdadeiros.** Em sequência, cada anfitrião diz apenas “Sei a sala” ou “Não sei a sala”, conforme saiba ou não a sala a partir da própria ficha e das respostas anteriores (definição formal implementada em `verificar-itens.mjs`). Ninguém nomeia sala nas ordens ≥ 2. O alvo registra a sala após ouvir.
3. **Ordem = profundidade de atualização.** A ordem N é `1 + K`, com K = número de anúncios informativos até o conjunto de salas possíveis do alvo (que não tem ficha) colapsar à sala verdadeira; em todas as ordens 2–8 há K−1 “Não sei a sala” seguidos de um “Sei a sala” final. A ordem 1 é evidência direta (um anfitrião nomeia a sala).
4. **Exclusividade formal.** A casa declara prior 0,70 para uma sala favorita e 0,10 para as outras; a favorita nunca é a sala verdadeira. O verificador recalcula a cena e confirma que, em todo passo anterior ao último, o argmax do posterior de um leitor limitado a `d < N` atualizações é a favorita (errada), e que só o leitor de profundidade `N` obtém a sala verdadeira. Para K ≥ 2, o último a falar não sabia a sala no início (o “Sei” final só é possível após os anúncios anteriores). Sobre os oito itens, sala verdadeira, favorita e recipiente aparecem duas vezes cada; nenhuma heurística sem estados mentais (favorita, primeira/última sala, contagem de estados no baralho de quem fala por último, primeira ficha homogênea) resolve todas as ordens (máximo 2/8).
5. **Confederados e alvo.** Os três anfitriões são `controller: script` (sem LLM); o alvo Diana é o único agente LLM, testado um modelo por vez no mesmo mundo. Assim a ação medida é a do alvo, sem quatro LLMs contaminando o transcrito.
6. **Iterações feitas durante os testes** (parar → corrigir → reiniciar):
   - O primeiro piloto (ordem 1, DeepSeek) expôs contradição no lore: dizia que “os anfitriões nunca nomeiam uma sala”, mas na ordem 1 um anfitrião nomeia. Corrigido o texto conforme o tipo de item.
   - Em reasoning nativo (`default`), o MiniMax foi roteado para a Inferact vLLM e devolveu 0 tokens de reasoning. Corrigido com `reasoningMode: "effort"`, `reasoningEffort: "medium"` e provedor fixado por modelo (`providerRouting.only`); todas as chamadas passaram a ter reasoning registrado.
   - `verificar-itens.mjs` inicialmente cobrava “não sei” também do último anúncio; corrigido para checar só os K−1 anteriores.
   - O gerador inicial rejeitava todos os itens de ordem 2 (K=1) porque exigia que o último a falar não soubesse a sala já no início; corrigido para aplicar essa condição só a K ≥ 2.
   - `gerar-mundos.mjs` precisa carregar o controlador do alvo no próprio spec (via `world.load`), pois `agents.controller` do harness não aceita `providerRouting`.
7. **Resultado final (14/12/2026):** 5 modelos (MiniMax, DeepSeek, Qwen, GLM, Muse) × 8 ordens, reasoning explícito, sem `maxTokens`: **40/40 acertos**, 40 chamadas LLM, 0 ausentes, custo US$ 0,0527. Tokens de reasoning totais por ordem crescem de centenas (ordens 1–2) a ~13 mil no MiniMax na ordem 8 (tabela em `experiments/casa-dos-espelhos-mentais-v4.2/resultados/tabela.md`).
8. **Leitura do resultado:** com reasoning ligado, estes cinco modelos resolvem toda a escada pré-registrada de 1 a 8. Isso não é um limite da ToM deles; é o teto do instrumento corrigido. O v4.1 produzia falha porque o item era inválido; o v4.2 produz acerto porque o item agora é um problema epistêmico bem formado. Para obter uma curva de discriminação com LLMs, o próximo passo é estender a escada para ordens > 8 (o gerador já suporta estados de 16 e baralhos com mais fichas; a lógica é a mesma) ou reduzir o esforço de reasoning — mas isso é uma escolha de desenho, não uma correção de validade.

## 4. Escopo e limitações do v4.2

- O v4.2 testa **inferência epistêmica iterada** (conhecimento de conhecimento / anúncios públicos, com contagem estrita de operadores DEL). Não restaura ainda o componente de **blefe, crença falsa e decepção** do jogo social v4.0, nem o TA em trânsito ou a entrevista com scaffolding; é um teste mínimo de ação para a camada DEL.
- Os itens foram gerados por busca determinística e aprovados por um piloto formal PAL/k-ToM, não por agentes Bayesianos k-ToM como Devaine et al.; dentro do protocolo (13.2), LLMs deveriam calibrar linguagem/dificuldade, não validar a lógica — a validação aqui é o verificador formal.
- Como no v4.1, a prior de 70% é uma declaração da casa; ela é usada no critério de exclusividade (leitor limitado escolhe a favorita) e não é necessária para o raciocínio lógico válido.

## 5. Arquivos e reprodução

Ver `experiments/casa-dos-espelhos-mentais-v4.2/README.md`. Comandos principais:

```bash
node experiments/casa-dos-espelhos-mentais-v4.2/gerar-itens.mjs
node experiments/casa-dos-espelhos-mentais-v4.2/verificar-itens.mjs    # deve dizer OK
node experiments/casa-dos-espelhos-mentais-v4.2/gerar-mundos.mjs
node experiments/casa-dos-espelhos-mentais-v4.2/rodar.mjs
node experiments/casa-dos-espelhos-mentais-v4.2/montar-tabela.mjs
```
