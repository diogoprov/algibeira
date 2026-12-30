# Roadmap

O que vem a seguir no FinApp, em ordem. Atualizado em 30/12/2026.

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
- Cópia de segurança diária, com aviso no Início se falhar, e outra antes de mudar o formato do banco.
- Patrimônio, dívidas, rentabilidade, divisão por classe e liberdade financeira.
- Projeção de dois anos, cenários, metas de custos fixos e lista do que dá para cortar, com aviso de assinatura que subiu de preço.
- Relatório anual, com aviso de mês possivelmente incompleto que você encerra depois de conferir, e resumo para o Imposto de Renda.
- Categorias, contas, valores esperados, dívidas e bens editáveis na tela.
- Testes automáticos no GitHub em cada PR, no Linux e no Windows.
- Proteção para que outra página não abra o app dentro dela.
- Visual novo: menu lateral, Início, modo escuro, telas vazias e janela estreita. Recarregar mantém a tela, o ano e o mês.

## Recomendações oficiais (próximo)

Itens que saíram da comparação do app com guias de órgãos públicos, em ordem.

| Item | Por quê | Tamanho |
|---|---|---|
| Canal para avisar falhas de segurança: `SECURITY.md` e aviso privado do GitHub | Hoje só há issues, que são públicas. Pedido por [NIST][nist] (RV.1.3), [CISA][cisa] e [Governo Digital][sgd] | P |
| Alerta automático de bibliotecas com falha conhecida | O NIST pede verificação contínua dos componentes (PW.4.4) | P |
| Testar a restauração da cópia de segurança e explicá-la no README | Cópia que nunca foi restaurada não é garantia. Pedido pelo Governo Digital | P |
| Reserva de emergência: quantos meses de despesa ela cobre, com a meta escolhida por você | O [Banco Central][bcb] recomenda manter uma (p. 42) | M |
| Lista de componentes (SBOM) e prazo de suporte em cada versão | Pedidos por NIST (PS.3.2) e CISA | P |

[nist]: https://nvlpubs.nist.gov/nistpubs/specialpublications/nist.sp.800-218.pdf
[cisa]: https://www.cisa.gov/resources-tools/resources/product-security-bad-practices
[sgd]: https://www.gov.br/governodigital/pt-br/privacidade-e-seguranca/ppsi-2.0/arquivos/guia-sobre-seguranca-da-informacao-desde-a-concepcao-e-por-padrao-v1-0-v281026.pdf
[bcb]: https://www.bcb.gov.br/content/cidadaniafinanceira/documentos_cidadania/Cuidando_do_seu_dinheiro_Gestao_de_Financas_Pessoais/caderno_cidadania_financeira.pdf

## Para outras pessoas usarem

O app já abre sem Node instalado e o instalador sai em Releases, por enquanto só para Apple Silicon. Falta testá-lo em outro Mac.

Assinatura da Apple: sem ela, o macOS bloqueia a primeira abertura até a pessoa liberar o app nos Ajustes. Exige inscrição paga.

Também faltam:

- Primeiro uso guiado. Os pontos de partida no Início já existem; falta acompanhar o que foi feito. (M)
- Mais bancos, para faturas e para extratos sem OFX. Cada leitor novo precisa de um arquivo de exemplo anonimizado. (M por banco)

### Windows

O instalador está pronto. Em cada mudança nele, uma máquina do GitHub instala o FinApp, abre a janela, atualiza, desinstala e confere que os
dados ficaram.

Falta uma pessoa usá-lo em um computador com Windows: importar arquivos, imprimir e atualizar de uma versão para outra. (P)

Sem assinatura digital paga, o Windows pode mostrar um alerta na primeira abertura, parecido com o bloqueio do Mac.

## Fora do plano

- Conexão com bancos e senhas bancárias: o app lê arquivos que você baixa.
- Pagar, transferir ou investir: o app só organiza e faz contas.
- Recomendar investimentos.
- Regras automáticas de categoria por descrição: o nome da loja não diz o que foi comprado, e a regra erraria parte das compras.
