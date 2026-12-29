import { Decimal } from "decimal.js";
import { type Debt, debtBalance } from "@finapp/core";
import type { Part } from "./summary";

// Resposta de GET /accounts, GET /rates, GET /returns/:ano e GET /positions.
export interface AccountBalance {
  account: string;
  month: string;
  asOf: string;
  amount: string;
}
export interface MonthRates {
  month: string;
  cdi: string | null;
  ipca: string | null;
  usd: string | null;
}

export interface AccountReturn {
  account: string;
  from: string;
  to: string;
  percent: string;
  cdi: string | null;
  ofCdi: string | null;
  goal: string | null; // meta do ano, escolhida em Ajustes: IPCA + goal % ao ano
  locked: boolean; // não dá para resgatar agora
  byShare: boolean; // pela cota, e não informada pela instituição
  months: { month: string; percent: string }[];
}

export interface AccountPosition {
  account: string;
  asOf: string;
  currency: "BRL" | "USD";
  total: string;
  brl: string | null;
  assets: { name: string; quantity: string | null; price: string | null; value: string; percent: string }[];
}

export interface AssetValue {
  name: string;
  asOf: string;
  amount: string;
}

// Fatura de cartão ainda não paga na data (GET /invoices/open).
export interface OpenInvoice {
  account: string;
  dueDate: string;
  amount: string;
}

export interface NetWorth {
  parts: Part[]; // investimentos, contas, bens e dívidas (negativas)
  total: string | null; // null se faltar o saldo de alguma conta no mês
  missing: string[];
}

// Patrimônio de um mês (AAAA-MM). Conta sem saldo no mês não vale zero: o total fica sem valor.
export function netWorth(invested: string, month: string, balances: readonly AccountBalance[], others: readonly Part[] = []): NetWorth {
  const accounts = [...new Set(balances.map((b) => b.account))];
  const found = accounts.map((a) => balances.find((b) => b.account === a && b.month === month));
  const parts = [
    { name: "Investimentos", amount: invested },
    ...found.flatMap((b) => (b ? [{ name: b.account, amount: b.amount }] : [])),
    ...others,
  ];
  const missing = accounts.filter((_, i) => !found[i]);
  const complete = accounts.length > 0 && missing.length === 0;
  return { parts, missing, total: complete ? parts.reduce((s, p) => s.plus(p.amount), new Decimal(0)).toString() : null };
}

// Separa o que se tem do que se deve, os dois como valores positivos. Conta no negativo conta como dívida.
export function ownedAndOwed(parts: readonly Part[]): { owned: string; owed: string } {
  const add = (keep: (v: Decimal) => boolean) => parts.map((p) => new Decimal(p.amount)).filter(keep).reduce((s, v) => s.plus(v), new Decimal(0));
  return { owned: add((v) => v.gt(0)).toString(), owed: add((v) => v.lt(0)).abs().toString() };
}

// Bens pelo último valor informado até a data; dívidas pelo custo de quitação e faturas em aberto, negativas.
export function assetsAndDebts(assets: readonly AssetValue[], debts: readonly Debt[], on: string, invoices: readonly OpenInvoice[] = []): Part[] {
  const known = assets.filter((a) => a.asOf <= on).sort((a, b) => a.asOf.localeCompare(b.asOf));
  const latest = new Map(known.map((a) => [a.name, a.amount]));
  return [
    ...[...latest].map(([name, amount]) => ({ name, amount })).filter((a) => !new Decimal(a.amount).isZero()), // zero = vendido
    ...debts.flatMap((d) => {
      const { open, payoff } = debtBalance(d, on);
      return open.length === 0 ? [] : [{ name: `Dívida: ${d.name}`, amount: new Decimal(payoff).negated().toFixed(2) }];
    }),
    ...invoices.map((i) => ({
      name: `Fatura: ${i.account} (${i.dueDate.slice(8)}/${i.dueDate.slice(5, 7)})`,
      amount: new Decimal(i.amount).negated().toFixed(2),
    })),
  ];
}

// Soma dos bens pelo último valor informado até a data.
export const assetTotal = (assets: readonly AssetValue[], on: string): string =>
  assetsAndDebts(assets, [], on).reduce((s, p) => s.plus(p.amount), new Decimal(0)).toFixed(2);

// Parcela em aberto que vence primeiro, entre todas as dívidas. Pode já ter vencido.
export function nextInstalment(debts: readonly Debt[], on: string): { debt: string; dueDate: string; amount: string } | null {
  const open = debts.flatMap((d) => debtBalance(d, on).open.map((i) => ({ debt: d.name, dueDate: i.dueDate, amount: i.amount })));
  return open.sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0] ?? null;
}

// Taxas mensais em % → acumulado em %, por juros compostos, 2 casas. null sem nenhum mês.
export function accumulated(monthly: readonly string[]): string | null {
  if (monthly.length === 0) return null;
  return monthly.reduce((f, r) => f.times(new Decimal(r).div(100).plus(1)), new Decimal(1)).minus(1).times(100).toFixed(2);
}

export interface Series {
  name: string;
  points: (string | null)[]; // janeiro a dezembro; null = sem dado
  goalOf?: string; // é a meta desta conta
}

// Acumulado no ano de cada série, só nos meses fechados (antes de `current`, AAAA-MM). O CDI e o IPCA
// param no primeiro mês sem taxa: depois da lacuna, o acumulado estaria errado. A meta de uma conta é o IPCA
// mais o juro real do ano, na proporção dos meses.
export function returnSeries(year: number, current: string, returns: readonly AccountReturn[], rates: readonly MonthRates[]): Series[] {
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
  const closed = (points: (string | null)[]) => points.map((p, i) => (months[i]! < current ? p : null));
  const index = (key: "cdi" | "ipca") => {
    const values = months.map((m) => rates.find((r) => r.month === m)?.[key] ?? null);
    const gap = values.indexOf(null);
    return values.map((_, i) => (gap >= 0 && i >= gap ? null : accumulated(values.slice(0, i + 1) as string[])));
  };
  const ipca = index("ipca");
  const goal = (real: string) => ipca.map((p, i) => {
    if (p === null) return null;
    const growth = new Decimal(real).div(100).plus(1).pow(new Decimal(i + 1).div(12));
    return new Decimal(p).div(100).plus(1).times(growth).minus(1).times(100).toFixed(2);
  });
  return [
    { name: "CDI", points: closed(index("cdi")) },
    { name: "IPCA", points: closed(ipca) },
    ...returns.flatMap((r) => (r.goal === null ? [] : [{ name: `Meta ${r.account}`, points: closed(goal(r.goal)), goalOf: r.account }])),
    ...returns.map((r) => ({ name: r.account, points: closed(months.map((m) => r.months.find((x) => x.month === m)?.percent ?? null)) })),
  ].filter((s) => s.points.some((p) => p !== null));
}

// Conta contra a própria meta, no último mês fechado em que as duas têm valor. difference em pontos percentuais.
export function againstGoal(series: readonly Series[], account: string): { month: number; percent: string; goal: string; difference: string } | null {
  const own = series.find((s) => s.name === account && !s.goalOf)?.points ?? [];
  const goal = series.find((s) => s.goalOf === account)?.points ?? [];
  const i = goal.findLastIndex((g, k) => g !== null && (own[k] ?? null) !== null);
  if (i < 0) return null;
  return { month: i + 1, percent: own[i]!, goal: goal[i]!, difference: new Decimal(own[i]!).minus(goal[i]!).toFixed(2) };
}
