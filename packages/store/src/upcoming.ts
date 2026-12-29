import type { DatabaseSync } from "node:sqlite";
import type { AccountStart, DueDay } from "@finapp/core";
import { loadCategories } from "./categories.js";
import { accountBalances, openInvoices } from "./statement.js";

export class UpcomingError extends Error {}
export interface UpcomingData {
  on: string;
  balances: (AccountStart & { typed: boolean })[];
  invoices: { account: string; name: string; dueDate: string; amount: string }[];
  due: DueDay[];
}

// O que o banco sabe para a lista de próximos vencimentos. Saldo de cada conta: o do último extrato,
// ou o digitado, se for do mesmo dia ou mais novo.
export function loadUpcoming(db: DatabaseSync, on: string): UpcomingData {
  const balances = new Map<string, UpcomingData["balances"][number]>();
  for (const b of accountBalances(db)) balances.set(b.account, { account: b.account, asOf: b.asOf, amount: b.amount.amount.toString(), typed: false }); // em ordem: fica o último
  for (const t of db.prepare("SELECT account, as_of AS asOf, amount FROM typed_balance").all() as { account: string; asOf: string; amount: string }[]) {
    if (t.asOf >= (balances.get(t.account)?.asOf ?? "")) balances.set(t.account, { ...t, typed: true });
  }
  const list = [...balances.values()].sort((a, b) => a.account.localeCompare(b.account));

  // Fatura vencida entre a data do saldo e hoje também sai dele.
  const oldest = list.map((b) => b.asOf).sort()[0] ?? on;
  const late = oldest < on
    ? openInvoices(db, oldest).filter((i) => i.dueDate < on && i.dueDate > (balances.get(i.account.replace("Cartão", "Conta"))?.asOf ?? oldest))
    : [];
  return {
    on,
    balances: list,
    invoices: [...late, ...openInvoices(db, on)].map((i) => ({
      account: i.account.replace("Cartão", "Conta"), name: `Fatura ${i.account.replace("Cartão ", "")}`, dueDate: i.dueDate, amount: i.amount.amount.toString(),
    })),
    due: (db.prepare("SELECT category_id AS categoryId, day, account FROM due_day ORDER BY category_id").all() as unknown as DueDay[]).map((d) => ({ ...d })),
  };
}

const known = (db: DatabaseSync, account: unknown) => accountBalances(db).some((b) => b.account === account);

// Sem dia e sem conta, a categoria volta a não ter nada.
export function saveDueDay(db: DatabaseSync, { categoryId, day, account }: Record<string, unknown>): void {
  if (!loadCategories(db).some((c) => c.id === categoryId && (c.kind === "income" || c.kind === "expense"))) throw new UpcomingError("Escolha a categoria.");
  if (day !== null && !(typeof day === "number" && Number.isInteger(day) && day >= 1 && day <= 31)) throw new UpcomingError("Use um dia de 1 a 31.");
  if (account !== null && !known(db, account)) throw new UpcomingError("Escolha uma conta da lista.");
  if (day === null && account === null) db.prepare("DELETE FROM due_day WHERE category_id = ?").run(String(categoryId));
  else {
    db.prepare("INSERT INTO due_day (category_id, day, account) VALUES (?, ?, ?) ON CONFLICT (category_id) DO UPDATE SET day = excluded.day, account = excluded.account")
      .run(String(categoryId), day as number | null, account as string | null);
  }
}

// Saldo de hoje, digitado; null volta ao do extrato.
export function saveTypedBalance(db: DatabaseSync, { account, amount }: Record<string, unknown>, on: string): void {
  if (!known(db, account)) throw new UpcomingError("Escolha uma conta da lista.");
  if (amount === null) return void db.prepare("DELETE FROM typed_balance WHERE account = ?").run(String(account));
  if (typeof amount !== "string" || !/^-?\d+(\.\d{1,2})?$/.test(amount)) throw new UpcomingError("Use um valor como 1.234,00.");
  db.prepare("INSERT INTO typed_balance (account, as_of, amount) VALUES (?, ?, ?) ON CONFLICT (account) DO UPDATE SET as_of = excluded.as_of, amount = excluded.amount").run(String(account), on, amount);
}
