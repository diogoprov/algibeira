import type { DatabaseSync } from "node:sqlite";
import { type BudgetCell, dedupeKeys, money, type Provenance, type Transaction } from "@finapp/core";

// Preparam o banco dos testes direto nas tabelas, sem passar por nenhum arquivo.

// A célula gravada depois substitui a anterior.
export function putCells(db: DatabaseSync, cells: readonly BudgetCell[]): void {
  const insert = db.prepare(
    "INSERT OR REPLACE INTO budget_cell (year, month, category_id, amount, currency, provenance, status) VALUES (?, ?, ?, ?, ?, ?, ?)",
  );
  for (const c of cells) insert.run(c.year, c.month, c.categoryId, c.amount.amount.toString(), c.amount.currency, c.provenance, c.status);
}

// Grava uma célula realizada, com a origem pedida.
export function putCell(db: DatabaseSync, categoryId: string, year: number, month: number, amount: string, provenance: Provenance): void {
  putCells(db, [{ year, month, categoryId, amount: money(amount, "BRL"), provenance, status: "realized" }]);
}

// Compras que já estavam no banco antes da fatura, sem a descrição do banco.
export function putTransactions(db: DatabaseSync, txns: readonly Transaction[]): void {
  const { id } = db
    .prepare(
      `INSERT INTO import_batch (source, file_hash, imported_at, parsed_count, inserted_count, conflict_count)
       VALUES ('teste', 'teste-' || hex(randomblob(8)), '2099-01-01T00:00:00Z', ?, ?, 0) RETURNING id`,
    )
    .get(txns.length, txns.length) as { id: number };
  const insert = db.prepare(
    `INSERT INTO txn (account, date, cash_date, amount, currency, description, category_id,
                      installment_n, installment_count, dedupe_key, import_batch_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const keys = dedupeKeys(txns);
  txns.forEach((t, i) =>
    insert.run(
      t.account, t.date, t.cashDate, t.amount.amount.toString(), t.amount.currency, t.description, t.categoryId,
      t.installment?.n ?? null, t.installment?.of ?? null, keys[i]!, id,
    ),
  );
}
