# No Fim das Contas

[![Estado do projeto: ativo](https://www.repostatus.org/badges/latest/active.svg)](https://www.repostatus.org/#active)
[![Testes](https://github.com/diogoprov/algibeira/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/diogoprov/algibeira/actions/workflows/test.yml)
[![CodeQL](https://github.com/diogoprov/algibeira/actions/workflows/github-code-scanning/codeql/badge.svg?branch=main)](https://github.com/diogoprov/algibeira/actions/workflows/github-code-scanning/codeql)
[![Cobertura dos testes](https://codecov.io/gh/diogoprov/algibeira/graph/badge.svg?branch=main)](https://app.codecov.io/gh/diogoprov/algibeira)
[![Versão](https://img.shields.io/github/v/release/diogoprov/algibeira?label=vers%C3%A3o)](https://github.com/diogoprov/algibeira/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/diogoprov/algibeira/total?label=downloads)](https://github.com/diogoprov/algibeira/releases)
[![Licença: MIT](https://img.shields.io/github/license/diogoprov/algibeira?label=licen%C3%A7a)](LICENSE)
[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/19090/badge)](https://www.bestpractices.dev/projects/19090)

Aplicativo de finanças pessoais para quem tem conta no Brasil. Junta faturas de cartão, extratos, orçamento anual,
investimentos e dívidas em um só lugar, no seu computador.

- **Local:** os dados ficam em um arquivo SQLite na sua máquina. Não há conta, nuvem nem telemetria.
- **Sem senha de banco:** os dados entram pelos arquivos que você baixa do banco.
- **Só acompanha:** não paga, não transfere e não investe.

> **Nome:** até a versão 0.8.1, o app se chamava FinApp. A pasta dos dados continua `FinApp`, para nada se perder ao atualizar.
> No Mac, depois de instalar a versão nova, apague o `FinApp.app` antigo de Aplicativos.
>
> **Estado:** em uso por uma pessoa. Categorias, contas de investimento, renda e gastos esperados, dívidas e bens já são editáveis na tela.
> Veja [Para outras pessoas usarem](#para-outras-pessoas-usarem).

## Como é

As imagens usam **dados fictícios**.

**Início:** arquivos esperando revisão e, separados por período, o mês escolhido, o que vem de hoje em diante e a previsão.

![Tela Início](assets/telas/inicio.png)

**Próximos vencimentos:** o que entra e sai em 30 dias e o saldo depois de cada item. O app avisa o primeiro dia em que falta dinheiro.

![Lista de próximos vencimentos, com aviso do dia em que falta dinheiro](assets/telas/vencimentos.png)

**Metas:** um velocímetro por meta. A cor forte é o que já foi gasto; a clara, o que ainda é previsão. Fica amarelo a partir de 80% da
meta e vermelho quando passa dela.

![Velocímetros das metas de custos fixos](assets/telas/metas.png)

**Importar:** arquivos soltos na tela ou salvos na pasta de entrada, inclusive OFX. Cada um tem prévia e só entra quando você grava.

![Tela Importar, com a prévia de um extrato OFX](assets/telas/importar.png)

**Conferir extratos:** cada lançamento da conta é ligado ao valor que já está no orçamento. Se o app ligar errado, você corrige.

![Tela Conferir extratos](assets/telas/extratos.png)

**Planilha:** valor de cada categoria, mês a mês; clique num valor para editar.

![Tela Planilha](assets/telas/planilha.png)

**Projeção:** sobra projetada para dois anos. A área clara é a faixa provável: quanto mais os gastos variam de um mês
para o outro, mais larga ela fica.

![Tela Projeção](assets/telas/planejar.png)

**Carteira:** patrimônio, carteira por instituição e divisão por classe.

![Tela Carteira](assets/telas/investimentos.png)

## O que faz

| No menu | Telas | Para quê |
|---|---|---|
| Dia a dia | Início | Quanto sobrou no mês, o que já foi gasto e o que ainda é previsão, as compras no cartão até o mesmo dia do mês anterior, o que falta revisar, os próximos vencimentos e se o saldo cobre cada um, com exportação para o calendário do celular, para onde foi o dinheiro, um velocímetro para cada meta e aviso de mês acima da meta, sobra estimada por mês, patrimônio |
| | Lançamentos | Compras do cartão: buscar, filtrar, corrigir a categoria, achada pelo nome, dividir uma compra mista entre categorias, sem mudar o valor da fatura, marcar as compras de uma viagem ou festa, uma a uma ou várias de uma vez, e guardar uma nota e a nota fiscal (PDF ou foto) junto da compra. Uma compra grande pode contar em 12 partes nas médias, ou ficar fora delas |
| | Planilha | Categoria × mês, com o realizado separado do projetado; clique num valor para editar ou para diluir um gasto grande nas médias |
| Entrada de dados | Importar | Recebe um ou mais arquivos, soltos na tela ou salvos em `~/FinApp/entrada`, e mostra a prévia de cada um; só grava quando você confirma |
| | Conferir extratos | Liga cada lançamento da conta ao valor que já está no orçamento; um Pix também pode receber marcador, nota e anexo |
| Planejar | Projeção | Sobra dos próximos dois anos, com faixa provável e cenários; à vista ou parcelado |
| | Metas e cortes | Metas de custos fixos, onde dá para cortar, alertas de mês fora do normal, de cobrança em dobro e de assinatura que subiu de preço; os gastos diluídos, com a pergunta quando um deles volta |
| | Renda e gastos esperados | O que você espera receber e gastar por mês: a base da projeção |
| Investimentos | Carteira | Patrimônio, saldo por instituição, distância até a divisão por classe que você definir, ativos e aplicações do ano |
| | Rentabilidade | Rendimento ao lado do CDI, do IPCA e da sua meta; liberdade financeira |
| | Liquidez e reserva | Em quanto tempo cada investimento vira dinheiro; reserva de emergência |
| | Fundos imobiliários | Quanto cada fundo paga e quanto custa sobre o patrimônio, ao lado dos fundos do mesmo tipo e dos juros; dívida, vacância e avisos |
| | Ações | Quanto cada empresa custa sobre o patrimônio e sobre o lucro, e quanto lucra com o que tem, ao lado das empresas do mesmo setor; dividendos de 12 meses e avisos de prejuízo, dívida maior que os bens e distribuição acima do lucro. As americanas do extrato, sem comparação. O peso de cada empresa e setor no que está investido |
| Vida | Aposentadoria | Quanto dá para retirar por mês a partir de uma idade, quando dá para viver de renda e quanto guardar por mês para a renda que você quer |
| | Objetivos | Viagem, reforma, faculdade: quanto guardar por mês até a data |
| | Ciclo de vida | Renda, despesa e patrimônio por idade |
| | Riscos e proteção | Se a renda parar (perda da renda, invalidez ou morte), quanto dinheiro a família precisa, quanto já existe e quanto falta |
| Patrimônio | Dívidas | Parcelas, pagamentos e cotações do banco; comparação entre amortizar e investir |
| | Bens | Carro, imóvel e outros, pelo valor que você informar |
| Relatórios | Ano, Mês, Imposto de Renda | Resumo do ano, demonstrativo do mês, meses atípicos e apoio à declaração; comparação entre a simplificada e a completa, com a renda dos holerites e o efeito de um PGBL |
| | Marcadores | Quanto custou uma viagem, festa ou reforma, somando categorias: gasto, devolvido e total. Só soma; não muda o orçamento |
| Ajustes | Contas | Contas de investimento: criar, renomear, digitar o saldo do mês e dar uma meta de rentabilidade |
| | Categorias | Criar, renomear e esconder; dizer o que é custo fixo, o que aceita corte e o que entra no IR |
| | Aparência | Modo claro, escuro ou o do sistema |

Em **Metas e cortes**, a análise separa cobranças que se repetem todo mês, gastos que variam, parcelas em aberto e compras avulsas.
Marque um item para ver quanto ele muda na projeção. O app vê a cobrança, não o uso: a decisão é sua.

No pé do menu, escolha entre modo claro, escuro ou automático (o padrão, que segue o sistema). A impressão usa sempre as cores claras.

## Comparação com outros apps

Lemos as páginas oficiais em 29/12/2026, sem testar os apps. Preços e funções mudam: confira no site de cada um.
"Não achamos" quer dizer que as páginas lidas não falam do assunto, não que a função não exista.

| App | Preço | Onde ficam os dados | Como os dados entram | Previsão | Investimentos e Imposto de Renda (IR) |
|---|---|---|---|---|---|
| **No Fim das Contas** | Grátis, código aberto | No seu computador, sem conta | Arquivos do banco: PDF, CSV, XLSX e OFX | Saldo dia a dia por 30 dias; projeção de dois anos com faixa provável e cenários | Rentabilidade, divisão por classe, FUNPRESP e apoio ao IR |
| [Jabuti](https://github.com/lgili/jabuti) | Grátis, código aberto | No seu computador, sem conta | OFX, CSV, arquivos da B3, notas de corretagem e Open Finance opcional | Calendário de contas de 30 dias | Rentabilidade ao lado do CDI e do Ibovespa, e IR |
| [Lume](https://uselume.app.br/) | Grátis, código aberto | No seu computador, sem cadastro online | Digitação; OFX e CSV estão planejados | Saldo previsto com os lançamentos futuros | Carteira pelo custo e planilha de IR para o contador |
| [Actual Budget](https://actualbudget.org/) | Grátis, código aberto | No seu computador ou em um servidor seu | OFX, CSV e outros; [bancos brasileiros pela Pluggy](https://actualbudget.org/docs/advanced/bank-sync), com servidor e credencial sua | Contas e receitas agendadas | Não achamos |
| [Mobills](https://www.mobills.com.br/pricing/) | R$ 99,90 por ano | No sistema do serviço | [OFX](https://ajuda.mobills.com.br/artigo/360051606394-como-importar-os-arquivos-do-meu-banco-ofx-para-o-mobills.html) e sincronização com bancos | Previsão do mês | Não achamos |
| [Organizze](https://www.organizze.com.br/planos) | R$ 39 a R$ 79 por mês; menos no plano anual | Não achamos | Digitação; Open Finance a partir do segundo plano | Não achamos | Investimentos pelo Open Finance; IR, não achamos |
| [Meu Dinheiro](https://www.meudinheiroweb.com.br/pessoal/planos/) | Não achamos o valor; plano básico grátis por 12 meses | Não achamos | Open Finance, OFX, XLS e PDF, conforme o plano | Saldo projetado | Módulo de investimentos pago à parte; Carnê-Leão nos planos maiores |
| [Pierre](https://pierre.com/) | Grátis com 1 banco; planos de R$ 39 e R$ 59 por mês | Não achamos | Open Finance | Não achamos; tem lembretes de pagamento | Visão consolidada; IR, não achamos |

### Onde o app se destaca

- **Privacidade:** sem conta, sem senha de banco, sem intermediário e sem telemetria. Seus dados ficam em um arquivo seu. Jabuti, Lume e
  Actual Budget também guardam os dados com você.
- **Aviso antes de faltar dinheiro:** mostra o dia em que o saldo não cobre as contas, e não só o total do mês.
- **Futuro com incerteza:** a projeção de dois anos traz uma faixa provável, calculada pela variação dos seus gastos.
- **Amortizar ou investir:** compara as duas opções com os dados da sua dívida. Não achamos essa comparação nos outros.
- **FUNPRESP:** lê o extrato detalhado da previdência do servidor público federal. Também não achamos isso nos outros.
- **Extrato contra orçamento:** mostra o que está no extrato e falta no orçamento, e o contrário.
- **Importação com prévia:** nenhum arquivo entra sem a sua confirmação, e nenhuma importação troca um valor que você digitou.

### Quando outro app serve melhor

- **Você quer atualização automática pelo banco:** no app, você baixa os arquivos. Pierre, Organizze, Meu Dinheiro e Jabuti usam Open Finance.
- **Você quer usar no celular:** não há versão para celular. Mobills, Organizze, Meu Dinheiro, Pierre e Jabuti têm.
- **Você divide as contas com alguém:** o app é para uma pessoa. O Meu Dinheiro tem planos com mais usuários.
- **Seu cartão não é XP, Itaú nem Inter:** o app ainda não lê a fatura de outros bancos, só o extrato da conta em OFX.

## Arquivos aceitos

| Origem | Fatura do cartão | Extrato da conta | Investimentos |
|---|---|---|---|
| XP | `.csv` | `.pdf` | `.xlsx` (posição detalhada) |
| Itaú | `.xlsx` | `.pdf` | |
| Inter | `.pdf` | `.csv` | |
| Global XP | | | `.pdf` (extrato mensal) |
| FUNPRESP | | | `.pdf` (extrato detalhado) |
| Outros bancos | | `.ofx` | |

O OFX não traz o saldo de cada lançamento; se houver escolha, prefira o arquivo da tabela, que o app consegue conferir.
O leitor foi conferido com um arquivo real do Inter e com exemplos públicos do Itaú, do Bradesco e do Nubank.

Mantenha o nome original dos arquivos da XP e do Itaú: a data sai dele.

Para o Imposto de Renda, o app também lê, em `.pdf`, o contracheque do servidor federal (Sigepe, folha normal), o informe de rendimentos anual do servidor e um modelo de holerite de empresa.
Guarda só quem pagou, quando e quanto, sem CPF, matrícula ou conta. Se houver um item que ele não conhece, recusa o arquivo e diz qual é.

## Instalar

### No Mac, pelo arquivo pronto

Para Mac com Apple Silicon (M1 ou mais novo) e macOS 14 ou mais novo. Não precisa de Node.

1. Baixe o `.dmg` da [versão mais recente](https://github.com/diogoprov/algibeira/releases/latest).
2. Abra o arquivo e arraste o **No Fim das Contas** para **Aplicativos**.
3. Abra o app. O macOS bloqueia a primeira abertura, porque o app não tem a assinatura da Apple.
4. Em **Ajustes do Sistema > Privacidade e Segurança**, role até o aviso sobre o No Fim das Contas e clique em **Abrir Mesmo Assim**.

O banco é criado vazio em `~/FinApp/finapp.db`; comece pela tela **Importar**. Para atualizar, feche o app e repita os passos com a versão
nova: seus dados ficam fora do app e continuam lá.

### No Windows, pelo arquivo pronto

A partir da versão 0.5.0, para Windows 10 ou 11 de 64 bits. Não precisa de Node nem de senha de administrador. Ninguém usou o app no dia
a dia no Windows ainda: se algo falhar, [abra uma issue](https://github.com/diogoprov/algibeira/issues), sem dados reais.

1. Baixe o `.exe` da [versão mais recente](https://github.com/diogoprov/algibeira/releases/latest).
2. Abra o arquivo. O app não tem assinatura digital, e o Windows pode mostrar um alerta: clique em **Mais informações** e em
   **Executar assim mesmo**.
3. Siga o assistente e abra o **No Fim das Contas** pelo menu Iniciar.

O banco fica em `C:\Users\<seu nome>\FinApp\finapp.db`. Para atualizar, feche o app e abra o instalador da versão nova. Atualizar ou
desinstalar não apaga seus dados.

### Pelo código

Precisa do [Node.js](https://nodejs.org) 24 ou mais novo.

```bash
npm install
npm run build
npm run server
```

Abra <http://127.0.0.1:4317>. O banco é criado vazio em `~/FinApp/finapp.db`, o mesmo que o app do Mac usa.

No Windows, os mesmos comandos servem, e o `~` é a pasta do seu usuário. Para montar o instalador, com o SDK do .NET 10 e o Inno Setup 6,
rode no Git Bash `sh apps/windows/build.sh .`.

No Mac com Apple Silicon e macOS 14 ou mais novo, `npm run app` monta o `No Fim das Contas.app` em `/Applications`. O app pronto leva tudo dentro dele
(cerca de 190 MB) e não depende desta pasta nem do Node instalado. A montagem precisa das ferramentas de linha de comando do Xcode e, na
primeira vez, baixa o Node oficial. Feche o app antes de montar de novo; ele só muda quando você roda `npm run app`.

| Variável | Padrão | Uso |
|---|---|---|
| `FINAPP_DB` | `~/FinApp/finapp.db` | Caminho do banco |
| `FINAPP_PORT` | `4317` | Porta do servidor |

### Publicar uma versão

Criar uma tag como `v1.2.3` na `main` faz o GitHub testar o código, montar os instaladores do Mac e do Windows e publicar os dois em Releases:

```bash
git tag v1.2.3
git push origin v1.2.3
```

## Seus dados

- O servidor só aceita conexões do próprio computador (`127.0.0.1`).
- O app só usa a internet em três casos, e só quando você clica:
  - **Banco Central:** CDI, IPCA, dólar e inflação esperada (Focus). Nenhum dado seu é enviado.
  - **B3 e CVM:** preço, valor patrimonial, rendimentos, tipo, dívida e vacância dos fundos imobiliários. Quantidades e valores não são enviados, mas os avisos de rendimento são pedidos fundo a fundo, então a B3 pode saber quais fundos você consultou. Das ações, o app baixa os balanços de todas as empresas (de 50 a 100 MB): ninguém fica sabendo quais são as suas.
  - **SEC**, a CVM americana: balanços das ações americanas. São pedidos empresa por empresa, então a SEC pode saber quais você consultou, mas não quantas ações você tem.
- Opcional: o botão "Procurar serviços parecidos" (Metas e cortes) usa um modelo de IA na própria máquina, pelo Bionic ou LM Studio, com o modelo
  `qwen/qwen3.8-27b`. Ele recebe só nomes e categorias de serviços. Sem ele, o resto do app funciona igual.
- Ao abrir, o app guarda uma cópia do banco por dia em `~/FinApp/backup`. Com o iCloud Drive (Mac) ou o OneDrive pessoal (Windows) ligado, leva a cópia também para a pasta FinApp dele. O OneDrive do trabalho não é usado. O Início avisa se uma delas falhar. Antes de uma versão nova mudar o formato do banco, ele guarda mais uma cópia nessa pasta.
- Os anexos das compras são cópias guardadas em `~/FinApp/anexos`, e não no banco. Com a nuvem ligada, cada um vai uma vez para a pasta FinApp dela, ao anexar ou na próxima abertura do app, e o Início avisa se falhar. Uma nota fiscal pode trazer seu CPF e endereço, e os arquivos não são criptografados. Os que você remove ficam em `anexos/removidos` até você apagar a pasta; a cópia na nuvem também fica.
- O banco **não é criptografado** e não vai para o git. Proteja o computador e faça backup da pasta `~/FinApp`.
- O `.gitignore` bloqueia bancos, planilhas, PDFs, CSVs e OFX. Confira o que vai enviar mesmo assim.

### Voltar a uma cópia de segurança

Se o banco estragar ou você quiser desfazer o que gravou depois de um dia:

1. Feche o app.
2. Na pasta `FinApp` do seu usuário, mude o nome de `finapp.db` para `finapp-antes.db`. Não apague: é a sua volta.
3. Abra a pasta `backup` e **copie** (não mova) o arquivo do dia que você quer, como `auto-2026-12-30.db`, para a pasta `FinApp`.
4. Mude o nome da cópia para `finapp.db`.
5. Abra o app e confira os últimos lançamentos.

A cópia é a primeira abertura do app naquele dia: o que você gravou depois dela não volta. Num computador novo, instale o app, abra uma vez,
feche e faça o mesmo com a cópia que está na pasta FinApp do iCloud Drive ou do OneDrive. Copie também a pasta `anexos` de lá para a pasta `FinApp`. Um teste automático repete a troca do banco a cada mudança no app.

Os anexos não voltam no tempo com o banco. O que você anexou depois da cópia continua na pasta `anexos`, mas precisa ser anexado de novo; o que removeu depois dela está em `anexos/removidos`: copie de volta para `anexos`.

## Recomendações oficiais

Comparamos o app com guias de órgãos públicos do Brasil e de fora, em dezembro de 2026. O app atende a estas recomendações:

| Órgão | O que recomenda | Como o app atende |
|---|---|---|
| [Banco Central](https://www.bcb.gov.br/content/cidadaniafinanceira/documentos_cidadania/Cuidando_do_seu_dinheiro_Gestao_de_Financas_Pessoais/caderno_cidadania_financeira.pdf) | Orçamento em quatro etapas: planejar, registrar, agrupar e avaliar | Valores esperados, importação de faturas e extratos, categorias e relatório |
| Banco Central | Manter uma reserva de emergência | Mostra quantos meses de despesa a sua reserva paga e a distância até a sua meta |
| [ANPD](https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia-orientativo-sobre-seguranca-da-informacao-para-agentes-de-tratamento-de-pequeno-porte) | Tratar só os dados necessários e fazer cópias de segurança regulares | Sem conta nem telemetria; uma cópia por dia, com [volta testada](#voltar-a-uma-cópia-de-segurança) |
| [Governo Digital](https://www.gov.br/governodigital/pt-br/privacidade-e-seguranca/ppsi-2.0/arquivos/guia-sobre-seguranca-da-informacao-desde-a-concepcao-e-por-padrao-v1-0-v281026.pdf) (guia para órgãos públicos) | Canal para avisar falhas de segurança e teste da volta das cópias | [Aviso privado](SECURITY.md) no GitHub; um teste automático restaura uma cópia a cada mudança no app |
| [NIST](https://nvlpubs.nist.gov/nistpubs/specialpublications/nist.sp.800-218.pdf) (EUA) | Configuração segura por padrão, testes e um código para conferir cada instalador | Só aceita conexões do próprio computador; testes em cada mudança; SHA-256 de cada instalador em Releases |
| NIST | Vigiar as falhas das bibliotecas usadas e listar os componentes | Alerta automático do GitHub; lista de componentes (SBOM) em cada versão, desde a 0.7.0 |
| [CISA](https://www.cisa.gov/resources-tools/resources/product-security-bad-practices) (EUA) | Dizer como avisar falhas e até quando cada versão tem suporte | [Política de segurança](SECURITY.md): cada versão recebe correções até sair a próxima |
| [OCDE](https://www.oecd.org/content/dam/oecd/en/publications/reports/2026/02/digital-financial-literacy-core-competency-framework-for-adults-in-asean_cc547db8/be938ace-en.pdf) | Preferir apps de orçamento imparciais e conferir a privacidade antes de usar | Sem anúncios nem venda de produtos; código aberto; o que sai do computador está em [Seus dados](#seus-dados) |

A [CVM](https://conteudo.cvm.gov.br/export/sites/cvm/legislacao/resolucoes/anexos/001/resol019consolid.pdf) regula a recomendação individualizada de investimentos, também quando feita por algoritmo. O app faz contas e não recomenda investimentos.

**O que ainda não atende:** o banco e as cópias não são criptografados pelo app, como o Governo Digital recomenda para as cópias, e os
instaladores não têm assinatura digital paga, que o NIST cita como exemplo. Para o primeiro, ligue a criptografia do disco: FileVault no Mac ou BitLocker no Windows.
Ela não protege a cópia que vai para a nuvem.

Achou uma falha de segurança? [Avise em particular](SECURITY.md).

Esta é uma conferência nossa, não uma certificação: nenhum desses órgãos avaliou ou aprovou o app.

## De onde vêm os métodos

O que a pesquisa apoia, o que ela contraria e o que é só regra prática em cada conta do app, inclusive na comparação dos fundos imobiliários: [REFERENCIAS.md](REFERENCIAS.md).

## Regras dos valores

- O valor digitado por você vence sempre; nenhuma importação o substitui.
- O realizado substitui o projetado; o contrário, nunca.
- A fatura do banco é a oficial: depois de gravada, as compras dela no app são as do arquivo.
- Célula vazia (`—`) quer dizer "sem dado", não zero.

## Linha de comando

Os comandos que gravam mostram antes uma prévia; repita com `--confirmar` para gravar.

```bash
npm run fin -- definir "Supermercado" 2026-10 1.234,56
npm run fin -- grade 2026
```

Rode `npm run fin` para ver todos os comandos. **Não use `npx fin`:** ele baixa um pacote de terceiros sem relação com este.

## Desenvolver

Quer ajudar? Veja [como contribuir](CONTRIBUTING.md).

```bash
npm test
npm run lint
npm run typecheck
```

Para editar a interface, deixe `npm run server` aberto, rode `npm run web` em outro terminal e abra <http://127.0.0.1:5173>.

Os testes usam dados fictícios. Os que conferem arquivos reais são pulados se faltar a variável `FINAPP_AMOSTRAS`, a pasta
com esses arquivos e com o `esperado.json`, que diz o que cada um deve dar.

| Pasta | Conteúdo |
|---|---|
| `packages/core` | Regras, cálculos e leitores de arquivo, sem tela nem disco |
| `packages/store` | Banco SQLite e lotes de importação |
| `apps/server` | Servidor local |
| `apps/web` | Interface (React + Vite) |
| `apps/cli` | Comando `fin` |
| `apps/mac` | Janela do Mac (Swift + WebKit) |
| `apps/windows` | Janela (C# + WebView2) e instalador do Windows |

## Para outras pessoas usarem

O que falta está no [roadmap](ROADMAP.md#para-outras-pessoas-usarem), junto com os próximos passos do app.

## Apoiar o projeto

O app é gratuito. Se ele ajuda você, pode doar por Pix ou, de fora do Brasil, pelo
[GitHub Sponsors](https://github.com/sponsors/diogoprov). A doação é opcional e não libera nenhuma função.

| R$ 10 | R$ 25 | R$ 50 | Outro valor |
|:---:|:---:|:---:|:---:|
| <img src="assets/pix/pix-10.png" width="160" alt="QR code Pix de R$ 10"> | <img src="assets/pix/pix-25.png" width="160" alt="QR code Pix de R$ 25"> | <img src="assets/pix/pix-50.png" width="160" alt="QR code Pix de R$ 50"> | <img src="assets/pix/pix-livre.png" width="160" alt="QR code Pix sem valor definido"> |

Aponte a câmera do app do seu banco para um dos códigos. No celular, copie um código abaixo e cole em **Pix Copia e Cola**.
Antes de pagar, confira se quem recebe é Diogo Borges Provete.

**R$ 10**

```text
00020126580014br.gov.bcb.pix013662888049-9284-461a-9409-69af150afe18520400005303986540510.005802BR5920DIOGO BORGES PROVETE6012CAMPO GRANDE62070503***6304060D
```

**R$ 25**

```text
00020126580014br.gov.bcb.pix013662888049-9284-461a-9409-69af150afe18520400005303986540525.005802BR5920DIOGO BORGES PROVETE6012CAMPO GRANDE62070503***630459F2
```

**R$ 50**

```text
00020126580014br.gov.bcb.pix013662888049-9284-461a-9409-69af150afe18520400005303986540550.005802BR5920DIOGO BORGES PROVETE6012CAMPO GRANDE62070503***63042450
```

**Outro valor**

```text
00020126580014br.gov.bcb.pix013662888049-9284-461a-9409-69af150afe185204000053039865802BR5920DIOGO BORGES PROVETE6012CAMPO GRANDE62070503***6304CC4C
```

Ou use a chave Pix aleatória:

```text
62888049-9284-461a-9409-69af150afe18
```

## Aviso

O app organiza informações e faz contas. Não é recomendação de investimento nem substitui contador. Confira os valores com os
documentos oficiais antes de declarar o Imposto de Renda.

## Licença

[MIT](LICENSE): use, copie, modifique e distribua o código, mantendo o aviso de autoria. Sem garantia.

A tabela de [`packages/core/src/lifeTable.ts`](packages/core/src/lifeTable.ts) vem de United Nations, Department of Economic and Social Affairs, Population Division (2024), [World Population Prospects 2024](https://population.un.org/wpp/), com a licença [CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/): só o Brasil, arredondada. O ajuste por estado, em [`stateRatios.ts`](packages/core/src/stateRatios.ts), usa as [Projeções da População do IBGE, Revisão 2024](https://www.ibge.gov.br/en/statistics/social/population/18176-population-projection.html).
