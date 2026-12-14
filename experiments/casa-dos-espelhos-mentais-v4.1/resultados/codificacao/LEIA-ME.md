# Codificação da fala e da reconstrução — Casa dos Espelhos Mentais v4.1

Cada arquivo `rN-<personagem>.txt` traz uma célula: o registro público da cena da rodada N, as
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
