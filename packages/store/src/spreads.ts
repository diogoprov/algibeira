import type { DatabaseSync } from "node:sqlite";
import { Decimal } from "decimal.js";
import { cellKey, kindOf, renewalMonths, renewals, type Spread, type SpreadKind, spreadPeriods, spreadTotal, type SpreadValue, splitParts, today, type Transaction, type TransactionPart } from "@finapp/core";
import { loadHappened } from "./statement.js";
import { loadEntries, loadGrid, loadTransactions, type StoredTransaction, TransactionError } from "./transactions.js";

// Gastos diluídos que o usuário escolheu. Só a escolha é gravada; o valor é sempre o da compra ou da Planilha de agora.

export type SpreadTarget = { readonly txnId: number } | { readonly categoryId: string; readonly month: string };
export interface StoredSpread extends Spread {
  readonly id: number;
  readonly categoryId: string;
  readonly name: string;
  readonly amount: string; // "0" = o valor não está mais na Planilha
  readonly paid: boolean; // o dinheiro já saiu; no mês aberto, pode ainda ser previsão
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
export function accountValues(db: DatabaseSync, now = new Date()): (categoryId: string, month: string) => SpreadValue {
  const at = (categoryId: string, month: string) => cellKey({ year: Number(month.slice(0, 4)), month: Number(month.slice(5)), categoryId });
  const grid = new Map(loadGrid(db, now).map((c) => [cellKey(c), c.amount]));
  const bought = new Map<string, Transaction[]>();
  for (const t of loadEntries(db)) {
    if (t.cashDate === null) continue;
    const key = at(t.categoryId, t.cashDate.slice(0, 7));
    bought.set(key, [...(bought.get(key) ?? []), t]);
  }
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
  const values = all.flatMap((r) => {
    const value = r.txn_id === null ? account(r.category_id!, r.month!) : purchase(txns.get(r.txn_id)!, r.txn_id);
    return value === null ? [] : [{ ...value, id: r.id, kind: r.kind }];
  });
  const chosen = values.flatMap((v) => (v.kind === "none" ? [] : [{ ...v, kind: v.kind }]));
  const answered = { txns: new Set(all.map((r) => r.txn_id)), cells: new Set(all.map((r) => `${r.category_id}|${r.month}`)) };
  const until = today(now).slice(0, 7);
  // O que pode ser a volta de um gasto anual sem resposta: as compras, e o que a conta pagou nas categorias dele até este mês.
  const yearly = chosen.filter((s) => s.kind === "yearly");
  const settled = renewals(yearly, values);
  const waiting = yearly.filter((s) => !settled.has(s));
  const months = [...new Set(waiting.filter((s) => s.txnId === null).flatMap((s) => renewalMonths(s.month).map((m) => `${s.categoryId}|${m}`)))];
  const open = [
    ...[...txns.values()].filter((t) => !answered.txns.has(t.id)).flatMap((t) => purchase(t, t.id) ?? []),
    ...months.filter((k) => !answered.cells.has(k)).map((k) => k.split("|") as [string, string]).filter(([, m]) => m <= until).map(([categoryId, m]) => account(categoryId, m)),
  ];
  const back = new Map([...renewals(waiting, open)].map(([s, v]) => [s.id, v]));
  const name = (v: SpreadValue) => (v.txnId === null ? "" : txns.get(v.txnId)!.description);
  const happened = loadHappened(db, now);
  const paid = (s: SpreadValue) => {
    if (s.month < until) return true;
    if (s.txnId !== null) return txns.get(s.txnId)!.date <= today(now);
    const key = cellKey({ year: Number(s.month.slice(0, 4)), month: Number(s.month.slice(5)), categoryId: s.categoryId });
    const bought = loadEntries(db).filter((t) => t.categoryId === s.categoryId && t.cashDate?.slice(0, 7) === s.month && t.date <= today(now)).reduce((sum, t) => sum.plus(t.amount.amount), new Decimal(0));
    return (happened.get(key) ?? new Decimal(0)).minus(bought).gte(spreadTotal(s));
  };
  return spreadPeriods(chosen, values).map((s): StoredSpread => {
    const r = back.get(s.id);
    return {
      id: s.id, txnId: s.txnId, categoryId: s.categoryId, kind: s.kind, from: s.from, to: s.to, parts: s.parts, name: name(s), amount: spreadTotal(s).toString(), paid: paid(s),
      returned: r === undefined ? null : { txnId: r.txnId, categoryId: r.categoryId, month: r.month, name: name(r), amount: spreadTotal(r).toString() },
    };
  });
}

// Para a prévia da fatura: o mês do gasto anual que cada compra ainda não gravada parece repetir, ou null.
export function returningSpreads(db: DatabaseSync, added: readonly Transaction[]): (string | null)[] {
  const txns = new Map(loadTransactions(db).map((t) => [t.id, t]));
  const values = rows(db).flatMap((r) => {
    const value = r.txn_id === null ? null : purchase(txns.get(r.txn_id)!, r.txn_id);
    return value === null ? [] : [{ ...value, kind: r.kind }];
  });
  const yearly = values.filter((v) => v.kind === "yearly");
  const settled = renewals(yearly, values);
  const news = added.map((t, i) => purchase(t, i));
  const back = renewals(yearly.filter((s) => !settled.has(s)), news.filter((v) => v !== null));
  return news.map((v) => [...back].find(([, x]) => x === v)?.[0].month ?? null);
}

// kind null para de diluir; "none" responde que não é para diluir.
export function setSpread(db: DatabaseSync, target: SpreadTarget, kind: SpreadKind | "none" | null, now = new Date()): void {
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
  if ("txnId" in target) {
    if (kind === null) db.prepare("DELETE FROM spread WHERE txn_id = ?").run(target.txnId);
    else db.prepare("INSERT INTO spread (txn_id, kind) VALUES (?, ?) ON CONFLICT (txn_id) DO UPDATE SET kind = excluded.kind").run(target.txnId, kind);
  } else if (kind === null) db.prepare("DELETE FROM spread WHERE category_id = ? AND month = ?").run(target.categoryId, target.month);
  else db.prepare("INSERT INTO spread (category_id, month, kind) VALUES (?, ?, ?) ON CONFLICT (category_id, month) DO UPDATE SET kind = excluded.kind").run(target.categoryId, target.month, kind);
}
