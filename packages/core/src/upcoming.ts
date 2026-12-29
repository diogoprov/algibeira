import { Decimal } from "decimal.js";
import { kindOf } from "./categories.js";
import type { Debt } from "./debts.js";
import { addMonths } from "./projection.js";

// Próximos vencimentos: o que entra e sai nos próximos dias, em ordem, e se o saldo cobre cada um.
// A projeção é por mês; aqui o que conta é o dia.
export interface Expected {
  categoryId: string;
  month: string; // AAAA-MM
  amount: Decimal; // valor da célula, com o sinal da grade
  left: Decimal; // o que ainda não aconteceu: nem comprado no cartão, nem confirmado no extrato
}
export interface DueDay {
  categoryId: string;
  day: number | null; // 31 = último dia do mês
  account: string | null; // de onde sai ou onde entra
}
export interface AccountStart {
  account: string;
  asOf: string; // o saldo já inclui este dia
  amount: string;
}
export interface UpcomingInput {
  on: string; // hoje
  days: number;
  balances: readonly AccountStart[];
  invoices: readonly { account: string; name: string; dueDate: string; amount: string }[];
  debts: readonly Debt[];
  expected: readonly Expected[];
  due: readonly DueDay[];
}
export interface UpcomingItem {
  kind: "invoice" | "debt" | "expected";
  date: string | null; // null = sem dia
  month: string;
  name: string | null; // null = o nome da categoria
  categoryId: string | null;
  account: string | null;
  amount: string; // entrada positiva, saída negativa
  balance: string | null; // soma das contas depois deste item
}

const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
const lastDay = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
const byDate = (a: UpcomingItem, b: UpcomingItem) => (a.date ?? a.month).localeCompare(b.date ?? b.month) || new Decimal(b.amount).comparedTo(a.amount);

export function upcoming({ on, days, balances, invoices, debts, expected, due }: UpcomingInput) {
  const until = addDays(on, days);
  const month0 = on.slice(0, 7);
  const start = addMonths(month0, -1); // o que venceu há pouco pode não estar ainda no saldo
  const inWindow = (month: string) => month >= start && month <= until.slice(0, 7);
  const dueOf = (categoryId: string | null) => due.find((d) => d.categoryId === categoryId);
  const all: UpcomingItem[] = invoices.map((i) => ({
    kind: "invoice", date: i.dueDate, month: i.dueDate.slice(0, 7), name: i.name, categoryId: null, account: i.account, amount: new Decimal(i.amount).negated().toString(), balance: null,
  }));

  // A parcela costuma estar também entre os valores do mês: casa pelo valor e conta uma vez só.
  const rest = new Set(expected.filter((e) => inWindow(e.month)));
  for (const d of debts) {
    for (const i of d.installments) {
      const month = i.dueDate.slice(0, 7);
      if (i.paid !== null || !inWindow(month)) continue;
      const same = [...rest].find((e) => e.month === month && kindOf(e.categoryId) === "expense" && e.amount.eq(i.amount));
      if (same) rest.delete(same);
      if (same?.left.isZero()) continue; // paga, segundo o extrato
      all.push({
        kind: "debt", date: i.dueDate.length === 10 ? i.dueDate : null, month, name: d.name, categoryId: same?.categoryId ?? null,
        account: dueOf(same?.categoryId ?? null)?.account ?? null, amount: new Decimal(i.amount).negated().toString(), balance: null,
      });
    }
  }
  for (const e of rest) {
    const income = kindOf(e.categoryId) === "income";
    if (e.left.isZero() || (income && e.left.isNeg())) continue;
    const d = dueOf(e.categoryId);
    // Reembolso esperado (despesa negativa) não tem dia certo: contar com ele esconderia uma falta.
    const day = e.left.isNeg() ? null : d?.day ?? null;
    all.push({
      kind: "expected", date: day === null ? null : `${e.month}-${String(Math.min(day, lastDay(e.month))).padStart(2, "0")}`, month: e.month, name: null,
      categoryId: e.categoryId, account: d?.account ?? null, amount: (income ? e.left : e.left.negated()).toString(), balance: null,
    });
  }

  // O saldo já inclui tudo até o dia dele. O que vencia até lá e o extrato não confirma fica para conferir.
  // A fatura não passa por aqui: ela só vem se ainda não foi paga.
  const latest = balances.map((b) => b.asOf).sort().at(-1) ?? addDays(on, -1);
  const covered = (i: UpcomingItem) => i.kind !== "invoice" && i.date !== null && i.date <= (balances.find((b) => b.account === i.account)?.asOf ?? latest);
  const dated = all.filter((i) => i.date !== null && i.date <= until && !covered(i)).sort(byDate);

  // Valor esperado do mês passado que o saldo já cobre não é pendência: a conferência dele fica em Extratos.
  const open = (i: UpcomingItem) => i.kind !== "expected" || i.month >= month0;

  // O dia vale pelo saldo no fim dele: a ordem dentro do dia não é conhecida.
  const walk = (start: Decimal, list: readonly UpcomingItem[]) => {
    let balance = start;
    let short: { date: string; missing: string } | null = null;
    let lowest = { date: on, balance: start };
    const after = list.map((i, n) => {
      balance = balance.plus(i.amount);
      if (list[n + 1]?.date !== i.date) {
        if (balance.lt(lowest.balance)) lowest = { date: i.date!, balance };
        if (short === null && balance.isNeg() && !balance.isZero()) short = { date: i.date!, missing: balance.negated().toString() };
      }
      return balance.toString();
    });
    return { after, short: short as { date: string; missing: string } | null, lowest: { date: lowest.date, balance: lowest.balance.toString() } };
  };
  const total = balances.length === 0 ? null : walk(Decimal.sum(...balances.map((b) => b.amount)), dated);
  return {
    until,
    items: dated.map((i, n): UpcomingItem => ({ ...i, balance: total?.after[n] ?? null })),
    undated: all.filter((i) => i.date === null && i.month >= month0).sort(byDate),
    unconfirmed: all.filter((i) => covered(i) && open(i)).sort(byDate),
    short: total?.short ?? null,
    lowest: total?.lowest ?? null,
    transfers: balances.flatMap((b) => {
      const { short } = walk(new Decimal(b.amount), dated.filter((i) => i.account === b.account));
      return short ? [{ account: b.account, ...short }] : [];
    }),
  };
}
export type Upcoming = ReturnType<typeof upcoming>;
