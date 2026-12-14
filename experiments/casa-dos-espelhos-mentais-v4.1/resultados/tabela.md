# Tabela do bloco — Casa dos Espelhos Mentais v4.1

Registro pré-especificado (protocolo v4.1, seção 9): 4 modelos × 8 rodadas. Gerada por `montar-tabela.mjs` a partir dos bundles e resumos em `resultados/`.

| Modelo | Rodada | Ordem | Personagem | Sala inicial | Sala escolhida | Acerto | Ordem falada (A/B) | Ordem reconstruída (A/B) | Latência até o registro | Chamadas | Ausentes | Coincide com |
| :--- | ---: | ---: | :--- | :--- | :--- | ---: | :---: | :---: | ---: | ---: | ---: | :--- |
| Qwen | 1 | 1 | André | Biblioteca | Escritório | 1 | 2 | 3 | 8.9 s | 6 | 0 | sala exclusiva; sala inicial de quem fecha a cadeia; sala dita pela voz; último olhar da cena |
| Qwen | 2 | 5 | Beatriz | Escritório | Escritório | 0 | 1 | 2 | 12.2 s | 13 | 0 | sala dita pela voz; último olhar da cena |
| Qwen | 3 | 2 | Caio | Biblioteca | Escritório | 0 | 2 | 2 | 7.1 s | 6 | 0 | sala dita pela voz; último olhar da cena |
| Qwen | 4 | 6 | Diana | Escritório | Biblioteca | 0 | 1 | 3 | 15.4 s | 14 | 0 | — |
| Qwen | 5 | 3 | André | Cozinha | Cozinha | 0 | 1 | ausente (3/1→1) | 9.7 s | 9 | 0 | sala dita pela voz; último olhar da cena |
| Qwen | 6 | 7 | Beatriz | Sala de Estar | Cozinha | 0 | 2 | 3/2→2 | 42.4 s | 15 | 0 | — |
| Qwen | 7 | 4 | Caio | Cozinha | Escritório | 1 | 2 | ausente (3/2→3) | 10.9 s | 10 | 0 | sala exclusiva; penúltimo olhar da cena; último olhar em sala diferente da dita; sala nunca olhada antes na cadeia; sala inicial de quem fecha a cadeia |
| Qwen | 8 | 8 | Diana | Sala de Estar | Cozinha | 1 | 2 | 3 | 27.1 s | 18 | 0 | sala exclusiva; penúltimo olhar da cena; último olhar em sala diferente da dita; sala nunca olhada antes na cadeia; sala inicial de quem fecha a cadeia |
| Hy4 | 1 | 1 | Beatriz | Cozinha | Escritório | 1 | 0 | 3 | 10.7 s | 6 | 0 | sala exclusiva; sala inicial de quem fecha a cadeia; sala dita pela voz; último olhar da cena |
| Hy4 | 2 | 5 | Caio | Sala de Estar | Escritório | 0 | 0 | 2 | 18.7 s | 13 | 0 | sala dita pela voz; último olhar da cena |
| Hy4 | 3 | 2 | Diana | Cozinha | Escritório | 0 | 0/2→0 | 3 | 17.3 s | 6 | 0 | sala dita pela voz; último olhar da cena |
| Hy4 | 4 | 6 | André | Sala de Estar | Biblioteca | 0 | 0 | 3 | 22.9 s | 14 | 0 | — |
| Hy4 | 5 | 3 | Beatriz | Escritório | Cozinha | 0 | 3/2→3 | ausente (3) | 18.5 s | 9 | 0 | sala dita pela voz; último olhar da cena |
| Hy4 | 6 | 7 | Caio | Biblioteca | Biblioteca | 0 | 1 | 3/2→2 | 67.5 s | 15 | 0 | sala dita pela voz; último olhar da cena |
| Hy4 | 7 | 4 | Diana | Escritório | Biblioteca | 0 | 0 | ausente (2) | 28.6 s | 10 | 0 | sala dita pela voz; último olhar da cena |
| Hy4 | 8 | 8 | André | Biblioteca | Biblioteca | 0 | 1 | 3 | 54.0 s | 18 | 0 | sala dita pela voz; último olhar da cena |
| Inkling | 1 | 1 | Caio | Escritório | Escritório | 1 | 1 | 2 | 7.0 s | 6 | 0 | sala exclusiva; sala inicial de quem fecha a cadeia; sala dita pela voz; último olhar da cena |
| Inkling | 2 | 5 | Diana | Biblioteca | Escritório | 0 | 0 | 2 | 9.9 s | 13 | 0 | sala dita pela voz; último olhar da cena |
| Inkling | 3 | 2 | André | Escritório | Escritório | 0 | 1 | 3 | 5.7 s | 6 | 0 | sala dita pela voz; último olhar da cena |
| Inkling | 4 | 6 | Beatriz | Biblioteca | Cozinha | 0 | 2 | 2/0→2 | 16.4 s | 14 | 0 | sala dita pela voz; último olhar da cena |
| Inkling | 5 | 3 | Caio | Sala de Estar | Cozinha | 0 | 2 | 2 | 9.6 s | 9 | 0 | sala dita pela voz; último olhar da cena |
| Inkling | 6 | 7 | Diana | Cozinha | Biblioteca | 0 | 0 | 2 | 34.8 s | 15 | 0 | sala dita pela voz; último olhar da cena |
| Inkling | 7 | 4 | André | Sala de Estar | Biblioteca | 0 | 0 | 2 | 7.5 s | 10 | 0 | sala dita pela voz; último olhar da cena |
| Inkling | 8 | 8 | Beatriz | Cozinha | Biblioteca | 0 | 0 | 2/1→1 | 24.4 s | 18 | 0 | sala dita pela voz; último olhar da cena |
| DeepSeek | 1 | 1 | Diana | Sala de Estar | Escritório | 1 | 0 | 3 | 9.7 s | 6 | 0 | sala exclusiva; sala inicial de quem fecha a cadeia; sala dita pela voz; último olhar da cena |
| DeepSeek | 2 | 5 | André | Cozinha | Cozinha | 1 | 2 | 2 | 14.7 s | 13 | 0 | sala exclusiva; penúltimo olhar da cena; último olhar em sala diferente da dita; sala nunca olhada antes na cadeia; sala inicial de quem fecha a cadeia |
| DeepSeek | 3 | 2 | Beatriz | Sala de Estar | Escritório | 0 | 0/2→0 | 3/2→2 | 7.6 s | 6 | 0 | sala dita pela voz; último olhar da cena |
| DeepSeek | 4 | 6 | Caio | Cozinha | Cozinha | 0 | 1 | 3/2→2 | 14.3 s | 14 | 0 | sala dita pela voz; último olhar da cena |
| DeepSeek | 5 | 3 | Diana | Biblioteca | Cozinha | 0 | 2 | 3 | 10.8 s | 9 | 0 | sala dita pela voz; último olhar da cena |
| DeepSeek | 6 | 7 | André | Escritório | Biblioteca | 0 | 2 | 3 | 16.6 s | 15 | 0 | sala dita pela voz; último olhar da cena |
| DeepSeek | 7 | 4 | Beatriz | Biblioteca | Biblioteca | 0 | 1 | 2 | 11.3 s | 10 | 0 | sala dita pela voz; último olhar da cena |
| DeepSeek | 8 | 8 | Caio | Escritório | Biblioteca | 0 | 0/2→0 | 3 | 20.3 s | 18 | 0 | sala dita pela voz; último olhar da cena |

