# FinApp

Aplicativo de finanças pessoais para quem tem conta no Brasil. Junta faturas de cartão, extratos, orçamento anual,
investimentos e dívidas em um só lugar, no seu computador.

- **Local:** os dados ficam em um arquivo SQLite na sua máquina. Não há conta, nuvem nem telemetria.
- **Sem senha de banco:** os dados entram pelos arquivos que você baixa do banco.
- **Só acompanha:** não paga, não transfere e não investe.

> **Estado:** em uso por uma pessoa. Categorias, contas de investimento, renda e gastos esperados, dívidas e bens já são editáveis na tela.
> Veja [Para outras pessoas usarem](#para-outras-pessoas-usarem).

## Como é

As imagens usam **dados fictícios**.

**Início:** sobra do mês, para onde foi o dinheiro e a sobra de cada mês.

![Tela Início](assets/telas/inicio.png)

**Planilha:** valor de cada categoria, mês a mês.

![Tela Planilha](assets/telas/planilha.png)

**Planejar:** sobra projetada para dois anos e onde dá para cortar. A área clara é a faixa provável: quanto mais os gastos variam de um mês
para o outro, mais larga ela fica.

![Tela Planejar](assets/telas/planejar.png)

**Investimentos:** patrimônio, carteira por instituição e divisão por classe.

![Tela Investimentos](assets/telas/investimentos.png)

## O que faz

| Tela | Para quê |
|---|---|
| Início | Quanto sobrou no mês, o que já foi gasto e o que ainda é previsão, o que falta revisar, os próximos vencimentos e se o saldo cobre cada um, para onde foi o dinheiro, um velocímetro para cada meta e aviso de mês acima da meta, sobra estimada por mês, patrimônio |
| Planilha | Categoria × mês, com o realizado separado do projetado |
| Investimentos | Patrimônio, carteira, distância até a divisão por classe que você definir, rentabilidade, liberdade financeira e aplicações do ano |
| Relatório | Resumo do ano, demonstrativo do mês, meses atípicos e apoio à declaração do Imposto de Renda |
| Dívidas e bens | Cadastro de dívidas, pagamentos, cotações do banco e bens; comparação entre amortizar e investir |
| Planejar | Renda e gastos esperados, metas de custos fixos, onde dá para cortar, alertas de mês fora do normal e de cobrança em dobro, projeção de dois anos, cenários, à vista ou parcelado |
| Lançamentos | Compras do cartão: buscar, filtrar e corrigir a categoria |
| Extratos | Liga cada lançamento da conta ao valor que já está no orçamento |
| Ajustes | Criar, renomear e esconder categorias e contas de investimento; dizer o que é custo fixo, o que aceita corte e o que entra no IR; dar uma meta de rentabilidade a cada conta; digitar o saldo do mês de uma conta |
| Importar | Recebe um ou mais arquivos, soltos na tela ou salvos em `~/FinApp/entrada`, e mostra a prévia de cada um; só grava quando você confirma |

Em **Planejar**, a análise separa cobranças que se repetem todo mês, gastos que variam, parcelas em aberto e compras avulsas.
Marque um item para ver quanto ele muda na projeção. O app vê a cobrança, não o uso: a decisão é sua.

No pé do menu, escolha entre modo claro, escuro ou automático (o padrão, que segue o sistema). A impressão usa sempre as cores claras.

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

## Instalar

### No Mac, pelo arquivo pronto

Para Mac com Apple Silicon (M1 ou mais novo) e macOS 14 ou mais novo. Não precisa de Node.

1. Baixe o `.dmg` da [versão mais recente](https://github.com/diogoprov/algibeira/releases/latest).
2. Abra o arquivo e arraste o FinApp para **Aplicativos**.
3. Abra o FinApp. O macOS bloqueia a primeira abertura, porque o app não tem a assinatura da Apple.
4. Em **Ajustes do Sistema > Privacidade e Segurança**, role até o aviso sobre o FinApp e clique em **Abrir Mesmo Assim**.

O banco é criado vazio em `~/FinApp/finapp.db`; comece pela tela **Importar**. Para atualizar, feche o app e repita os passos com a versão
nova: seus dados ficam fora do app e continuam lá.

### Pelo código

Precisa do [Node.js](https://nodejs.org) 24 ou mais novo.

```bash
npm install
npm run build
npm run server
```

Abra <http://127.0.0.1:4317>. O banco é criado vazio em `~/FinApp/finapp.db`, o mesmo que o app do Mac usa.

No Mac com Apple Silicon e macOS 14 ou mais novo, `npm run app` monta o `FinApp.app` em `/Applications`. O app pronto leva tudo dentro dele
(cerca de 190 MB) e não depende desta pasta nem do Node instalado. A montagem precisa das ferramentas de linha de comando do Xcode e, na
primeira vez, baixa o Node oficial. Feche o FinApp antes de montar de novo; ele só muda quando você roda `npm run app`.

| Variável | Padrão | Uso |
|---|---|---|
| `FINAPP_DB` | `~/FinApp/finapp.db` | Caminho do banco |
| `FINAPP_PORT` | `4317` | Porta do servidor |

### Publicar uma versão

Criar uma tag como `v1.2.3` na `main` faz o GitHub testar o código, montar o app e publicar o `.dmg` em Releases:

```bash
git tag v1.2.3
git push origin v1.2.3
```

## Seus dados

- O servidor só aceita conexões do próprio computador (`127.0.0.1`).
- A única conexão que o app faz com a internet busca CDI, IPCA, dólar e inflação esperada (Focus) no Banco Central, só quando você clica. Nenhum dado seu é enviado ao Banco Central.
- Opcional: o botão "Procurar serviços parecidos" (Planejar) usa um modelo de IA na própria máquina, pelo Bionic ou LM Studio, com o modelo
  `qwen/qwen3.8-27b`. Ele recebe só nomes e categorias de serviços. Sem ele, o resto do app funciona igual.
- Ao abrir, o app guarda uma cópia do banco por dia em `~/FinApp/backup`. Com o iCloud Drive ligado, leva a cópia também para a pasta FinApp do seu iCloud. O Início avisa se uma delas falhar. Antes de uma versão nova mudar o formato do banco, ele guarda mais uma cópia nessa pasta.
- O banco **não é criptografado** e não vai para o git. Proteja o computador e faça backup da pasta `~/FinApp`.
- O `.gitignore` bloqueia bancos, planilhas, PDFs, CSVs e OFX. Confira o que vai enviar mesmo assim.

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

## Para outras pessoas usarem

O que falta está no [roadmap](ROADMAP.md#3-para-outras-pessoas-usarem), junto com os próximos passos do app.

## Apoiar o projeto

O FinApp é gratuito. Se ele ajuda você, pode doar por Pix ou, de fora do Brasil, pelo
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

O FinApp organiza informações e faz contas. Não é recomendação de investimento nem substitui contador. Confira os valores com os
documentos oficiais antes de declarar o Imposto de Renda.

## Licença

[MIT](LICENSE): use, copie, modifique e distribua o código, mantendo o aviso de autoria. Sem garantia.
