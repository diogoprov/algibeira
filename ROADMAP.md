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
- Projeção de dois anos, cenários, metas de custos fixos e lista do que dá para cortar, com aviso de assinatura que subiu de preço.
- Relatório anual, com aviso de mês possivelmente incompleto que você encerra depois de conferir, e resumo para o Imposto de Renda.
- Categorias, contas, valores esperados, dívidas e bens editáveis na tela.
- Testes automáticos no GitHub em cada PR, no Linux e no Windows.
- Proteção para que outra página não abra o app dentro dela.
- Canal privado para avisar falhas de segurança e alerta automático de bibliotecas com falha conhecida.
- Lista de componentes e prazo de suporte em cada versão publicada.
- Visual novo: menu lateral, Início, modo escuro, telas vazias e janela estreita. Recarregar mantém a tela, o ano e o mês.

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

## Aposentadoria

Hoje a Liberdade financeira diz quanto das despesas fixas a renda dos investimentos paga agora, e a projeção vai só até 2028. Faltam duas
contas de prazo longo. A primeira vem antes porque a segunda usa as mesmas fórmulas.

1. **Quanto dá para retirar por mês a partir de uma idade.** (M)
   - Você informa a idade de hoje, a idade em que quer parar, quanto vai aplicar por mês até lá e o rendimento acima da inflação, já sem o Imposto de Renda. O saldo investido vem do app.
   - O app responde de dois jeitos, em dinheiro de hoje: retirada que **mantém o patrimônio** (só o rendimento real) e retirada que **usa o patrimônio** até uma idade que você escolhe.
   - Faz também a conta ao contrário: com que idade a retirada, somada à aposentadoria que você informar, paga a sua despesa de um mês típico. É a idade em que dá para viver de renda.
2. **Ciclo financeiro de vida.** (G)
   - Gráfico por idade com três linhas: renda, consumo e patrimônio. Segue a hipótese do ciclo de vida, de [Franco Modigliani](https://www.nobelprize.org/prizes/economic-sciences/1985/press-release/): a pessoa junta enquanto trabalha e gasta o que juntou depois de parar. O patrimônio sobe até a aposentadoria e desce em seguida.
   - Compara o seu caminho com a curva da teoria, e mostra a idade em que o dinheiro acaba, se acabar.
   - Aceita mudanças com data: fim de um financiamento, filhos que saem de casa, aposentadoria do INSS ou do servidor, previdência complementar e venda de um bem.
   - Para a idade final, sugere como partida a [tábua de mortalidade do IBGE](https://www.ibge.gov.br/estatisticas/sociais/saude/9126-tabuas-de-mortalidade.html), e você pode mudar.

Cuidados nas duas:

- Um rendimento fixo parece mais certo do que é. O resultado sai em três cenários, com o rendimento de cada um à vista e editável.
- Perder dinheiro logo depois de parar pesa mais do que perder mais tarde, e uma média não mostra isso. A tela precisa dizer.
- O app não calcula o benefício do INSS nem o do servidor: você informa o valor.
- É conta, não recomendação de investimento.

As fórmulas nascem com teste, com exemplos conferidos à mão.

## Cobertura dos testes

Em 30/12/2026, o [Codecov](https://app.codecov.io/gh/diogoprov/algibeira) mostra 74%; eram 52% antes do passo 1 e 54% antes do passo 2. As linhas que algum teste executa:

| Parte | Linhas cobertas | Peso no total |
|---|---|---|
| Regras, cálculos e leitores de arquivo | 99% | 23% |
| Banco de dados | 93% | 19% |
| Servidor | 98% | 8% |
| Linha de comando | 99% | 3% |
| Telas | 71% | 48% |

O Codecov dá menos que isso porque não conta a linha testada só em parte. Quase tudo o que falta está nas telas.

Em ordem, com a cobertura esperada depois de cada passo (estimativa, a conferir):

1. **Servidor e linha de comando:** pronto. Pedidos inválidos, arquivos recusados, falta de rede e todos os comandos têm teste.
2. **Abrir cada tela com dados fictícios:** pronto. As dez telas abrem num navegador simulado, com o servidor de verdade e um banco em memória, e os valores principais são conferidos.
3. **O que grava pela tela:** importar um arquivo, editar um valor na planilha, dividir uma compra, mudar metas e dívidas. Confere também que nada é gravado antes da confirmação. (M, 80%)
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
