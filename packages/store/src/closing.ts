import type { DatabaseSync } from "node:sqlite";
import { loadCells } from "./budget.js";
import { loadCategories } from "./categories.js";
import { withPositions } from "./position.js";

// O que falta para fechar um mês. O app não pergunta quais contas existem: espera, de cada uma, o que
// ela teve em algum dos três meses anteriores.
export interface ClosingItem {
  kind: "invoice" | "statement" | "balance";
  account: string;
  missingFrom: string | null; // extrato: primeiro dia do mês sem extrato; os outros: dia 1º; null = nada falta
}

const LOOKBACK = 3;

const shift = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};
const nextDay = (day: string) => new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10);

export function closingList(db: DatabaseSync, month: string): ClosingItem[] {
  const start = `${month}-01`;
  const end = `${shift(month, 1)}-01`; // exclusive
  const since = shift(month, -LOOKBACK);
  const item = (kind: ClosingItem["kind"], account: string, missingFrom: string | null): ClosingItem => ({ kind, account, missingFrom });

  // Fatura pelo mês do vencimento, que é o mês em que ela conta no orçamento.
  const invoices = db.prepare("SELECT account, substr(due_date, 1, 7) AS month FROM invoice WHERE due_date >= ? AND due_date < ? ORDER BY account")
    .all(`${since}-01`, end) as { account: string; month: string }[];
  const cards = [...new Set(invoices.map((i) => i.account))]
    .map((a) => item("invoice", a, invoices.some((i) => i.account === a && i.month === month) ? null : start));

  const statements = db.prepare("SELECT account, from_date AS first, to_date AS last FROM statement WHERE to_date >= ? AND from_date < ? ORDER BY account, from_date")
    .all(`${since}-01`, end) as { account: string; first: string; last: string }[];
  const accounts = [...new Set(statements.map((s) => s.account))].map((a) => {
    let day = start;
    for (const s of statements) if (s.account === a && s.first <= day && s.last >= day) day = nextDay(s.last);
    return item("statement", a, day < end ? day : null);
  });

  // Saldo de investimento, do arquivo ou digitado. Conta zerada no último mês com valor não é mais esperada.
  const balances = withPositions(db, [...loadCells(db).values()])
    .filter((c) => c.status === "realized")
    .map((c) => ({ id: c.categoryId, month: `${c.year}-${String(c.month).padStart(2, "0")}`, zero: c.amount.amount.isZero() }));
  // Posição em dólar sem o câmbio do mês não vira saldo em reais, mas o arquivo já veio.
  const held = db.prepare("SELECT 1 FROM holding WHERE account = ? AND month = ?");
  const investments = loadCategories(db).filter((c) => c.kind === "investBalance").flatMap((c) => {
    const own = balances.filter((b) => b.id === c.id);
    const last = own.filter((b) => b.month >= since && b.month < month).sort((a, b) => a.month.localeCompare(b.month)).at(-1);
    if (!last || last.zero) return [];
    return [item("balance", c.name, own.some((b) => b.month === month) || held.get(c.name, month) ? null : start)];
  });
  return [...cards, ...accounts, ...investments];
}
