import type { DatabaseSync } from "node:sqlite";
import {
  addTransactions,
  type BudgetCell,
  cellKey,
  type Currency,
  isTypedAmount,
  kindOf,
  money,
  splitParts,
  statementEntries,
  sum,
  today,
  type Transaction,
  type TransactionPart,
  typedDecimal,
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
  readonly parts: readonly TransactionPart[]; // o que o usuário pôs em outras categorias; vazio = inteiro
  readonly tagId: number | null;
}

export function loadTransactions(db: DatabaseSync): StoredTransaction[] {
  const rows = db.prepare("SELECT * FROM txn ORDER BY date, id").all() as unknown as {
    id: number; account: string; date: string; cash_date: string | null; amount: string; currency: Currency;
    description: string; bank_description: string | null; category_id: string; user_category_id: string | null; installment_n: number | null; installment_count: number | null; tag_id: number | null;
  }[];
  const parts = new Map<number, { category_id: string; amount: string }[]>();
  for (const p of db.prepare("SELECT txn_id, category_id, amount FROM txn_part ORDER BY rowid").all() as { txn_id: number; category_id: string; amount: string }[]) {
    parts.set(p.txn_id, [...(parts.get(p.txn_id) ?? []), p]);
  }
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
    parts: (parts.get(r.id) ?? []).map((p) => ({ categoryId: p.category_id, amount: money(p.amount, r.currency) })),
    tagId: r.tag_id,
  }));
}

// O lançamento repartido pelas categorias; inteiro, uma parte só.
export const splitStored = (t: StoredTransaction): TransactionPart[] => splitParts(t).map(({ categoryId, amount }) => ({ categoryId, amount }));

// Os mesmos lançamentos com o sinal da grade, cada parte na sua categoria. Só estorno (negativo) pode estar em
// receita, e lá ele soma. `whole` não divide: a linha do extrato traz o valor inteiro.
export function loadEntries(db: DatabaseSync, { whole = false } = {}): Transaction[] {
  return loadTransactions(db).flatMap((t) => (whole ? [t] : splitParts(t))).map((t) => (kindOf(t.categoryId) === "income" ? { ...t, amount: { ...t.amount, amount: t.amount.amount.negated() } } : t));
}

// Pedido recusado; a mensagem vai para a tela.
export class TransactionError extends Error {}

// Correção do usuário: vence a categoria da fonte. A chave de dedupe não inclui a categoria, então
// importar a fatura de novo não desfaz a escolha.
// Vários de uma vez, todos ou nenhum. `categoryId` null desfaz a escolha: volta a categoria da fonte.
export function setTransactionCategory(db: DatabaseSync, ids: readonly number[], categoryId: string | null): void {
  const kind = categoryId === null ? "expense" : loadCategories(db).find((c) => c.id === categoryId)?.kind;
  if (kind !== "expense" && kind !== "income") throw new TransactionError("categoria de renda ou despesa inexistente");
  if (kind === "income" && loadTransactions(db).some((t) => ids.includes(t.id) && !t.amount.amount.isNegative())) throw new TransactionError("Só estorno ou desconto pode ir para uma categoria de receita.");
  const update = db.prepare("UPDATE txn SET user_category_id = ? WHERE id = ?");
  db.exec("BEGIN");
  try {
    for (const id of ids) if (update.run(categoryId, id).changes !== 1) throw new TransactionError("lançamento inexistente");
    // O resto iria para onde uma parte já está.
    const clash = db.prepare("SELECT 1 FROM txn_part p JOIN txn t ON t.id = p.txn_id WHERE t.id = ? AND p.category_id = COALESCE(t.user_category_id, t.category_id)");
    if (ids.some((id) => clash.get(id) !== undefined)) throw new TransactionError("Esta compra já tem uma parte nessa categoria. Mude a divisão.");
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

// Divide uma compra mista. `parts` traz só o que sai para outras categorias, com valores positivos como o usuário
// digita; o resto fica na categoria do lançamento e não pode zerar. Lista vazia junta tudo de novo.
export function setTransactionParts(db: DatabaseSync, id: number, parts: readonly { categoryId: string; amount: string }[]): readonly TransactionPart[] {
  const t = loadTransactions(db).find((x) => x.id === id);
  if (!t) throw new TransactionError("lançamento inexistente");
  // A fatura pode trazer outro valor para um recibo.
  if (t.cashDate === null && parts.length > 0) throw new TransactionError("Espere a fatura desta compra para dividir.");
  const refund = t.amount.amount.isNegative();
  const kinds = new Map(loadCategories(db).map((c) => [c.id, c.kind]));
  if (new Set([t.categoryId, ...parts.map((p) => p.categoryId)]).size !== parts.length + 1) throw new TransactionError("Cada parte precisa de uma categoria diferente.");
  const next = parts.map((p): TransactionPart => {
    const kind = kinds.get(p.categoryId);
    if (kind !== "expense" && kind !== "income") throw new TransactionError("categoria de renda ou despesa inexistente");
    if (kind === "income" && !refund) throw new TransactionError("Só estorno ou desconto pode ir para uma categoria de receita.");
    if (!isTypedAmount(p.amount)) throw new TransactionError("Valor inválido: use, por exemplo, 1.234,00.");
    const value = money(typedDecimal(p.amount), t.amount.currency);
    if (!value.amount.isPositive() || value.amount.isZero()) throw new TransactionError("Cada parte precisa ser maior que zero.");
    return { categoryId: p.categoryId, amount: refund ? { ...value, amount: value.amount.negated() } : value };
  });
  if (sum(next.map((p) => p.amount), t.amount.currency).amount.abs().gte(t.amount.amount.abs())) throw new TransactionError("As partes precisam somar menos que o valor da compra.");
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM txn_part WHERE txn_id = ?").run(id);
    const insert = db.prepare("INSERT INTO txn_part (txn_id, category_id, amount) VALUES (?, ?, ?)");
    for (const p of next) insert.run(id, p.categoryId, p.amount.amount.toString());
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return next;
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
