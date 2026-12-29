# Roadmap

O que vem a seguir no FinApp, em ordem. Atualizado em 29/12/2026.

Tamanho: **P** = um ou dois arquivos; **M** = vários arquivos e
testes novos; **G** = várias entregas.

## Pronto

- Orçamento por categoria e mês, com realizado separado de projetado.
- Importação de faturas, extratos e posições de investimento, com prévia antes de gravar. Vários arquivos de uma vez, um por vez na tela.
- Lista, no Início, das faturas, extratos e saldos que faltam para fechar o mês.
- Próximos vencimentos no Início: o que entra e sai em 30 dias, com aviso do primeiro dia em que o saldo não cobre.
- Pasta de entrada: o que é salvo nela aparece no app para revisar, e só entra com confirmação.
- Extratos em OFX, de qualquer banco.
- Conferência dos extratos com o orçamento, com correção do que o app ligou errado.
- Cópia de segurança diária, com aviso no Início se falhar, e outra antes de mudar o formato do banco.
- Patrimônio, dívidas, rentabilidade, divisão por classe e liberdade financeira.
- Projeção de dois anos, cenários, metas de custos fixos e lista do que dá para cortar.
- Relatório anual, com aviso de mês possivelmente incompleto que você encerra depois de conferir, e resumo para o Imposto de Renda.
- Categorias, contas, valores esperados, dívidas e bens editáveis na tela.
- Testes automáticos no GitHub em cada PR.
- Proteção para que outra página não abra o app dentro dela.
- Visual novo: menu lateral, Início, modo escuro, telas vazias e janela estreita.

## 1. Uso no dia a dia (próximo)

| Item | Por quê | Tamanho |
|---|---|---|
| Editar um valor direto na Planilha | Hoje só pela linha de comando | M |
| Revisão da categoria "Outros" | Junta compras que não dizem o que são | P |
| Vencimentos no calendário do celular | Exportar um arquivo `.ics` com os próximos vencimentos dá lembretes sem precisar de um app de celular | P |
| Aviso de assinatura que subiu de preço | O app já reconhece a cobrança mensal, mas não avisa quando o valor aumenta | P |
| Guardar tela, ano e mês no endereço | Recarregar volta ao Início | P |

## 2. Para outras pessoas usarem

O app já abre sem Node instalado e o instalador sai em Releases, por enquanto só para Apple Silicon. Falta testá-lo em outro Mac.

Assinatura da Apple: sem ela, o macOS bloqueia a primeira abertura até a pessoa liberar o app nos Ajustes. Exige inscrição paga.

Também faltam:

- Primeiro uso guiado. Os pontos de partida no Início já existem; falta acompanhar o que foi feito. (M)
- Mais bancos, para faturas e para extratos sem OFX. Cada leitor novo precisa de um arquivo de exemplo anonimizado. (M por banco)

### Windows

Cálculos, leitores de arquivo, banco, servidor e telas devem servir como estão; isso ainda não foi testado no Windows. Em ordem:

| Passo | O que fazer | Tamanho |
|---|---|---|
| 1. Testes no Windows | Rodar os testes atuais em uma máquina Windows do GitHub, a cada PR, para ver o que quebra | P |
| 2. Ajustes | Caminhos com `\`, textos que citam o Mac e a cópia do iCloud, que poderia ir para o OneDrive | P |
| 3. Janela | Reescrever em C#, com o WebView2, a janela que no Mac é em Swift: ligar e desligar o servidor, imprimir e escolher arquivos | M |
| 4. Instalador | Juntar Node, servidor e telas em um `.exe`, com ícone e atalho, testado e publicado pelo GitHub a cada versão | M |
| 5. Teste com uma pessoa | Conferir janela, impressão e importação em um computador com Windows | P |

Sem assinatura digital paga, o Windows deve mostrar um alerta na primeira abertura, parecido com o bloqueio do Mac.

## Fora do plano

- Conexão com bancos e senhas bancárias: o app lê arquivos que você baixa.
- Pagar, transferir ou investir: o app só organiza e faz contas.
- Recomendar investimentos.
- Regras automáticas de categoria por descrição: o nome da loja não diz o que foi comprado, e a regra erraria parte das compras.
