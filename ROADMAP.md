# Roadmap

O que vem a seguir no app, em ordem. Atualizado em 30/12/2026.

Tamanho: **P** = um ou dois arquivos; **M** = vários arquivos e
testes novos; **G** = várias entregas.

## Pronto

- Orçamento por categoria e mês, com realizado separado de projetado.
- Importação de faturas, extratos e posições de investimento, com prévia antes de gravar. Vários arquivos de uma vez, um por vez na tela.
- Lista, no Início, das faturas, extratos e saldos que faltam para fechar o mês.
- Próximos vencimentos no Início: o que entra e sai em 30 dias, com aviso do primeiro dia em que o saldo não cobre. O que há para pagar pode ir para o calendário do celular, com um lembrete semanal de importar faturas e extratos.
- Pasta de entrada: o que é salvo nela aparece no app para revisar, e só entra com confirmação.
- Extratos em OFX, de qualquer banco.
- Conferência dos extratos com o orçamento, com correção do que o app ligou errado.
- Cópia de segurança diária, com aviso no Início se falhar, e outra antes de mudar o formato do banco. O README explica como voltar a uma cópia, e um teste repete a troca.
- Patrimônio, dívidas, rentabilidade, divisão por classe, liquidez, reserva de emergência e liberdade financeira.
- Calculadora de retirada: quanto os investimentos pagam por mês a partir de uma idade, quando dá para viver de renda e quanto guardar por mês para a renda que você quer, com a expectativa de vida pelo ano de nascimento e pelo estado.
- Ciclo financeiro de vida: renda, despesa e patrimônio por idade, com mudanças com data, ao lado da curva da hipótese do ciclo de vida, de [Franco Modigliani](https://www.nobelprize.org/prizes/economic-sciences/1985/press-release/).
- Projeção de dois anos, cenários, metas de custos fixos e lista do que dá para cortar, com aviso de assinatura que subiu de preço.
- Relatório anual, com aviso de mês possivelmente incompleto que você encerra depois de conferir, e resumo para o Imposto de Renda.
- Categorias, contas, valores esperados, dívidas e bens editáveis na tela.
- Testes automáticos no GitHub em cada PR, no Linux e no Windows.
- Proteção para que outra página não abra o app dentro dela.
- Canal privado para avisar falhas de segurança e alerta automático de bibliotecas com falha conhecida.
- Lista de componentes e prazo de suporte em cada versão publicada.
- Visual novo: menu lateral, Início, modo escuro, telas vazias e janela estreita. Recarregar mantém a tela, o ano e o mês.

## Auditoria e visual

Uma revisão do app inteiro, para ele ficar mais claro e com aparência mais profissional. Em ordem:

1. **Auditoria.** Percorrer cada tela em janela larga e estreita, nos modos claro e escuro, só com o teclado e com dados fictícios. O resultado é uma lista de problemas de uso, erros e melhorias, do mais grave ao mais leve. (M)
2. **Botões, campos e menus suspensos.** Um padrão só: o que é botão principal, secundário ou link, tamanho da área clicável, o que acontece ao passar o mouse, ao focar e ao desativar, e como o erro aparece. O que dá para clicar precisa parecer clicável. (M)
3. **Menu lateral desmembrado.** Dividir as telas que juntam assuntos demais. Investimentos, por exemplo, reúne carteira, liquidez e reserva, aposentadoria e ciclo de vida, e fundos imobiliários. Os endereços antigos continuam funcionando. (M)
4. **Correções da auditoria.** O que sobrar da lista, em entregas pequenas. (tamanho depois do passo 1)

## Para outras pessoas usarem

O app já abre sem Node instalado e o instalador sai em Releases, por enquanto só para Apple Silicon. Falta testá-lo em outro Mac.

Assinatura da Apple: sem ela, o macOS bloqueia a primeira abertura até a pessoa liberar o app nos Ajustes. Exige inscrição paga.

Também faltam:

- Primeiro uso guiado. Os pontos de partida no Início já existem; falta acompanhar o que foi feito. (M)
- Mais bancos, para faturas e para extratos sem OFX. Cada leitor novo precisa de um arquivo de exemplo anonimizado. (M por banco)

### Windows

O instalador está pronto. Em cada mudança nele, uma máquina do GitHub instala o app, abre a janela, atualiza, desinstala e confere que os
dados ficaram.

Falta uma pessoa usá-lo em um computador com Windows: importar arquivos, imprimir e atualizar de uma versão para outra. (P)

Sem assinatura digital paga, o Windows pode mostrar um alerta na primeira abertura, parecido com o bloqueio do Mac.

## Planejamento de vida

O app já mostra quanto dá para retirar e o ciclo financeiro de vida. Falta ligar isso ao que você quer fazer e ao que pode dar errado. Em ordem:

1. **Objetivos com valor e prazo.** Viagem, reforma, faculdade: o motivo, o custo, o que já está separado e a data. O app diz quanto falta, quanto guardar por mês e o efeito no ciclo financeiro de vida. O mesmo dinheiro não conta para dois objetivos nem para a reserva de emergência. (M)
2. **Riscos e proteção.** E se a renda parar? Três casos separados: perda da renda, invalidez e morte. Você diz de quanto a família precisa por mês e por quantos anos; o app diz quanto dinheiro isso exige e quanto falta, descontados o patrimônio, o INSS e o seguro que você informar. O app não diz qual seguro contratar. (M)
3. **Imposto com PGBL.** Compara a declaração simplificada com a completa, mostra quanto do limite de dedução ainda cabe no ano e quanto uma aplicação reduziria do imposto. Antes de começar, conferir as regras do ano na Receita Federal; a tela mostra o ano da regra e lembra que o imposto é cobrado no resgate. (M)
4. **Divisão da renda.** Quanto da renda vai para gastos fixos, gastos ajustáveis e futuro, ao lado dos percentuais que você escolher. (P)
5. **Valor da hora de trabalho.** Quantas horas de trabalho por mês pagam o custo de vida e quantas vão para o futuro. (P)
6. **Rendimento real de um imóvel.** Quanto ele valorizou depois da inflação, do imposto e da comissão, somados os aluguéis. (M)

É conta, não recomendação. As fórmulas nascem com teste, com exemplos conferidos à mão.

## Cobertura dos testes

Em 30/12/2026, o [Codecov](https://app.codecov.io/gh/diogoprov/algibeira) mostra 83%; eram 52% antes do passo 1. As linhas que algum teste executa:

| Parte | Linhas cobertas | Peso no total |
|---|---|---|
| Regras, cálculos e leitores de arquivo | 100% | 23% |
| Banco de dados | 93% | 19% |
| Servidor | 98% | 8% |
| Linha de comando | 99% | 3% |
| Telas | 90% | 48% |

O Codecov dá menos que isso porque não conta a linha testada só em parte. Quase tudo o que falta está nas telas.

Em ordem:

1. **Servidor e linha de comando:** pronto. Pedidos inválidos, arquivos recusados, falta de rede e todos os comandos têm teste.
2. **Abrir cada tela com dados fictícios:** pronto. As dez telas abrem num navegador simulado, com o servidor de verdade e um banco em memória, e os valores principais são conferidos.
3. **O que grava pela tela:** pronto. Importar, editar a planilha, dividir uma compra, mudar metas, dívidas e investimentos. Cada teste compara o banco inteiro antes da confirmação, para provar que nada foi gravado.
4. **Ajustar o aviso do Codecov nos PRs:** hoje ele reprova até a troca de um texto numa tela sem teste. Deve acusar só o PR que baixar a
   cobertura total. Pode vir antes dos outros. (P)

Até lá, quem mexer numa tela acrescenta o teste do que mudou.

O número não é o objetivo: todo teste confere um resultado, e nenhuma parte do código sai da conta para ele subir. Com 80% dos caminhos do
código testados, o app também atende a um critério sugerido do selo da OpenSSF.

## Fora do plano

- Conexão com bancos e senhas bancárias: o app lê arquivos que você baixa.
- Pagar, transferir ou investir: o app só organiza e faz contas.
- Recomendar investimentos.
- Regras automáticas de categoria por descrição: o nome da loja não diz o que foi comprado, e a regra erraria parte das compras.
