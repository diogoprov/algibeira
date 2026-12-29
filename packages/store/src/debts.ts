import type { DatabaseSync } from "node:sqlite";
import { type Debt, parseBRL } from "@finapp/core";

// Grava a dívida inteira no lugar da versão anterior: o arquivo do contrato é a fonte.
export function saveDebt(db: DatabaseSync, debt: Debt): void {
  db.exec("BEGIN");
  try {
    for (const t of ["payoff_quote", "debt_installment"]) db.prepare(`DELETE FROM ${t} WHERE debt_id = ?`).run(debt.id);
    db.prepare("INSERT INTO debt (id, name, start) VALUES (?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, start = excluded.start")
      .run(debt.id, debt.name, debt.start);
    const installment = db.prepare("INSERT INTO debt_installment (debt_id, number, due_date, amount, paid_date, paid_amount) VALUES (?, ?, ?, ?, ?, ?)");
    for (const i of debt.installments) installment.run(debt.id, i.number, i.dueDate, i.amount, i.paid?.date ?? null, i.paid?.amount ?? null);
    const quote = db.prepare("INSERT INTO payoff_quote (debt_id, number, pay_date, amount) VALUES (?, ?, ?, ?)");
    for (const q of debt.quotes) quote.run(debt.id, q.number, q.payDate, q.amount);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function deleteDebt(db: DatabaseSync, id: string): void {
  db.exec("BEGIN");
  try {
    for (const t of ["payoff_quote", "debt_installment"]) db.prepare(`DELETE FROM ${t} WHERE debt_id = ?`).run(id);
    db.prepare("DELETE FROM debt WHERE id = ?").run(id);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function loadDebts(db: DatabaseSync): Debt[] {
  const debts = db.prepare("SELECT id, name, start FROM debt ORDER BY start, id").all() as { id: string; name: string; start: string }[];
  return debts.map((d) => ({
    ...d,
    installments: (
      db.prepare("SELECT number, due_date, amount, paid_date, paid_amount FROM debt_installment WHERE debt_id = ? ORDER BY number").all(d.id) as {
        number: number; due_date: string; amount: string; paid_date: string | null; paid_amount: string | null;
      }[]
    ).map((i) => ({
      number: i.number, dueDate: i.due_date, amount: i.amount,
      paid: i.paid_date === null ? null : { date: i.paid_date, amount: i.paid_amount! },
    })),
    quotes: (db.prepare("SELECT number, pay_date, amount FROM payoff_quote WHERE debt_id = ? ORDER BY pay_date, number").all(d.id) as {
      number: number; pay_date: string; amount: string;
    }[]).map((q) => ({ number: q.number, payDate: q.pay_date, amount: q.amount })),
  }));
}

export interface AssetValue {
  name: string;
  asOf: string;
  amount: string;
}

export function setAssetValue(db: DatabaseSync, name: string, asOf: string, amount: string, commit: boolean): AssetValue {
  if (name.trim() === "") throw new Error("informe o nome do bem");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || Number.isNaN(Date.parse(asOf)) || !new Date(asOf).toISOString().startsWith(asOf)) throw new Error("data inválida: use AAAA-MM-DD");
  if (!/^\d{1,3}(\.\d{3})*,\d{2}$/.test(amount)) throw new Error("valor inválido: use, por exemplo, 120.000,00");
  const value = { name, asOf, amount: parseBRL(`R$ ${amount}`).amount.toFixed(2) };
  if (commit) {
    db.prepare("INSERT INTO asset_value (name, as_of, amount) VALUES (?, ?, ?) ON CONFLICT (name, as_of) DO UPDATE SET amount = excluded.amount")
      .run(value.name, value.asOf, value.amount);
  }
  return value;
}

export function deleteAssetValue(db: DatabaseSync, name: string, asOf: string): void {
  db.prepare("DELETE FROM asset_value WHERE name = ? AND as_of = ?").run(name, asOf);
}

export function loadAssetValues(db: DatabaseSync): AssetValue[] {
  return db.prepare("SELECT name, as_of AS asOf, amount FROM asset_value ORDER BY name, as_of").all().map((r) => ({ ...r })) as unknown as AssetValue[];
}
