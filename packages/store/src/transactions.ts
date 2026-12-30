import type { DatabaseSync } from "node:sqlite";
import {
  addTransactions,
  type BudgetCell,
  cellKey,
  type Currency,
  kindOf,
  money,
  statementEntries,
  today,
  type Transaction,
} from "@finapp/core";
import { loadCategories } from "./categories.js";
import { loadCells } from "./budget.js";
import { lastClosedMonth } from "./closedMonth.js";
import { withPositions } from "./position.js";
import { loadStatementLines } from "./statement.js";

export interface StoredTransaction extends Transaction {
  readonly id: number;
  readonly reviewed: boolean; // o usuário escolheu (ou confirmou) a categoria
  readonly bankDescription: string | null; // como a fatura do banco escreve
}

export function loadTransactions(db: DatabaseSync): StoredTransaction[] {
  const rows = db.prepare("SELECT * FROM txn ORDER BY date, id").all() as unknown as {
    id: number; account: string; date: string; cash_date: string | null; amount: string; currency: Currency;
    description: string; bank_description: string | null; category_id: string; user_category_id: string | null; installment_n: number | null; installment_count: number | null;
  }[];
  return rows.map((r) => ({
    id: r.id,
    reviewed: r.user_category_id !== null,
    account: r.account,
    date: r.date,
    cashDate: r.cash_date,
    amount: money(r.amount, r.currency),
    description: r.description,
    bankDescription: r.bank_description,
    categoryId: r.user_category_id ?? r.category_id,
    installment: r.installment_n === null ? null : { n: r.installment_n, of: r.installment_count! },
  }));
}

// Os mesmos lançamentos com o sinal da grade. Só estorno (negativo) pode estar em receita, e lá ele soma.
export function loadEntries(db: DatabaseSync): Transaction[] {
  return loadTransactions(db).map((t) => (kindOf(t.categoryId) === "income" ? { ...t, amount: { ...t.amount, amount: t.amount.amount.negated() } } : t));
}

// Correção do usuário: vence a categoria da fonte. A chave de dedupe não inclui a categoria, então
// importar a fatura de novo não desfaz a escolha.
// Vários de uma vez, todos ou nenhum. `categoryId` null desfaz a escolha: volta a categoria da fonte.
export function setTransactionCategory(db: DatabaseSync, ids: readonly number[], categoryId: string | null): void {
  const kind = categoryId === null ? "expense" : loadCategories(db).find((c) => c.id === categoryId)?.kind;
  if (kind !== "expense" && kind !== "income") throw new Error("categoria de renda ou despesa inexistente");
  if (kind === "income" && loadTransactions(db).some((t) => ids.includes(t.id) && !t.amount.amount.isNegative())) throw new Error("Só estorno ou desconto pode ir para uma categoria de receita.");
  const update = db.prepare("UPDATE txn SET user_category_id = ? WHERE id = ?");
  db.exec("BEGIN");
  try {
    for (const id of ids) if (update.run(categoryId, id).changes !== 1) throw new Error("lançamento inexistente");
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

// Grade como o usuário a vê: o que saiu da conta + os lançamentos do mês de caixa + o que só o
// extrato trouxe.
// Valor manual de mês fechado conta como realizado: nenhuma importação o troca, então o status
// gravado quando o mês ainda estava aberto ficaria "projetado" para sempre.
export function loadGrid(db: DatabaseSync, now = new Date()): BudgetCell[] {
  const closed = lastClosedMonth(now);
  const cells = [...loadCells(db).values()].map((c): BudgetCell => {
    const isClosed = c.year < closed.year || (c.year === closed.year && c.month <= closed.month);
    return c.provenance === "manual" && isClosed ? { ...c, status: "realized" } : c;
  });
  return addTransactions(withPositions(db, cells), [...loadEntries(db), ...statementEntries(loadStatementLines(db))], closed);
}

// A parte de cada célula que o usuário pode editar: a grade antes de somar faturas e extratos.
export const loadOwnCells = (db: DatabaseSync): Map<string, BudgetCell> =>
  new Map(withPositions(db, [...loadCells(db).values()]).map((c) => [cellKey(c), c]));

// Primeiro ano com renda ou gasto; sem nenhum, o ano corrente. Só saldo de investimento não conta: a tela do ano ficaria quase vazia.
export function firstYear(db: DatabaseSync, now = new Date()): number {
  return loadGrid(db, now)
    .filter((c) => ["income", "expense"].includes(kindOf(c.categoryId) ?? ""))
    .reduce((y, c) => Math.min(y, c.year), Number(today(now).slice(0, 4)));
}
