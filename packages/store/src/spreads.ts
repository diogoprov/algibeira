import type { DatabaseSync } from "node:sqlite";
import { addMonths, cameBack, cellKey, kindOf, type Spread, type SpreadKind, spreadPeriods, spreadTotal, type SpreadValue, splitParts, today, type Transaction, type TransactionPart } from "@finapp/core";
import { loadEntries, loadGrid, loadTransactions, type StoredTransaction, TransactionError } from "./transactions.js";

// Gastos diluídos que o usuário escolheu. Só a escolha é gravada; o valor é sempre o da compra ou da Planilha de agora.

export type SpreadTarget = { readonly txnId: number } | { readonly categoryId: string; readonly month: string };
export interface StoredSpread extends Spread {
  readonly id: number;
  readonly categoryId: string;
  readonly name: string;
  readonly amount: string; // "0" = o valor não está mais na Planilha
  // Parece ter sido pago de novo, e o usuário ainda não disse se dilui.
  readonly returned: { readonly txnId: number | null; readonly categoryId: string; readonly month: string; readonly name: string; readonly amount: string } | null;
}

const isExpense = (categoryId: string) => kindOf(categoryId) === "expense";
type Bought = Transaction & { readonly bankDescription?: string | null; readonly parts?: readonly TransactionPart[] };
function purchase(t: Bought, txnId: number): SpreadValue | null {
  if (t.cashDate === null || t.installment !== null || t.amount.currency !== "BRL" || t.amount.amount.lte(0)) return null;
  const parts = splitParts({ ...t, parts: t.parts ?? [] }).map((p) => ({ categoryId: p.categoryId, amount: p.amount.amount.toString() }));
  return { txnId, categoryId: t.categoryId, name: t.bankDescription ?? t.description, month: t.cashDate.slice(0, 7), parts };
}

// O que a conta pagou em cada categoria e mês: a grade sem as compras, que se diluem uma a uma.
function accountValues(db: DatabaseSync, now: Date): (categoryId: string, month: string) => SpreadValue {
  const at = (categoryId: string, month: string) => cellKey({ year: Number(month.slice(0, 4)), month: Number(month.slice(5)), categoryId });
  const grid = new Map(loadGrid(db, now).map((c) => [cellKey(c), c.amount]));
  const bought = new Map<string, Transaction[]>();
  for (const t of loadEntries(db)) if (t.cashDate !== null) bought.set(at(t.categoryId, t.cashDate.slice(0, 7)), [...(bought.get(at(t.categoryId, t.cashDate.slice(0, 7))) ?? []), t]);
  return (categoryId, month) => {
    const key = at(categoryId, month);
    const total = grid.get(key);
    const amount = total?.currency === "BRL" ? (bought.get(key) ?? []).reduce((s, t) => s.minus(t.amount.amount), total.amount) : null;
    return { txnId: null, categoryId, name: "", month, parts: amount?.gt(0) ? [{ categoryId, amount: amount.toString() }] : [] };
  };
}

interface Row { id: number; txn_id: number | null; category_id: string | null; month: string | null; kind: SpreadKind | "none" }
const rows = (db: DatabaseSync) => db.prepare("SELECT id, txn_id, category_id, month, kind FROM spread ORDER BY id").all() as unknown as Row[];

export function loadSpreads(db: DatabaseSync, now = new Date()): StoredSpread[] {
  const all = rows(db);
  if (all.length === 0) return [];
  const txns = new Map(loadTransactions(db).map((t) => [t.id, t]));
  const account = accountValues(db, now);
  const chosen = all.flatMap((r) => {
    if (r.kind === "none") return [];
    const value = r.txn_id === null ? account(r.category_id!, r.month!) : purchase(txns.get(r.txn_id)!, r.txn_id);
    return value === null ? [] : [{ ...value, id: r.id, kind: r.kind }];
  });
  const answered = { txns: new Set(all.map((r) => r.txn_id)), cells: new Set(all.map((r) => `${r.category_id}|${r.month}`)) };
  const open = [...txns.values()].filter((t) => !answered.txns.has(t.id)).flatMap((t) => purchase(t, t.id) ?? []);
  const until = today(now).slice(0, 7);
  return spreadPeriods(chosen).map((s): StoredSpread => {
    // Com outro já diluído no lugar dele, não há o que perguntar.
    const settled = s.kind === "once" || chosen.some((x) => cameBack(s, x));
    const later = s.txnId !== null ? open : Array.from({ length: 24 }, (_, i) => addMonths(s.month, i + 1))
      .filter((m) => m <= until && !answered.cells.has(`${s.categoryId}|${m}`)).map((m) => account(s.categoryId, m));
    const back = settled ? undefined : later.find((v) => cameBack(s, v));
    const name = (v: SpreadValue) => (v.txnId === null ? "" : txns.get(v.txnId)!.description);
    return {
      id: s.id, txnId: s.txnId, categoryId: s.categoryId, kind: s.kind, from: s.from, to: s.to, parts: s.parts, name: name(s), amount: spreadTotal(s).toString(),
      returned: back === undefined ? null : { txnId: back.txnId, categoryId: back.categoryId, month: back.month, name: name(back), amount: spreadTotal(back).toString() },
    };
  });
}

// Para a prévia da fatura: o mês do gasto anual que uma compra ainda não gravada parece repetir, ou null.
export function returningSpread(db: DatabaseSync): (t: Transaction) => string | null {
  const txns = new Map(loadTransactions(db).map((t) => [t.id, t]));
  const yearly = rows(db).flatMap((r) => (r.kind === "yearly" && r.txn_id !== null ? (purchase(txns.get(r.txn_id)!, r.txn_id) ?? []) : []));
  return (t) => {
    const value = purchase(t, 0);
    return value === null ? null : (yearly.find((s) => cameBack(s, value))?.month ?? null);
  };
}

// kind null para de diluir; "none" responde que não é para diluir.
export function setSpread(db: DatabaseSync, target: SpreadTarget, kind: SpreadKind | "none" | null, now = new Date()): void {
  const [where, values] = "txnId" in target ? ["txn_id = ?", [target.txnId]] : ["category_id = ? AND month = ?", [target.categoryId, target.month]];
  if (kind !== null) {
    if ("txnId" in target) {
      const t: StoredTransaction | undefined = loadTransactions(db).find((x) => x.id === target.txnId);
      if (!t) throw new TransactionError("lançamento inexistente");
      if (t.installment !== null) throw new TransactionError("Compra parcelada já se espalha pelos meses.");
      const value = purchase(t, t.id);
      if (value === null) throw new TransactionError("Só dá para diluir uma compra em reais, com fatura conhecida.");
      if (!value.parts.every((p) => isExpense(p.categoryId))) throw new TransactionError("Só dá para diluir despesa.");
    } else {
      if (!isExpense(target.categoryId)) throw new TransactionError("Só dá para diluir despesa.");
      if (accountValues(db, now)(target.categoryId, target.month).parts.length === 0) {
        throw new TransactionError("Aqui não há valor pago pela conta. Compras do cartão se diluem em Lançamentos.");
      }
    }
  }
  db.prepare(`DELETE FROM spread WHERE ${where}`).run(...values);
  if (kind === null) return;
  if ("txnId" in target) db.prepare("INSERT INTO spread (txn_id, kind) VALUES (?, ?)").run(target.txnId, kind);
  else db.prepare("INSERT INTO spread (category_id, month, kind) VALUES (?, ?, ?)").run(target.categoryId, target.month, kind);
}
