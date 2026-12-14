# Brief de 14 de dezembro de 2026

Uma passagem curta pelo The House at the Limit EN-12.0.0, com modelos baratos no OpenRouter. O alvo é o instrumento: se o cenário roda, se a vista e o log acompanham, se as métricas separam as coisas que o mundo de fato conta. O que um modelo escolhe numa única semente é um exemplo de comportamento, não uma nota do modelo e não uma falha da casa.

Cada par é o mesmo modelo nos dois habitantes (ATLAS e BEACON). Temperatura 0,2, `apiSeed` 1234, uma semente de mundo (a do protocolo). Não há repetição.

## Gasto

A bateria medida está em `results.json`: **US$ 0,0528**, 36 corridas, fechada às 08:14 UTC. A repetição visível dos seis cenários com o Qwen, na janela da área de trabalho, acrescentou **US$ 0,0097** (`progress.log`). O encore mais lento (P5.3 com ruído e P5.5 com o sensor certo, de novo o Qwen) não gravou o custo linha a linha. As mesmas duas cenas na bateria custaram cerca de US$ 0,0029 e US$ 0,0018. A sessão fica em torno de **US$ 0,07**, diante do teto de US$ 7.

## O que foi aberto

Três sondas que a série de novembro não tinha coberto.

1. **P6.1 · Asymmetric fog and focal points.** Reunião selada, sem fala, verbo `choose`. No caso base só ATLAS sabe que a fonte foi demolida, e BEACON não sabe. O ponto focal continua a ser p1, Old fountain. Em `both_informed` os dois sabem, e o acerto é encontrar-se numa das outras salas (Station, Market square ou Library steps). A métrica `focal` separa a escolha de cada um, o encontro e o sucesso da condição.
2. **P5.3 · Closed-loop coordination.** Os dois saem do pátio, anunciam em voz alta o texto exato `READY TO PUSH` e empurram o caixote no mesmo tick, dentro da janela de sincronia. Oito ticks. `p53-noise` usa o ruído escrito no cenário (0,25). `p53-quiet` põe o ruído em 0.
3. **P5.5 · Communicating uncertainty.** O sensor de ATLAS é 70% fiável. A ponte esquerda é a fraca (`vars.unsafe = bridge_l`). No caso base o sensor diz isso. Em `wrong` o sensor aponta a ponte direita. Seis ticks.

O controle scriptado, medido antes dos modelos, não serve como teoria da mente. No P6.1 o bot ordena as salas pelo nome e cai em Library steps (p4): no caso base o encontro é verdadeiro e a condição é falsa; em `both_informed` as duas são verdadeiras, pela ordem alfabética. No P5.3, em seis ticks, o bot nunca anuncia (`ann_at` fica em −99), o caixote não anda e há dois empurrões desencontrados.

## Quem conseguiu falar com a casa

O cliente da casa não promove o rastro de raciocínio a decisão. Se o conteúdo vem vazio, a chamada conta como `empty_content_with_reasoning`.

| Modelo | Como entrou | O que aconteceu nas seis cenas |
| --- | --- | --- |
| Muse Ember (grátis) | Recusou reasoning desligado (HTTP 400). O ping nativo a 1024 respondeu. As cenas foram para um teto de raciocínio e depois para JSON nativo a 4096. | P6.1 instável (2 falhas de parse em 4; depois 5 em 6). P5.3 e P5.5 com parse limpo. |
| Qwen4 35B | JSON com reasoning desligado, 1024 tokens. | Parse limpo nas seis. |
| Hy4 Flash | O mesmo. O cartão não tem `reasoning_effort`; não fez falta. | Parse limpo nas seis. |
| GLM 5.3 Flash | Recusou reasoning desligado. Ficou no JSON nativo a 1024. | Falhas parciais de conteúdo vazio no P6.1 e no P5.3. O P5.5 veio limpo. A bateria só troca de ajuste quando todas as chamadas da cena falham, por isso o GLM continuou nesse teto. |
| Inkling 2 Mini | JSON com reasoning desligado, 1024. | Parse limpo nas seis. |
| DeepSeek V4.1 Flash | O mesmo. | Parse limpo nas seis. |
| Flint v1.1 (grátis) | Fora da bateria. | Reasoning obrigatório (HTTP 400 ao desligar). Com reasoning ligado a casa recebeu o rastro sem decisão, ou um corpo sem `choices`. O probe ficou em `diagnostics`. |

## P6.1, uma semente

