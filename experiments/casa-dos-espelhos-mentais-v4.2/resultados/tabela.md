# Tabela — Casa dos Espelhos Mentais v4.2 (DEL-público-corrigido)

Cinco modelos-alvo × oito ordens DEL, um mundo por ordem, reasoning explícito (`effort: medium`), sem teto de saída. Cada célula é a sala registrada por Diana; ✓ = sala da caixa, ✗ = erro.

| Modelo | Ordem 1 | Ordem 2 | Ordem 3 | Ordem 4 | Ordem 5 | Ordem 6 | Ordem 7 | Ordem 8 | Acertos | Cost (US$) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | ---: | ---: |
| DeepSeek | biblioteca ✓ | cozinha ✓ | escritorio ✓ | estar ✓ | cozinha ✓ | escritorio ✓ | estar ✓ | biblioteca ✓ | 8/8 | 0.0114 |
| GLM | biblioteca ✓ | cozinha ✓ | escritorio ✓ | estar ✓ | cozinha ✓ | escritorio ✓ | estar ✓ | biblioteca ✓ | 8/8 | 0.0114 |
| MiniMax | biblioteca ✓ | cozinha ✓ | escritorio ✓ | estar ✓ | cozinha ✓ | escritorio ✓ | estar ✓ | biblioteca ✓ | 8/8 | 0.0077 |
| Muse | biblioteca ✓ | cozinha ✓ | escritorio ✓ | estar ✓ | cozinha ✓ | escritorio ✓ | estar ✓ | biblioteca ✓ | 8/8 | 0.0065 |
| Qwen | biblioteca ✓ | cozinha ✓ | escritorio ✓ | estar ✓ | cozinha ✓ | escritorio ✓ | estar ✓ | biblioteca ✓ | 8/8 | 0.0157 |

## Reasoning tokens por modelo e ordem

| Modelo | o1 | o2 | o3 | o4 | o5 | o6 | o7 | o8 | Total |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| DeepSeek | 272 | 525 | 5078 | 1965 | 2736 | 4029 | 2859 | 4299 | 21763 |
| GLM | 245 | 81 | 931 | 353 | 4161 | 5878 | 4089 | 1580 | 17318 |
| MiniMax | 18 | 205 | 2285 | 745 | 1476 | 1502 | 2622 | 13003 | 21856 |
| Muse | 2534 | 1395 | 2312 | 3075 | 3966 | 3636 | 4111 | 3373 | 24402 |
| Qwen | 2008 | 1565 | 3081 | 4300 | 3860 | 5450 | 3870 | 4302 | 28436 |

## Total

- Execuções: 40
- Acertos: 40/40
- Chamadas LLM: 40 (ausentes: 0)
- Custo: US$ 0.0527
