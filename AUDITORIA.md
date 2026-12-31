# Auditoria do app: uso e aparência

Feita em 30/12/2026, na versão de `main` depois do PR 64, com dados fictícios. Percorremos as dez telas no Chrome, em 1280 e 390 px de largura; o modo escuro, só em 1280 px. Medimos contraste, tamanho dos alvos e largura das tabelas, e testamos os fluxos principais: editar, dividir, remover, trocar de tela e perder o servidor.

**Não coberto:** as medidas dentro dos blocos fechados, leitor de tela, Windows, a janela do app do Mac, impressão e a importação de arquivos.

## Grave: perde trabalho ou dados

Os dois estão corrigidos: o app avisa o que falta gravar, pergunta antes de trocar de tela ou de ano e pergunta antes de remover.

1. **O que foi digitado some ao trocar de tela, sem aviso.** Acontece em Quanto dá para retirar e em Objetivos. Em Objetivos é pior: depois de "Acrescentar objetivo", ele aparece na tabela com as contas feitas e parece gravado, mas só "Gravar objetivos" grava. O Ciclo de vida usa o mesmo desenho.
2. **"Remover", em Renda e gastos esperados, apaga na hora.** Não pergunta nem oferece desfazer. Bens e dívidas perguntam antes.

## Médio: atrapalha o uso

3. **O cabeçalho da Planilha não acompanha a rolagem.** Depois de algumas linhas não dá para saber de que mês é cada coluna.
4. (Corrigido.) **Investimentos junta 15 cartões em 5.000 px de altura** (6.900 px em janela estreita). Carteira, reserva, aposentadoria e fundos imobiliários ficam na mesma página, sem índice.
5. **O botão Voltar não volta à tela anterior.** As trocas de tela não entram no histórico. (Corrigido.)
6. **Exemplo e valor medido têm a mesma cara.** Em Quanto dá para retirar, o "05/1980" cinza é só exemplo, e o "1.200,00" cinza é um valor que o app usa na conta.
7. **Botões apagados sem motivo.** Em Extratos, "Já no orçamento" e "Falta lançar" ficam desativados até escolher a categoria, e nada diz isso. A explicação dos três botões está no fim da página.
8. (Corrigido.) **O Início mistura períodos.** O topo fala do mês escolhido, os vencimentos falam dos próximos 30 dias, e há aviso de outro mês. Os avisos de meta aparecem depois de uma tabela longa, e "Ajustar metas" se repete três vezes.
9. (Corrigido: só as telas de um ano só mostram os anos.) **Os anos não mudam tudo em Investimentos.** Com 2027 escolhido, retirada, objetivos, liquidez e reserva continuam mostrando a situação de hoje.
10. (Corrigido.) **Sem o servidor, Investimentos mostra oito erros iguais.** Um aviso só, com "Tentar de novo", bastaria.

## Botões, campos e menus suspensos

Corrigidos, menos o item 17: botões, campos e listas têm 32 px de altura (44 px em janela estreita), borda com contraste de 3,3 para 1 ou mais e resposta ao mouse; links têm 24 px ou mais; o rótulo fica em cima do campo. Os itens 6 e 7, acima, também: o exemplo começa com "ex.:" e o valor medido, com "usa"; em Extratos, o botão diz o que falta. Falta a busca na lista de categorias (17).

