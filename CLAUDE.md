# No Fim das Contas

App pessoal de finanças (orçamento Cerbasi, investimentos, dívidas), local-first e somente leitura.
O que vem a seguir: `ROADMAP.md`.

Até a 0.8.1 o app se chamava FinApp. A pasta `~/FinApp`, o `FinApp.exe`, o comando `fin` e as variáveis `FINAPP_*` guardam esse nome de propósito:
trocar qualquer um separa o app dos dados ou da versão já instalada.

# Regras de trabalho
- Antes de codar: declare assunções e dúvidas. Se houver mais de uma interpretação, apresente-as; não escolha em silêncio.
- Mínimo necessário: nada além do marco atual; sem abstração para uso único; sem configurabilidade não pedida.
- Mudanças cirúrgicas: toque só no que o marco exige; não refatore código fora do escopo.
- Teste primeiro: todo parser/cálculo nasce com teste (golden quando houver oráculo). "Funciona" = teste verde.
- Nunca invente formato de arquivo bancário: peça amostra anonimizada em samples/.
- Dinheiro: Decimal (decimal.js) ou centavos inteiros, moeda explícita. Nunca `number` para valor.
- Nunca sobrescrever valor com provenance=manual. Realizado substitui projetado; o inverso, nunca.
- Depois de importar no banco real (`~/FinApp/finapp.db`), confira os meses fechados contra o
  oráculo; faça backup em `~/FinApp/backup/` antes de migrar ou refazer o banco.
- Nenhuma operação financeira, nenhuma credencial bancária, nenhum dado real no git.
- UI em PT-BR; código e commits em inglês. Commits pequenos, um por passo verificável.

# Comandos
- `npm run build` (tsc -b + build da web), `npm test` (Vitest), `npm run lint` (ESLint).
- Testes golden: `FINAPP_AMOSTRAS=<pasta com faturas e extratos reais> npm test` (sem a variável, são pulados). O que cada arquivo deve dar fica em `esperado.json`, na mesma pasta: nunca no teste.
- CLI: `npm run fin -- --version`, `congelar-orcado <ano> [--confirmar]`, `definir <categoria> <AAAA-MM> <valor> [--confirmar]`, `rendimento <conta> <AAAA-MM>=<%> … [--confirmar]`, `divida <arquivo.json> [--confirmar]`, `bem <nome> <AAAA-MM-DD> <valor> [--confirmar]`, `planejar <regras.json> [--confirmar]`, `grade <ano>`. **Nunca `npx fin`**: sem o bin local linkado, o npx baixa
  um pacote homônimo e sem relação do registro npm.
- Servidor: `npm run build && node apps/server/dist/main.js` (banco em `FINAPP_DB`, padrão
  `~/FinApp/finapp.db`; porta em `FINAPP_PORT`, padrão 4317). Escuta só em 127.0.0.1.
- App do Mac: `npm run app` compila tudo e monta `/Applications/No Fim das Contas.app`, com servidor, telas e Node dentro dele. Depois de
  mudar o código, feche o app e rode `npm run app` de novo; `npm run build` não muda o app instalado.
- Web: `npm run server` e, em outro terminal, `npm run web` → http://127.0.0.1:5173
  (Vite repassa `/api` para o servidor).

# Estrutura
- `packages/core`: regras, cálculos e parsers (recebem dados já lidos), sem UI e sem I/O.
- `packages/store`: SQLite (schema, lotes de importação), usado pela CLI e pelo servidor.
- `apps/cli`: comando `fin`.
- `apps/server`: servidor local (node:http + node:sqlite).
- `apps/mac`: janela nativa (Swift + WebKit) que liga e desliga o servidor.
- `apps/windows`: a mesma janela para o Windows (C# + WebView2). Só compila no Windows; o `release.yml` monta o instalador e testa tudo em cada PR que mexe nela.
- `apps/web`: React + Vite; as telas do app.
- `site`: página do projeto, um HTML só; o único script é o contador de visitas do GoatCounter, que não entra no app. `.github/workflows/pages.yml` junta as imagens de `assets/telas` e publica.
