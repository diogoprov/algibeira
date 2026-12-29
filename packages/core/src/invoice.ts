import { Decimal } from "decimal.js";
import { findCategory, kindOf } from "./categories.js";
import { type Money, money } from "./money.js";
import type { Transaction } from "./transactions.js";

// Fatura de cartão lida do arquivo do banco: é a fonte oficial das compras (decisão de 28/12/2026).
export interface InvoiceLine {
  readonly date: string; // na parcela k, a data dessa parcela (como em Transaction)
  readonly description: string; // como o banco escreve
  readonly amount: Money; // BRL; estorno negativo
  readonly original: Money | null; // compra internacional: valor na moeda de origem
  readonly installment: Transaction["installment"];
}
export interface Invoice {
  readonly account: string;
  readonly dueDate: string;
  readonly lines: InvoiceLine[];
  readonly ignoredPayments: number; // pagamento da fatura anterior não é despesa
}

// "R$ 1.234,56" → 1234.56; "R$ -4,56" → -4.56. Qualquer outra forma é erro.
export function parseBRL(text: string): Money {
  const m = /^R\$ (-?)(\d{1,3}(?:\.\d{3})*,\d{2})$/.exec(text.trim());
  if (!m) throw new Error("valor fora do formato R$ 1.234,56");
  return money(new Decimal(m[1]! + m[2]!.replaceAll(".", "").replace(",", ".")), "BRL");
}

// Os bancos trazem a data da compra em todas as parcelas; aqui a parcela k fica k-1 meses depois,
// no último dia do mês quando ele é mais curto.
export function installmentDate(purchase: string, n: number): string {
  const [y, m, d] = purchase.split("-").map(Number) as [number, number, number];
  const last = new Date(Date.UTC(y, m - 1 + n, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 2 + n, Math.min(d, last))).toISOString().slice(0, 10);
}

type Row = Pick<Transaction, "date" | "amount" | "installment">;
const same = (a: Money, b: Money) => a.currency === b.currency && a.amount.equals(b.amount);
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const PENDING_DAYS = 5; // o recibo por e-mail sai no dia da compra; a fatura pode lançar dias depois

// Casa a fatura do banco com o que já está gravado para ela (às vezes com outra descrição):
// pelo valor, do par mais parecido para o menos. Depois tenta os recibos sem fatura.
export function matchInvoice<R extends Row>(lines: readonly InvoiceLine[], stored: readonly R[], pending: readonly R[]) {
  const left = new Set(lines);
  const rows = new Set(stored);
  const matched: { line: InvoiceLine; row: R }[] = [];
  const rules: ((l: InvoiceLine, r: R) => boolean)[] = [
    (l, r) => l.date === r.date && l.installment?.n === r.installment?.n,
    (l, r) => l.installment?.n === r.installment?.n,
    () => true,
  ];
  const pair = (from: Set<R>, ok: (l: InvoiceLine, r: R) => boolean, into: { line: InvoiceLine; row: R }[]) => {
    for (const line of [...left]) {
      const row = [...from].find((r) => ok(line, r));
      if (row === undefined) continue;
      left.delete(line);
      from.delete(row);
      into.push({ line, row });
    }
  };
  for (const rule of rules) pair(rows, (l, r) => same(l.amount, r.amount) && rule(l, r), matched);
  const resolved: { line: InvoiceLine; row: R }[] = [];
  pair(
    new Set(pending),
    (l, r) => (same(l.amount, r.amount) || (l.original !== null && same(l.original, r.amount))) && daysApart(l.date, r.date) <= PENDING_DAYS,
    resolved,
  );
  return { matched, resolved, fresh: [...left], missing: [...rows] };
}

const merchant = (s: string) => s.trim().toUpperCase().replace(/\s+/g, " ");

// Categoria pelo histórico do mesmo estabelecimento. Só quando é unânime: Amazon, por exemplo, já
// caiu em várias. Estorno posto em receita não conta: a próxima linha pode ser compra. Sem sugestão vai
// para "Outros", que é a fila de revisão.
export function suggestCategory(
  description: string,
  history: readonly { bankDescription: string; categoryId: string }[],
): string {
  const seen = new Set(history.filter((h) => merchant(h.bankDescription) === merchant(description) && kindOf(h.categoryId) !== "income").map((h) => h.categoryId));
  return seen.size === 1 ? [...seen][0]! : findCategory("expense", "Outros").id;
}