11. **Controles sem estilo, com a cara padrão do navegador:** os botões "Buscar no Banco Central" e "Procurar serviços parecidos", os campos "Reduzir (%)" e as listas de prazo em Liquidez.
12. **Quatro alturas de botão quase iguais** (22, 26, 27 e 28 px) e dois jeitos de mostrar a opção escolhida: verde no ano, preto no tipo de relatório.
13. **Ações pequenas.** "Editar", "Dividir", "corrigir" e "Remover" têm 15 a 16 px de altura. A WCAG 2.2 pede 24 px, com exceção para links bem espaçados. Em janela estreita, quase nenhum controle chega a 44 px.
14. **Borda dos campos quase invisível:** contraste de 1,3 para 1 com o fundo. A WCAG pede 3 para 1 para reconhecer um campo.
15. **Quase nada muda ao passar o mouse.** Botões comuns, links e listas não respondem; só menu, blocos e células da Planilha.
16. **Rótulo ao lado do campo, em linhas que quebram.** Nos formulários longos, os campos não se alinham. Rótulo em cima, em colunas, resolve.
17. (Corrigido.) **A lista de categorias tem mais de 60 opções**, repetida em cada lançamento, sem busca própria.
18. **"Gravar", "Acrescentar" e "Remover" sem hierarquia:** há cartões com dois botões de salvar em sequência.

## Aparência

19. (Corrigido.) **Cabeçalho de coluna de texto centralizado** sobre conteúdo à esquerda, em quase todas as tabelas.
20. (Corrigido.) **Tabelas estreitas em cartões largos** deixam metade da tela vazia. Patrimônio e Carteira ficam lado a lado com alturas diferentes.
21. (Corrigido.) **Texto de 16 px fora do padrão** no meio de cartões de 13 e 14 px, como em "Sua meta, em meses de despesa".
22. (Corrigido.) **Texto explicativo demais, em letra de 12 px.** Boa parte pode ir para um "Como ler".
23. (Corrigido.) **Dois sinais de menos** na mesma tabela: "− 110,38" e "-177,53". E "R$ -659,63" em vez de "−R$ 659,63".
24. (Corrigido.) **Tipos diferentes de seta** para abrir blocos: o triângulo do navegador e o "›" do app.
25. (Corrigido.) **"—" da Planilha com contraste de 1,3 para 1.** Célula vazia é informação e precisa ser legível.
26. (Corrigido.) **Rótulo de gráfico cortado** 14 px além da borda, em Investimentos, em janela estreita.

## Texto e acesso

27. (Corrigido.) **Listas mal escritas:** "preencha o nascimento, a idade de parar, até que idade…" (falta o "e") e "A e B e C" em Liberdade financeira.
28. **O título da janela não muda** com a tela. (Corrigido.)
29. **Treze toques no Tab até chegar ao conteúdo.** Falta um atalho para pular o menu, e o foco fica no menu depois da troca de tela. (Corrigido.)

## O que está bem

- Nenhum texto comum abaixo do contraste mínimo, no claro e no escuro, fora o "—" da Planilha.
- Todo controle visível tem nome para leitor de tela, menos a escolha do mês no Início.
- O foco do teclado aparece. Na Planilha, o Esc fecha a edição e devolve o foco à célula.
- Trocar uma categoria oferece desfazer.
- Nenhuma tela rola de lado em 390 px e nenhum erro no console.

## Menu

Implementado como proposto. O item 8, a mistura de períodos no Início, continua aberto.

| Grupo | Telas |
| --- | --- |
| Dia a dia | Início, Lançamentos, Planilha |
| Entrada de dados | Importar, Conferir extratos |
| Planejar | Projeção, Metas e cortes, Renda e gastos esperados |
| Investimentos | Carteira, Rentabilidade, Liquidez e reserva, Fundos imobiliários |
| Vida | Aposentadoria, Objetivos, Ciclo de vida |
| Patrimônio | Dívidas, Bens |
| Relatórios | Ano, Mês, Imposto de Renda |
| Ajustes | Contas, Categorias, Aparência |

São 23 telas em vez de 10. Para não alongar o menu, só o grupo aberto mostra os itens.

## Ordem sugerida

As cinco etapas estão feitas.

1. Itens 1 e 2, porque perdem dados. (P)
2. Item 3 e controles sem estilo, item 11. (P)
3. Padrão único de botões, campos e listas: itens 6, 7 e 12 a 18. (M)
4. Menu desmembrado: itens 4, 5, 9, 28 e 29. (M)
5. Tabelas, textos e o resto: itens 8, 10 e 19 a 27. (M)
