import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CATEGORIES } from "@finapp/core";
import { fillRules, insertCategories } from "./categories.js";

// Banco local. Valores monetários são TEXT com o Decimal
// exato: o SQLite não tem tipo decimal, e REAL seria float.
export function openStore(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true }); // num computador novo, ~/FinApp não existe
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys = ON;
    BEGIN; -- todas as tabelas em uma gravação só

    CREATE TABLE IF NOT EXISTS institution (
      id   INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL CHECK (kind IN ('bank', 'broker', 'pension', 'card'))
    ) STRICT;

    CREATE TABLE IF NOT EXISTS import_batch (
      id             INTEGER PRIMARY KEY,
      source         TEXT NOT NULL,
      file_hash      TEXT NOT NULL UNIQUE,  -- mesmo arquivo nunca é importado duas vezes
      imported_at    TEXT NOT NULL,
      parsed_count   INTEGER NOT NULL,
      inserted_count INTEGER NOT NULL,
      conflict_count INTEGER NOT NULL,
      replaced_count INTEGER NOT NULL DEFAULT 0,
      note           TEXT  -- ex.: células ignoradas e o motivo
    ) STRICT;

    CREATE TABLE IF NOT EXISTS budget_cell (
      year            INTEGER NOT NULL,
      month           INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
      category_id     TEXT NOT NULL,
      amount          TEXT NOT NULL,
      currency        TEXT NOT NULL CHECK (currency IN ('BRL', 'USD')),
      provenance      TEXT NOT NULL CHECK (provenance IN ('manual', 'import', 'rule')),
      status          TEXT NOT NULL DEFAULT 'realized' CHECK (status IN ('projected', 'realized')),
      import_batch_id INTEGER REFERENCES import_batch(id),
      PRIMARY KEY (year, month, category_id)
    ) STRICT;

    -- Categorias do usuário. O id é o que os valores guardam e nunca muda; nome e grupo, sim.
    CREATE TABLE IF NOT EXISTS category (
      position   INTEGER PRIMARY KEY,
      id         TEXT NOT NULL UNIQUE,
      kind       TEXT NOT NULL CHECK (kind IN ('income', 'expense', 'investBalance', 'investContribution')),
      group_name TEXT NOT NULL,
      name       TEXT NOT NULL,
      hidden     INTEGER NOT NULL DEFAULT 0 CHECK (hidden IN (0, 1)),
      origin     TEXT NOT NULL,
      fixed      INTEGER NOT NULL DEFAULT 0 CHECK (fixed IN (0, 1)),     -- custo fixo
      cuttable   INTEGER NOT NULL DEFAULT 0 CHECK (cuttable IN (0, 1)),  -- pode receber sugestão de corte
      tax        TEXT,  -- uso no resumo para o IR; NULL = nenhum
      locked     INTEGER NOT NULL DEFAULT 0 CHECK (locked IN (0, 1))  -- conta de investimento que não dá para resgatar agora
    ) STRICT;

    -- Orçado congelado: cópia da projeção de um ano, feita uma vez, antes do realizado chegar.
    -- Nunca é atualizada pela importação; é a base de "orçado × realizado".
    CREATE TABLE IF NOT EXISTS plan_cell (
      year        INTEGER NOT NULL,
      month       INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
      category_id TEXT NOT NULL,
      amount      TEXT NOT NULL,
      currency    TEXT NOT NULL CHECK (currency IN ('BRL', 'USD')),
      frozen_at   TEXT NOT NULL,
      PRIMARY KEY (year, month, category_id)
    ) STRICT;

    -- Lançamentos individuais (cartão e Pix). Somados à grade na leitura, pelo mês de cash_date.
    CREATE TABLE IF NOT EXISTS txn (
      id                INTEGER PRIMARY KEY,
      account           TEXT NOT NULL,
      date              TEXT NOT NULL,
      cash_date         TEXT,  -- NULL = não se sabe quando sai da conta; fica fora da grade
      amount            TEXT NOT NULL,
      currency          TEXT NOT NULL CHECK (currency IN ('BRL', 'USD')),
      description       TEXT NOT NULL,
      bank_description  TEXT,  -- como a fatura do banco escreve; base da sugestão de categoria
      category_id       TEXT NOT NULL,  -- como veio da fonte; nunca muda
      user_category_id  TEXT,           -- escolhida pelo usuário; vence category_id
      installment_n     INTEGER,
      installment_count INTEGER,
      dedupe_key        TEXT NOT NULL UNIQUE,
      import_batch_id   INTEGER NOT NULL REFERENCES import_batch(id),
      tag_id            INTEGER REFERENCES tag(id) ON DELETE SET NULL,
      note_id           INTEGER REFERENCES note(id) ON DELETE SET NULL
    ) STRICT;

    -- Marcadores do usuário: cruzam categorias e só somam. Compra e linha de extrato têm no máximo um.
    CREATE TABLE IF NOT EXISTS tag (
      id   INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE
    ) STRICT;

    -- Nota do usuário, a mesma em todas as parcelas da compra, e os arquivos dela, que ficam na pasta anexos/.
    CREATE TABLE IF NOT EXISTS note (
      id     INTEGER PRIMARY KEY,
      text   TEXT NOT NULL,
      origin TEXT  -- a compra que uma fatura tirou do app, para a nota que ficou solta
    ) STRICT;
    CREATE TABLE IF NOT EXISTS attachment (
      id      INTEGER PRIMARY KEY,
      note_id INTEGER NOT NULL REFERENCES note(id) ON DELETE CASCADE,
      name    TEXT NOT NULL,  -- como o usuário o chamava
      file    TEXT NOT NULL,  -- nome na pasta; o mesmo arquivo pode servir a mais de uma nota
      size    INTEGER NOT NULL
    ) STRICT;

    -- Gasto grande fora das médias: uma compra, ou o que a conta pagou numa categoria em um mês.
    -- yearly = conta em 12 partes; once = não conta; none = o usuário disse que o gasto parecido não é para diluir.
    CREATE TABLE IF NOT EXISTS spread (
      id          INTEGER PRIMARY KEY,
      txn_id      INTEGER UNIQUE REFERENCES txn(id) ON DELETE CASCADE,
      category_id TEXT,
      month       TEXT,
      kind        TEXT NOT NULL CHECK (kind IN ('yearly', 'once', 'none')),
      UNIQUE (category_id, month),
      CHECK ((txn_id IS NULL) = (category_id IS NOT NULL) AND (txn_id IS NULL) = (month IS NOT NULL))
    ) STRICT;

    -- Pedaços de uma compra mista que o usuário pôs em outra categoria. O resto fica na categoria do lançamento.
    CREATE TABLE IF NOT EXISTS txn_part (
      txn_id      INTEGER NOT NULL REFERENCES txn(id) ON DELETE CASCADE,
      category_id TEXT NOT NULL,
      amount      TEXT NOT NULL,  -- mesmo sinal e moeda do lançamento
      PRIMARY KEY (txn_id, category_id)
    ) STRICT;

    -- Faturas importadas do arquivo do próprio banco: são as oficiais.
    CREATE TABLE IF NOT EXISTS invoice (
      account         TEXT NOT NULL,
      due_date        TEXT NOT NULL,
      total           TEXT NOT NULL,
      import_batch_id INTEGER NOT NULL REFERENCES import_batch(id),
      PRIMARY KEY (account, due_date)
    ) STRICT;

    -- Extratos de conta, para conferência com o orçamento. Só entram na grade os rendimentos e os
    -- lançamentos com decision = 'entry'.
    CREATE TABLE IF NOT EXISTS statement (
      id              INTEGER PRIMARY KEY,
      account         TEXT NOT NULL,
      holder          TEXT,
      from_date       TEXT NOT NULL,
      to_date         TEXT NOT NULL,
      opening_balance TEXT,  -- BRL, antes do primeiro lançamento; NULL = extrato vazio ou anterior ao v9
      import_batch_id INTEGER NOT NULL REFERENCES import_batch(id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS statement_line (
      id              INTEGER PRIMARY KEY,
      account         TEXT NOT NULL,
      date            TEXT NOT NULL,
      amount          TEXT NOT NULL,  -- BRL; entrada positiva, saída negativa
      description     TEXT NOT NULL,
      dedupe_key      TEXT NOT NULL UNIQUE,
      import_batch_id INTEGER NOT NULL REFERENCES import_batch(id),
      decision        TEXT CHECK (decision IN ('budgeted', 'entry', 'outside')),
      category_id     TEXT,
      tag_id          INTEGER REFERENCES tag(id) ON DELETE SET NULL,
      note_id         INTEGER REFERENCES note(id) ON DELETE SET NULL
    ) STRICT;

    -- Séries públicas do Banco Central, por mês. O mês em curso é parcial e muda a cada atualização.
    CREATE TABLE IF NOT EXISTS rate (
      series TEXT NOT NULL CHECK (series IN ('cdi', 'usd', 'ipca')),
      month  TEXT NOT NULL,  -- AAAA-MM
      value  TEXT NOT NULL,  -- cdi e ipca: % no mês; usd: R$ por dólar (venda) no fim do mês
      PRIMARY KEY (series, month)
    ) STRICT;
    -- CDI de cada dia útil, em %: compara com cotas, que não são de fim de mês exato.
    CREATE TABLE IF NOT EXISTS cdi_day (
      day   TEXT PRIMARY KEY,  -- AAAA-MM-DD
      value TEXT NOT NULL
    ) STRICT;

    -- Rentabilidade do mês fechado, em %, informada pela instituição e digitada pelo usuário: para
    -- conta com vários ativos, que não tem uma cota única.
    CREATE TABLE IF NOT EXISTS account_return (
      account TEXT NOT NULL,
      month   TEXT NOT NULL,  -- AAAA-MM
      percent TEXT NOT NULL,
      PRIMARY KEY (account, month)
    ) STRICT;

    -- Dívidas, em reais. Parcela = valor contratual; o desconto por antecipação fica no
    -- valor pago e nas cotações, nunca altera o contrato.
    CREATE TABLE IF NOT EXISTS debt (
      id    TEXT PRIMARY KEY,
      name  TEXT NOT NULL,
      start TEXT NOT NULL  -- AAAA-MM-DD
    ) STRICT;
    CREATE TABLE IF NOT EXISTS debt_installment (
      debt_id     TEXT NOT NULL REFERENCES debt(id),
      number      INTEGER NOT NULL,
      due_date    TEXT NOT NULL,  -- AAAA-MM-DD, ou AAAA-MM sem dia combinado
      amount      TEXT NOT NULL,
      paid_date   TEXT,
      paid_amount TEXT,
      PRIMARY KEY (debt_id, number),
      CHECK ((paid_date IS NULL) = (paid_amount IS NULL))
    ) STRICT;
    CREATE TABLE IF NOT EXISTS payoff_quote (
      debt_id  TEXT NOT NULL REFERENCES debt(id),
      number   INTEGER NOT NULL,
      pay_date TEXT NOT NULL,
      amount   TEXT NOT NULL,
      PRIMARY KEY (debt_id, number, pay_date)
    ) STRICT;

    -- Valores mensais esperados, em reais, usados só na tela Planejar: não entram na grade.
    CREATE TABLE IF NOT EXISTS recurring_rule (
      id          INTEGER PRIMARY KEY,
      category_id TEXT NOT NULL,
      from_month  TEXT NOT NULL,  -- AAAA-MM
      to_month    TEXT NOT NULL,
      amount      TEXT NOT NULL,
      variable    INTEGER NOT NULL CHECK (variable IN (0, 1)),
      adjusts     INTEGER NOT NULL DEFAULT 0 CHECK (adjusts IN (0, 1)), -- corrigido pela inflação
      price_base  TEXT NOT NULL   -- AAAA-MM: o valor está em preços deste mês
    ) STRICT;

    -- Dia do mês em que cada categoria costuma vencer ou cair, e a conta. Só na lista de próximos vencimentos.
    CREATE TABLE IF NOT EXISTS due_day (
      category_id TEXT PRIMARY KEY,
      day         INTEGER CHECK (day BETWEEN 1 AND 31),  -- NULL = sem dia; 31 = último dia do mês
      account     TEXT                                   -- NULL = conta não informada
    ) STRICT;

    -- Saldo que o usuário digitou para uma conta. Extrato de data posterior passa a valer no lugar.
    CREATE TABLE IF NOT EXISTS typed_balance (
      account TEXT PRIMARY KEY,
      as_of   TEXT NOT NULL,  -- AAAA-MM-DD
      amount  TEXT NOT NULL   -- BRL
    ) STRICT;

    -- Inflação esperada (IPCA) de cada ano, em %: mediana do Boletim Focus.
    CREATE TABLE IF NOT EXISTS expected_inflation (
      year    INTEGER PRIMARY KEY,
      percent TEXT NOT NULL,
      as_of   TEXT NOT NULL  -- AAAA-MM-DD: data da pesquisa
    ) STRICT;

    -- Meta de rentabilidade de uma conta de investimento: IPCA + taxa em % ao ano. É por ano porque ela muda:
    -- sem a taxa de um ano, não há comparação com a meta nele.
    CREATE TABLE IF NOT EXISTS account_goal (
      category_id TEXT NOT NULL,
      year        TEXT NOT NULL,
      rate        TEXT NOT NULL,
      PRIMARY KEY (category_id, year)
    ) STRICT;

    -- Meta de gasto por mês, em reais: de um grupo de despesa ou, com target vazio, de todos os custos fixos.
    CREATE TABLE IF NOT EXISTS spending_goal (
      target TEXT PRIMARY KEY,
      amount TEXT NOT NULL
    ) STRICT;

    -- Classe que o usuário deu a um ativo. Sem linha aqui, vale a que vem no arquivo da instituição, se vier.
    CREATE TABLE IF NOT EXISTS asset_class (
      account    TEXT NOT NULL,
      asset      TEXT NOT NULL,
      class_name TEXT NOT NULL,
      PRIMARY KEY (account, asset)
    ) STRICT;

    -- Porcentagem da carteira que o usuário quer em cada classe; juntas somam 100.
    CREATE TABLE IF NOT EXISTS class_goal (
      class_name TEXT PRIMARY KEY,
      percent    TEXT NOT NULL
    ) STRICT;

    -- Escolhas do usuário que não são lançamento, como a aparência, a liquidez e a reserva de emergência.
    CREATE TABLE IF NOT EXISTS setting (
      name  TEXT PRIMARY KEY,
      value TEXT NOT NULL
    ) STRICT;

    -- Valor de um bem (carro, imóvel) em reais, informado pelo usuário em uma data.
    CREATE TABLE IF NOT EXISTS asset_value (
      name   TEXT NOT NULL,
      as_of  TEXT NOT NULL,  -- AAAA-MM-DD
      amount TEXT NOT NULL,
      PRIMARY KEY (name, as_of)
    ) STRICT;

    -- Posição de cada ativo no fim do mês, lida do arquivo da instituição.
    CREATE TABLE IF NOT EXISTS holding (
      account         TEXT NOT NULL,
      month           TEXT NOT NULL,  -- AAAA-MM
      as_of           TEXT NOT NULL,  -- dia do preço usado
      name            TEXT NOT NULL,
      quantity        TEXT,           -- NULL = o arquivo não informa
      price           TEXT,           -- NULL = o arquivo não informa
      value           TEXT NOT NULL,  -- na moeda da coluna currency
      import_batch_id INTEGER NOT NULL REFERENCES import_batch(id),
      currency        TEXT NOT NULL DEFAULT 'BRL' CHECK (currency IN ('BRL', 'USD')),
      PRIMARY KEY (account, month, name)
    ) STRICT;

    -- Renda e imposto retido de cada holerite ou informe do ano. Sem CPF, matrícula ou conta.
    CREATE TABLE IF NOT EXISTS pay_record (
      payer           TEXT NOT NULL,
      period          TEXT NOT NULL,  -- AAAA-MM do pagamento, ou AAAA no informe do ano
      income          TEXT NOT NULL,  -- tributável, com férias e sem 13º
      repaid          TEXT,           -- NULL = o informe não separa
      social          TEXT NOT NULL,
      withheld        TEXT NOT NULL,
      fund            TEXT NOT NULL,
      sponsor         TEXT,           -- NULL = o holerite não mostra
      health_back     TEXT,           -- NULL = o holerite não mostra
      once_income     TEXT NOT NULL,  -- parte de income que não se repete
      once_repaid     TEXT NOT NULL,
      import_batch_id INTEGER NOT NULL REFERENCES import_batch(id),
      PRIMARY KEY (payer, period)
    ) STRICT;

    -- Parte do governo no fundo do servidor, por mês em que entrou, sem o 13º. Vem do extrato do fundo.
    CREATE TABLE IF NOT EXISTS sponsor_part (
      month           TEXT PRIMARY KEY,  -- AAAA-MM
      amount          TEXT NOT NULL,
      import_batch_id INTEGER NOT NULL REFERENCES import_batch(id)
    ) STRICT;
    COMMIT;
  `);
  migrate(db);
  return db;
}

// Versão do schema em PRAGMA user_version. Banco novo já nasce na versão atual (as tabelas acima
// têm todas as colunas); banco antigo recebe as migrações em ordem, cada uma numa transação.
export const SCHEMA_VERSION = 31;

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return cols.some((c) => c.name === column);
}

function migrate(db: DatabaseSync): void {
  const { user_version: version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  if (version >= SCHEMA_VERSION) return;

  db.exec("BEGIN");
  try {
    // v2 (20/12/2026): status projetado/realizado. Bancos do M1 não tinham a coluna.
    // O que veio do Orçamento Vivo é projetado (a mesma regra do importador atual);
    // o resto (planilha de 2026) é realizado.
    if (!hasColumn(db, "budget_cell", "status")) {
      db.exec(`
        ALTER TABLE budget_cell ADD COLUMN status TEXT NOT NULL DEFAULT 'realized'
          CHECK (status IN ('projected', 'realized'));
        UPDATE budget_cell SET status = 'projected'
          WHERE import_batch_id IN (SELECT id FROM import_batch WHERE source = 'Orçamento Vivo');
      `);
    }
    if (!hasColumn(db, "import_batch", "replaced_count")) {
      db.exec("ALTER TABLE import_batch ADD COLUMN replaced_count INTEGER NOT NULL DEFAULT 0");
    }
    // v3 (20/12/2026): nota do lote (células ignoradas na importação e o motivo).
    if (!hasColumn(db, "import_batch", "note")) {
      db.exec("ALTER TABLE import_batch ADD COLUMN note TEXT");
    }
    // v4 (20/12/2026): tabela plan_cell (orçado congelado). O CREATE TABLE IF NOT EXISTS acima já a
    // cria em banco antigo; não há dado a migrar. v5 (27/12/2026): tabela txn, idem.
    // v6 (27/12/2026): categoria corrigida pelo usuário.
    if (!hasColumn(db, "txn", "user_category_id")) {
      db.exec("ALTER TABLE txn ADD COLUMN user_category_id TEXT");
    }
    // v7 (28/12/2026): fatura do banco (tabela invoice, criada acima). O cartão das faturas em CSV
    // foi identificado como o da XP; o nome também está no começo da chave de dedupe.
    if (!hasColumn(db, "txn", "bank_description")) {
      db.exec(`
        ALTER TABLE txn ADD COLUMN bank_description TEXT;
        UPDATE txn SET account = 'Cartão XP',
          dedupe_key = 'Cartão XP' || substr(dedupe_key, length('Cartão das faturas em CSV') + 1)
          WHERE account = 'Cartão das faturas em CSV';
      `);
    }
    // v8 (28/12/2026): extratos (tabelas statement e statement_line, criadas acima).
    // v9 (28/12/2026): saldo inicial do extrato; tabela rate (criada acima).
    if (!hasColumn(db, "statement", "opening_balance")) {
      db.exec("ALTER TABLE statement ADD COLUMN opening_balance TEXT");
    }
    // v10 (28/12/2026): tabelas holding e cdi_day (criadas acima).
    // v11 (28/12/2026): moeda do ativo. O que já estava gravado (FUNPRESP) é em reais.
    if (!hasColumn(db, "holding", "currency")) {
      db.exec("ALTER TABLE holding ADD COLUMN currency TEXT NOT NULL DEFAULT 'BRL' CHECK (currency IN ('BRL', 'USD'))");
    }
    // v12 (28/12/2026): quantidade e preço podem faltar (fundos e previdência da XP). O SQLite não
    // tira NOT NULL de coluna existente: a tabela é refeita com as mesmas linhas.
    const columns = db.prepare("PRAGMA table_info(holding)").all() as { name: string; notnull: number }[];
    if (columns.some((c) => c.name === "price" && c.notnull === 1)) {
      db.exec(`
        CREATE TABLE holding_v12 (
          account TEXT NOT NULL, month TEXT NOT NULL, as_of TEXT NOT NULL, name TEXT NOT NULL,
          quantity TEXT, price TEXT, value TEXT NOT NULL,
          import_batch_id INTEGER NOT NULL REFERENCES import_batch(id),
          currency TEXT NOT NULL DEFAULT 'BRL' CHECK (currency IN ('BRL', 'USD')),
          PRIMARY KEY (account, month, name)
        ) STRICT;
        INSERT INTO holding_v12 (account, month, as_of, name, quantity, price, value, import_batch_id, currency)
          SELECT account, month, as_of, name, quantity, price, value, import_batch_id, currency FROM holding;
        DROP TABLE holding;
        ALTER TABLE holding_v12 RENAME TO holding;
      `);
    }
    // v13 (28/12/2026): tabela account_return (criada acima).
    // v14 (28/12/2026): série ipca. O CHECK de uma coluna não se altera: a tabela é refeita.
    const { sql } = db.prepare("SELECT sql FROM sqlite_master WHERE name = 'rate'").get() as { sql: string };
    if (!sql.includes("'ipca'")) {
      db.exec(`
        CREATE TABLE rate_v14 (
          series TEXT NOT NULL CHECK (series IN ('cdi', 'usd', 'ipca')), month TEXT NOT NULL, value TEXT NOT NULL,
          PRIMARY KEY (series, month)
        ) STRICT;
        INSERT INTO rate_v14 (series, month, value) SELECT series, month, value FROM rate;
        DROP TABLE rate;
        ALTER TABLE rate_v14 RENAME TO rate;
      `);
    }
    // v15 (28/12/2026): debt, debt_installment, payoff_quote e asset_value (criadas acima).
    // v16 (28/12/2026): recurring_rule (criada acima).
    if (version === 16) {
      // v17 (28/12/2026): regra corrigida pela inflação.
      db.exec("ALTER TABLE recurring_rule ADD COLUMN adjusts INTEGER NOT NULL DEFAULT 0 CHECK (adjusts IN (0, 1))");
    }
    // v23 (28/12/2026): regras de cada categoria, que o código decidia pelo nome. Vem antes da v18, que já grava as colunas.
    if (!hasColumn(db, "category", "fixed")) {
      db.exec(`
        ALTER TABLE category ADD COLUMN fixed INTEGER NOT NULL DEFAULT 0 CHECK (fixed IN (0, 1));
        ALTER TABLE category ADD COLUMN cuttable INTEGER NOT NULL DEFAULT 0 CHECK (cuttable IN (0, 1));
        ALTER TABLE category ADD COLUMN tax TEXT;
      `);
      fillRules(db);
    }
    if (!hasColumn(db, "category", "locked")) db.exec("ALTER TABLE category ADD COLUMN locked INTEGER NOT NULL DEFAULT 0 CHECK (locked IN (0, 1))");
    // v18 (28/12/2026): tabela category. Categoria que algum valor usa e não está nesta lista aparece mesmo assim (loadCategories).
    if (!db.prepare("SELECT 1 FROM category LIMIT 1").get()) insertCategories(db, CATEGORIES);
    // v24 (28/12/2026): account_goal (criada acima) e category.locked.
    // v19 (28/12/2026): mês dos preços de cada valor esperado e inflação esperada, que estavam fixos no código:
    // preços de dezembro de 2026 e o Focus de 21/12/2026. Banco novo começa sem inflação.
    if (!hasColumn(db, "recurring_rule", "price_base")) {
      db.exec(`
        ALTER TABLE recurring_rule ADD COLUMN price_base TEXT NOT NULL DEFAULT '2026-12';
        INSERT OR IGNORE INTO expected_inflation (year, percent, as_of) VALUES (2027, '5.38', '2026-12-21'), (2028, '4.07', '2026-12-21');
      `);
    }
    // v20 (28/12/2026): spending_goal (criada acima).
    // v21 (28/12/2026): asset_class e class_goal (criadas acima).
    // v22 (28/12/2026): setting (criada acima).
    // v25 (28/12/2026): a origem da categoria é só o app ou o usuário.
    db.exec("UPDATE category SET origin = 'app' WHERE origin <> 'user'");
    // v26 (29/12/2026): due_day e typed_balance (criadas acima).
    // v27 (30/12/2026): txn_part (criada acima).
    // v28 (01/01/2027): pay_record e sponsor_part (criadas acima).
    // v29 (01/01/2027): marcadores (tabela tag, criada acima).
    for (const table of ["txn", "statement_line"]) {
      if (!hasColumn(db, table, "tag_id")) db.exec(`ALTER TABLE ${table} ADD COLUMN tag_id INTEGER REFERENCES tag(id) ON DELETE SET NULL`);
    }
    // v30 (01/01/2027): spread (criada acima).
    // v31 (02/01/2027): note e attachment (criadas acima).
    for (const table of ["txn", "statement_line"]) {
      if (!hasColumn(db, table, "note_id")) db.exec(`ALTER TABLE ${table} ADD COLUMN note_id INTEGER REFERENCES note(id) ON DELETE SET NULL`);
    }
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

// Banco fora do repositório: FINAPP_DB ou ~/FinApp/finapp.db.
export function defaultDbPath(): string {
  return process.env.FINAPP_DB ?? join(homedir(), "FinApp", "finapp.db");
}
