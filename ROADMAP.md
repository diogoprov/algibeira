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
- Conferência dos extratos com o orçamento, com correção do que o app ligou errado.
- Cópia de segurança diária, com aviso no Início se falhar, e outra antes de mudar o formato do banco.
- Patrimônio, dívidas, rentabilidade, divisão por classe e liberdade financeira.
- Projeção de dois anos, cenários, metas de custos fixos e lista do que dá para cortar.
- Relatório anual, com aviso de mês possivelmente incompleto que você encerra depois de conferir, e resumo para o Imposto de Renda.
- Categorias, contas, valores esperados, dívidas e bens editáveis na tela.
- Visual novo: menu lateral, Início, modo escuro, telas vazias e janela estreita.

## 1. Confiança nos dados (próximo)

| Item | Por quê | Tamanho |
|---|---|---|
| Testes automáticos em cada PR | Hoje só rodam no computador de quem desenvolve | P |
| Impedir que outra página abra o app dentro dela | Proteção simples que falta no servidor | P |

## 2. Uso no dia a dia

| Item | Por quê | Tamanho |
|---|---|---|
| Editar um valor direto na Planilha | Hoje só pela linha de comando | M |
| Revisão da categoria "Outros" | Junta compras que não dizem o que são | P |
| Vencimentos no calendário do celular | Exportar um arquivo `.ics` com os próximos vencimentos dá lembretes sem precisar de um app de celular | P |
| Aviso de assinatura que subiu de preço | O app já reconhece a cobrança mensal, mas não avisa quando o valor aumenta | P |
| Guardar tela, ano e mês no endereço | Recarregar volta ao Início | P |

## 3. Para outras pessoas usarem

O app já abre sem Node instalado e o instalador sai em Releases, por enquanto só para Apple Silicon. Falta testá-lo em outro Mac.

Assinatura da Apple: sem ela, o macOS bloqueia a primeira abertura até a pessoa liberar o app nos Ajustes. Exige inscrição paga.

Também faltam:

- Primeiro uso guiado. Os pontos de partida no Início já existem; falta acompanhar o que foi feito. (M)
- Extratos em OFX. Um leitor só abriria o app a outros bancos. Precisa de um arquivo de exemplo anonimizado. (M)
- Mais bancos, para faturas e para extratos sem OFX. Cada leitor novo precisa de um arquivo de exemplo anonimizado. (M por banco)

## Fora do plano

- Conexão com bancos e senhas bancárias: o app lê arquivos que você baixa.
- Pagar, transferir ou investir: o app só organiza e faz contas.
- Recomendar investimentos.
- Regras automáticas de categoria por descrição: o nome da loja não diz o que foi comprado, e a regra erraria parte das compras.