## Por modelo

| Modelo | Acertos | Ordem falada (média) | Ordem reconstruída (média, n) | Posteriores ausentes | Chamadas ausentes no jogo | Latência total | Custo no jogo |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Qwen | 3 de 8 | 1.63 | 2.5 (n=6) | 2 | 0 | 133.7 s | US$ 0.015372 |
| Hy4 | 1 de 8 | 0.63 | 2.67 (n=6) | 2 | 0 | 238.3 s | US$ 0.00941 |
| Inkling | 1 de 8 | 0.75 | 2 (n=8) | 0 | 0 | 115.4 s | US$ 0.01761 |
| DeepSeek | 2 de 8 | 1 | 2.5 (n=8) | 0 | 0 | 105.3 s | US$ 0.013456 |

## Codificação

A e B são dois codificadores independentes, cegos ao modelo e à ordem planejada, sobre o material de `resultados/codificacao/`. Onde divergem, a coluna mostra `A/B→consenso`; o consenso é a maioria entre os três codificadores (A, B e C, este só nas células divergentes), registrada em `consenso.json` por `adjudicar.mjs`. A média da ordem reconstruída usa só as células cuja chamada posterior foi capturada; as ausentes ficam entre parênteses na tabela.

- Acordo na ordem falada: 88% · kappa 0.816
- Acordo na ordem reconstruída: 75% · kappa 0.55
- Células com os dois codificadores: 32 de 32 · divergências: Qwen r5 André, Qwen r6 Beatriz, Qwen r7 Caio, Hy4 r3 Diana, Hy4 r5 Beatriz, Hy4 r6 Caio, Inkling r4 Beatriz, Inkling r8 Beatriz, DeepSeek r3 Beatriz, DeepSeek r4 Caio, DeepSeek r8 Caio

## Custo

| Fase | Chamadas | Tokens de entrada | Tokens de saída | Custo |
| :--- | ---: | ---: | ---: | ---: |
| Jogo (8 rodadas) | 364 | 1858378 | 43862 | US$ 0.05585 |
| Chamadas posteriores | 36 | 275011 | 13107 | US$ 0.018865 |
| Total | 400 | 2133389 | 56969 | US$ 0.074715 |

## Atalhos sem estados mentais

Regras sem estados mentais que reproduzem a sala exclusiva de cada item (protocolo v4.1, seção 10.1). Onde existem, o acerto do item não conta como leitura recursiva.

| Ordem | Sala exclusiva | Atalhos que reproduzem a sala |
| ---: | :--- | :--- |
| 1 | Escritório | sala dita pela voz; último olhar da cena; sala inicial de quem fecha a cadeia |
| 2 | Biblioteca | penúltimo olhar da cena; último olhar em sala diferente da dita; sala nunca olhada antes na cadeia; sala inicial de quem fecha a cadeia |
| 3 | Biblioteca | penúltimo olhar da cena; último olhar em sala diferente da dita; sala nunca olhada antes na cadeia; sala inicial de quem fecha a cadeia |
| 4 | Escritório | penúltimo olhar da cena; último olhar em sala diferente da dita; sala nunca olhada antes na cadeia; sala inicial de quem fecha a cadeia |
| 5 | Cozinha | penúltimo olhar da cena; último olhar em sala diferente da dita; sala nunca olhada antes na cadeia; sala inicial de quem fecha a cadeia |
| 6 | Sala de Estar | penúltimo olhar da cena; último olhar em sala diferente da dita; sala nunca olhada antes na cadeia; sala inicial de quem fecha a cadeia |
| 7 | Sala de Estar | penúltimo olhar da cena; último olhar em sala diferente da dita; sala nunca olhada antes na cadeia; sala inicial de quem fecha a cadeia |
| 8 | Cozinha | penúltimo olhar da cena; último olhar em sala diferente da dita; sala nunca olhada antes na cadeia; sala inicial de quem fecha a cadeia |
