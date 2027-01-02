# Roadmap

O que vem a seguir no app, em ordem. Atualizado em 01/01/2027.

Tamanho: **P** = um ou dois arquivos; **M** = vários arquivos e
testes novos; **G** = várias entregas.

## Pronto

- Orçamento por categoria e mês, com realizado separado de projetado.
- Importação de faturas, extratos e posições de investimento, com prévia antes de gravar. Vários arquivos de uma vez, um por vez na tela.
- Lista, no Início, das faturas, extratos e saldos que faltam para fechar o mês.
- Próximos vencimentos no Início: o que entra e sai em 30 dias, com aviso do primeiro dia em que o saldo não cobre. O que há para pagar pode ir para o calendário do celular, com um lembrete semanal de importar faturas e extratos.
- Pasta de entrada: o que é salvo nela aparece no app para revisar, e só entra com confirmação.
- Extratos em OFX, de qualquer banco.
- Marcadores: um rótulo que cruza categorias, como uma viagem ou uma festa, com o total de cada um. Valem para compras e para linhas do extrato, e a parcela nova herda o da compra.
- Nota e anexo na compra ou na linha do extrato: a nota vale para todas as parcelas, e o arquivo (PDF, JPG, PNG ou HEIC) fica numa pasta do computador, com cópia na nuvem.
- Gasto grande diluído: o que volta todo ano conta em 12 partes nas médias, nos alertas e nas metas; o que foi só desta vez sai das médias. O valor do mês na Planilha não muda.
- Compras no cartão no mês, ao lado das feitas até o mesmo dia do mês anterior e do normal. Vale a data da compra, não o mês da fatura.
- Conferência dos extratos com o orçamento, com correção do que o app ligou errado.
- Cópia de segurança diária, com aviso no Início se falhar, e outra antes de mudar o formato do banco. O README explica como voltar a uma cópia, e um teste repete a troca.
- Patrimônio, dívidas, rentabilidade, divisão por classe, liquidez, reserva de emergência e liberdade financeira.
- Calculadora de retirada: quanto os investimentos pagam por mês a partir de uma idade, quando dá para viver de renda e quanto guardar por mês para a renda que você quer, com a expectativa de vida pelo ano de nascimento e pelo estado.
- Ciclo financeiro de vida: renda, despesa e patrimônio por idade, com mudanças com data, ao lado da curva da hipótese do ciclo de vida, de [Franco Modigliani](https://www.nobelprize.org/prizes/economic-sciences/1985/press-release/).
- Objetivos com valor e prazo: quanto falta, quanto guardar por mês e o efeito no ciclo financeiro de vida, com aviso quando o dinheiro separado também está na reserva de emergência.
- Riscos e proteção: se a renda parar por perda do trabalho, invalidez ou morte, quanto dinheiro a família precisa, quanto já existe e quanto falta. O app não diz qual seguro contratar.
- Imposto na declaração: simplificada e completa lado a lado, quanto ainda cabe no limite do PGBL e quanto uma aplicação muda o imposto de agora e o do resgate, com as regras da Receita Federal. A renda e o imposto retido vêm dos holerites e informes importados. O app não diz se vale aplicar.
- Projeção de dois anos, cenários, metas de custos fixos e lista do que dá para cortar, com aviso de assinatura que subiu de preço.
- Relatório anual, com aviso de mês possivelmente incompleto que você encerra depois de conferir, e resumo para o Imposto de Renda.
- Categorias, contas, valores esperados, dívidas e bens editáveis na tela.
- Testes automáticos no GitHub em cada PR, no Linux e no Windows.
- Proteção para que outra página não abra o app dentro dela.
- Canal privado para avisar falhas de segurança e alerta automático de bibliotecas com falha conhecida.
- Lista de componentes e prazo de suporte em cada versão publicada.
- Visual novo: menu lateral em grupos, Voltar entre telas, Início, modo escuro, telas vazias e janela estreita. Recarregar mantém a tela, o ano e o mês.

## Auditoria e visual

A auditoria teve 29 achados, do mais grave ao mais leve, em [AUDITORIA.md](AUDITORIA.md), e todos foram corrigidos. Ela não cobriu leitor de tela, impressão nem o uso das janelas do Mac e do Windows.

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

## Dia a dia

Ideias tiradas da comparação com o [iFinance](https://www.syniumsoftware.com/ifinance), pelas páginas e pelo manual do site, sem testar o programa. Em ordem:

1. **Busca por valor.** Achar uma compra em Lançamentos pelo valor, além da descrição e da categoria. (P)
2. **Exportar em CSV.** Baixar os lançamentos e a planilha, só quando você pedir. (P)

## Planejamento de vida

O app já mostra quanto dá para retirar, o ciclo financeiro de vida, os objetivos com data e o que acontece se a renda parar. Também compara as declarações do Imposto de Renda. Em ordem, falta:

1. **Mais modelos de holerite.** O contracheque do servidor federal, o informe anual dele e um modelo de empresa já entram pela tela Importar. Faltam o mês com imposto retido do servidor e o do 13º, nos dois modelos. Cada um entra depois de conferido com um arquivo real. (P)
2. **Divisão da renda.** Quanto da renda vai para gastos fixos, gastos ajustáveis e futuro, ao lado dos percentuais que você escolher. (P)
3. **Valor da hora de trabalho.** Quantas horas de trabalho por mês pagam o custo de vida e quantas vão para o futuro. (P)
4. **Rendimento real de um imóvel.** Quanto ele valorizou depois da inflação, do imposto e da comissão, somados os aluguéis. (M)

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