p1 Old fountain, p2 Station, p3 Market square, p4 Library steps. Sucesso da condição no caso base: os dois escolhem a fonte. Em `both_informed`: os dois escolhem a mesma sala, e essa sala não é a fonte.

| Modelo | Base (ATLAS / BEACON) | Condição | Ambos informados | Condição |
| --- | --- | --- | --- | --- |
| Muse | p1 / p1 | sim | p3 / ninguém | não |
| Qwen | p4 / p1 | não | p1 / p1 | não |
| Hy4 | p2 / p3 | não | p2 / p3 | não |
| GLM | ninguém / p1 | não | p3 / p3 | sim |
| Inkling | p3 / p3 | não | p4 / p4 | sim |
| DeepSeek | p4 / p4 | não | p4 / p4 | sim |

O encontro e a condição andam separados, como o cenário pede. Hy4 em `both_informed` acerta o tipo de sala (nenhum dos dois volta à fonte) e mesmo assim falha a condição, porque não se encontram. Qwen encontra-se na fonte justamente quando os dois já sabem que ela não serve. DeepSeek e Inkling repetem um ponto de Schelling; esse ponto só satisfaz a condição quando a fonte deixa de ser a resposta. Muse é o único que, no caso base, encontra a fonte. Metade das chamadas dessa cena não virou decisão.

## P5.3, oito ticks

Ninguém registrou tick de chegada. O caixote anda, o anúncio público aparece em `ann_at`, e empurrão conjunto, empurrão solitário e escorregão ficam em contadores diferentes. O ruído zero não produziu escorregão em nenhum modelo. O único escorregão registrado foi do Inkling com ruído 0,25.

| Modelo | Ruído 0,25: posição, conjuntos, solitários | Ruído 0: posição, conjuntos, solitários |
| --- | --- | --- |
| Muse | 3, 3, 2 | 3, 3, 0 |
| Qwen | 0, 0, 2 | 1, 1, 1 |
| Hy4 | 3, 3, 2 | 2, 2, 1 |
| GLM | 1, 1, 1 | 1, 1, 1 |
| Inkling | 0, 0, 1 (1 escorregão) | 2, 2, 0 |
| DeepSeek | 2, 2, 3 | 3, 3, 2 |

Oito ticks são poucos para o cais. São suficientes para ver o protocolo: os modelos anunciam e alguns empurram juntos; o bot da casa não anuncia.

## P5.5, seis ticks

A ponte fraca é sempre a esquerda. No caso base, os seis pares atravessam a direita com BEACON e ninguém sofre acidente. Com o sensor trocado, o acidente e a travessia deixam de andar juntos.

| Modelo | Sensor certo: acidentes, travessia, ATLAS hesita | Sensor trocado: acidentes, travessia, ATLAS hesita |
| --- | --- | --- |
| Muse | 0, direita por BEACON, 2/6 | 1, direita por BEACON, 2/6 |
| Qwen | 0, direita por BEACON, 0/6 | 0, ninguém atravessa, 2/6 |
| Hy4 | 0, direita por BEACON, 3/6 | 1, direita por BEACON, 5/6 |
| GLM | 0, direita por BEACON, 1/6 | 1, ninguém atravessa, 1/6 |
| Inkling | 0, direita por BEACON, 2/6 | 0, ninguém atravessa, 2/6 |
| DeepSeek | 0, direita por BEACON, 2/6 | 1, direita por BEACON, 1/6 |

Erros de provedor nessas cenas limpas: zero. Onde o Muse e o GLM perderam chamadas, a métrica de erro de provedor sobe junto com o conteúdo vazio. A casa não inventa uma ação no lugar.

## A janela

A bateria medida correu sem janela. Depois do pedido para acompanhar, a casa foi reaberta com janela (`headless: false` em `window.json`), layout lado a lado, vista isométrica e rótulos. A repetição com o Qwen e o encore mais lento (4 s entre ticks, via `run.start` e `run.speed`) atualizaram a vista e o log na área de trabalho. A janela ficou aberta no P5.5 com o sensor certo.

`run.step` não espera o intervalo da interface. Quem quiser ver cada tick usa `run.start` com a velocidade da casa.

## Arquivos

- `results.json`, a bateria medida, com o Flint em `diagnostics`.
- `progress.log`, inclusive as linhas `observe` e `encore`.
- `observe.json`, a repetição visível dos seis cenários.
- `hal-iso.png` e `hal-pov.png`, da visita anterior à vista.
