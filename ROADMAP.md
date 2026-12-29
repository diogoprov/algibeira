# Roadmap

O que vem a seguir no FinApp, em ordem. Atualizado em 28/12/2026.

Tamanho: **P** = um ou dois arquivos; **M** = vários arquivos e
testes novos; **G** = várias entregas.

## Pronto

- Orçamento por categoria e mês, com realizado separado de projetado.
- Importação de faturas, extratos e posições de investimento, com prévia antes de gravar.
- Patrimônio, dívidas, rentabilidade, divisão por classe e liberdade financeira.
- Projeção de dois anos, cenários, metas de custos fixos e lista do que dá para cortar.
- Relatório anual e resumo para o Imposto de Renda.
- Categorias, contas, valores esperados, dívidas e bens editáveis na tela.
- Visual novo: menu lateral, Início, modo escuro, telas vazias e janela estreita.

## 1. Fechar o mês com menos trabalho (próximo)

| Item | Por quê | Tamanho | Pronto quando |
|---|---|---|---|
| **Importar vários arquivos de uma vez** | Hoje só o primeiro é lido, sem aviso | M | Soltar cinco arquivos mostra cinco prévias, e cada um só entra com confirmação |
| Lista do fechamento | Saber quais faturas, extratos e saldos ainda faltam no mês | M | O Início mostra o que falta para o mês fechar |
| Pasta de entrada | Hoje é preciso arrastar cada arquivo para o app | G | Um arquivo colocado na pasta aparece no app para revisar, e o original não muda |

A pasta de entrada depende de uma decisão: gravar sem clique quando a soma confere, ou manter a confirmação de hoje.

## 2. Confiança nos dados

| Item | Por quê | Tamanho |
|---|---|---|
| Avisar na tela quando a cópia de segurança falhar | O aviso só sai no terminal, que o app do Mac não mostra | P |
| Cópia antes de atualizar o formato do banco pela linha de comando | O servidor já faz; a CLI, não | P |
| Corrigir na tela uma ligação automática errada no extrato | "Desfazer" só existe para escolhas do usuário | M |
| Botão "mês conferido" | Encerra o aviso de mês possivelmente incompleto | P |
| Testes automáticos em cada PR | Hoje só rodam no computador de quem desenvolve | P |
| Impedir que outra página abra o app dentro dela | Proteção simples que falta no servidor | P |

## 3. Uso no dia a dia

| Item | Por quê | Tamanho |
|---|---|---|
| Editar um valor direto na Planilha | Hoje só pela linha de comando | M |
| Revisão da categoria "Outros" | Junta compras que não dizem o que são | P |
| Guardar tela, ano e mês no endereço | Recarregar volta ao Início | P |

## 4. Para outras pessoas usarem

O app já abre sem Node instalado e o instalador sai em Releases, por enquanto só para Apple Silicon. Falta testá-lo em outro Mac.

Assinatura da Apple: sem ela, o macOS bloqueia a primeira abertura até a pessoa liberar o app nos Ajustes. Exige inscrição paga.

Também faltam:

- Primeiro uso guiado. Os pontos de partida no Início já existem; falta acompanhar o que foi feito. (M)
- Mais bancos. Cada leitor novo precisa de um arquivo de exemplo anonimizado. (M por banco)

## Fora do plano

- Conexão com bancos e senhas bancárias: o app lê arquivos que você baixa.
- Pagar, transferir ou investir: o app só organiza e faz contas.
- Recomendar investimentos.
- Regras automáticas de categoria por descrição: o nome da loja não diz o que foi comprado, e a regra erraria parte das compras.
