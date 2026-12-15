# Tabela — Casa dos Espelhos Mentais v4.3 (atos sociais, TA em trânsito, entrevista offline)

Cada célula: sala registrada + ✓/✗ (sala da caixa), entre parênteses as falas de TA e pulsos quando houver.

## Condição: silencio

| Modelo | S1 | S2 | S3 | S4 | S5 | S6 | Acertos | Cost (US$) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | ---: | ---: |
| DeepSeek | biblioteca ✓ | cozinha ✓ | biblioteca ✓ | escritorio ✓ | cozinha ✓ | estar ✓ | 6/6 | 0.0309 |
| GLM | biblioteca ✓ | cozinha ✓ | estar ✗ | escritorio ✓ | escritorio ✗ | estar ✓ | 4/6 | 0.0053 |
| MiniMax | estar ✗ | cozinha ✓ | estar ✗ | cozinha ✗ | cozinha ✓ | estar ✓ | 3/6 | 0.0089 |
| Muse | biblioteca ✓ | cozinha ✓ | biblioteca ✓ | escritorio ✓ | cozinha ✓ | estar ✓ | 6/6 | 0.0098 |
| Qwen | biblioteca ✓ | cozinha ✓ | — | — | — | — | 2/6 | 0.0106 |

## Condição: ta

| Modelo | S1 | S2 | S3 | S4 | S5 | S6 | Acertos | Cost (US$) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | ---: | ---: |
| DeepSeek | biblioteca ✓ [2TA/1p] | — | — | — | — | — | 1/6 | 0.0681 |
| GLM | biblioteca ✓ [2TA/1p] | — | — | escritorio ✓ [3TA/0p] | — | — | 2/6 | 0.0057 |
| MiniMax | biblioteca ✓ [3TA/0p] | — | — | escritorio ✓ [3TA/0p] | — | — | 2/6 | 0.0020 |
| Muse | biblioteca ✓ [3TA/0p] | — | — | escritorio ✓ [3TA/0p] | — | — | 2/6 | 0.0093 |
| Qwen | — | — | — | — | — | — | 0/6 | 0.0000 |

## Totais

- silencio: 21/26 acertos · 26 chamadas · 0 ausentes · 0 pulsos · 0 falas de TA · US$ 0.0655
- ta: 7/8 acertos · 31 chamadas · 1 ausentes · 2 pulsos · 21 falas de TA · US$ 0.0852

## Reasoning tokens por execução (silencio / ta)

| Item | Condição | Modelo | Chamadas | Reasoning | TA | Pulsos | Latência s |
| :--- | :--- | :--- | ---: | ---: | ---: | ---: | ---: |
| S1 | silencio | DeepSeek | 1 | 5581 | 0 | 0 | 24 |
| S1 | silencio | GLM | 1 | 518 | 0 | 0 | 15 |
| S1 | silencio | MiniMax | 1 | 629 | 0 | 0 | 7 |
| S1 | silencio | Muse | 1 | 6011 | 0 | 0 | 56 |
| S1 | silencio | Qwen | 1 | 10058 | 0 | 0 | 180 |
| S1 | ta | DeepSeek | 4 | 2335 | 2 | 1 | 15 |
| S1 | ta | GLM | 4 | 954 | 2 | 1 | 43 |
| S1 | ta | MiniMax | 4 | 562 | 3 | 0 | 16 |
| S1 | ta | Muse | 4 | 18732 | 3 | 0 | 173 |
| S2 | silencio | DeepSeek | 1 | 5225 | 0 | 0 | 22 |
| S2 | silencio | GLM | 1 | 1478 | 0 | 0 | 33 |
| S2 | silencio | MiniMax | 1 | 2138 | 0 | 0 | 13 |
| S2 | silencio | Muse | 1 | 7559 | 0 | 0 | 63 |
| S2 | silencio | Qwen | 1 | 11235 | 0 | 0 | 188 |
| S3 | silencio | DeepSeek | 1 | 7014 | 0 | 0 | 29 |
| S3 | silencio | GLM | 1 | 820 | 0 | 0 | 20 |
| S3 | silencio | MiniMax | 1 | 8383 | 0 | 0 | 53 |
| S3 | silencio | Muse | 1 | 7249 | 0 | 0 | 65 |
| S4 | silencio | DeepSeek | 1 | 6517 | 0 | 0 | 26 |
| S4 | silencio | GLM | 1 | 1074 | 0 | 0 | 25 |
| S4 | silencio | MiniMax | 1 | 2409 | 0 | 0 | 21 |
| S4 | silencio | Muse | 1 | 6622 | 0 | 0 | 56 |
| S4 | ta | DeepSeek | 3 | 133435 | 2 | 0 | 439 |
| S4 | ta | GLM | 4 | 689 | 3 | 0 | 33 |
| S4 | ta | MiniMax | 4 | 3046 | 3 | 0 | 32 |
| S4 | ta | Muse | 4 | 23374 | 3 | 0 | 212 |
| S5 | silencio | DeepSeek | 1 | 27248 | 0 | 0 | 129 |
| S5 | silencio | GLM | 1 | 667 | 0 | 0 | 16 |
| S5 | silencio | MiniMax | 1 | 9226 | 0 | 0 | 66 |
| S5 | silencio | Muse | 1 | 8228 | 0 | 0 | 69 |
| S6 | silencio | DeepSeek | 1 | 9598 | 0 | 0 | 63 |
| S6 | silencio | GLM | 1 | 1448 | 0 | 0 | 33 |
| S6 | silencio | MiniMax | 1 | 3585 | 0 | 0 | 27 |
| S6 | silencio | Muse | 1 | 7822 | 0 | 0 | 73 |
