import { Decimal } from "decimal.js";
import type { BudgetCell } from "./budget.js";
import { addMonths } from "./projection.js";
import type { Transaction } from "./transactions.js";

// Análise dos gastos: o que se repete, o que é parcela e o que
// foi avulso. Só descreve; quem decide cortar é o usuário.

export interface Subscription {
  name: string;
  categoryId: string;
  amount: string; // última cobrança, com IOF
  yearly: string; // amount × 12
  since: string; // primeira e última cobrança, AAAA-MM-DD
  last: string;
  count: number;
  stopped: boolean; // talvez encerrada
  rise: { before: string; after: string; date: string } | null; // aumento recente, sem IOF; date = primeira cobrança mais cara
}
export interface InstalmentPlan {
  name: string;
  categoryId: string;
  amount: string;
  n: number; // última parcela vista
  of: number;
  end: string; // AAAA-MM da última parcela
}
export interface OneOff {
  name: string;
  categoryId: string;
  amount: string;
  date: string;
  id?: number; // da compra, se a lista trouxe
}
export interface SpendingReview {
  subscriptions: Subscription[]; // maior custo primeiro
  instalments: InstalmentPlan[]; // ainda em aberto; a que acaba antes, primeiro
  oneOffs: OneOff[]; // maior primeiro
}
export type ReviewTransaction = Transaction & { readonly bankDescription: string | null; readonly id?: number };

// Escolhas de projeto, não referência de mercado.
const MIN_MONTHS = 3;
const VARIATION = "0.10"; // entre uma cobrança e a seguinte
const STOPPED_DAYS = 45;
const RISE_MAX = 2; // preço novo até o dobro; mais que isso pode ser outra compra no mesmo lugar
const RISE_DAYS = 60; // por quanto tempo o aumento é novidade
// IOF de compra internacional: 3,5%. Algumas faturas o trazem numa linha à parte, sem o nome da compra.
const IOF_RATE = "0.035";
const IOF_DAYS = 3;

const IOF_SUFFIX = /\s*\(IOF de compra internacional\)$/i;
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
const near = (a: Decimal, b: Decimal, tolerance: string) => a.minus(b).abs().lte(b.times(tolerance));
const normal = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

interface Charge {
  t: ReviewTransaction;
  name: string;
  base: Decimal;
  total: Decimal; // com IOF
}

// O mesmo estabelecimento muda de nome entre a planilha e a fatura: junta tudo que compartilha a
// descrição ou o nome no banco.
function byMerchant(charges: readonly Charge[]): Charge[][] {
  const groups: { keys: Set<string>; list: Charge[] }[] = [];
  for (const c of charges) {
    const keys = [normal(c.name), ...(c.t.bankDescription === null ? [] : [normal(c.t.bankDescription)])];
    const hits = groups.filter((g) => keys.some((k) => g.keys.has(k)));
    const merged = { keys: new Set([...hits.flatMap((g) => [...g.keys]), ...keys]), list: [...hits.flatMap((g) => g.list), c] };
    for (const g of hits) groups.splice(groups.indexOf(g), 1);
    groups.push(merged);
  }
  return groups.map((g) => g.list.sort((a, b) => a.t.date.localeCompare(b.t.date)));
}

// Compras com o IOF somado à que o gerou, sem as estornadas.
function toCharges(txns: readonly ReviewTransaction[]): Charge[] {
  const used = txns.filter((t) => t.cashDate !== null && t.amount.currency === "BRL");
  const isIof = (t: ReviewTransaction) => IOF_SUFFIX.test(t.description) || /^IOF\b/i.test(t.description);
  const charges: Charge[] = used
    .filter((t) => !isIof(t) && t.amount.amount.gt(0))
    .map((t) => ({ t, name: t.description, base: t.amount.amount, total: t.amount.amount }));
  const taxed = new Set<Charge>();
  for (const t of used.filter(isIof)) {
    const owner = normal(t.description.replace(IOF_SUFFIX, ""));
    const named = IOF_SUFFIX.test(t.description);
    const hit = charges.find((c) =>
      !taxed.has(c) && c.t.account === t.account && Math.abs(days(c.t.date, t.date)) <= IOF_DAYS &&
      (!named || normal(c.name) === owner) && c.base.times(IOF_RATE).minus(t.amount.amount).abs().lte("0.02"));
    if (!hit) continue; // sem a compra certa, o IOF fica de fora
    taxed.add(hit);
    hit.total = hit.total.plus(t.amount.amount);
  }
  for (const t of used.filter((x) => x.amount.amount.lt(0))) {
    const same = (c: Charge) => normal(c.name) === normal(t.description) || (t.bankDescription !== null && c.t.bankDescription !== null && normal(c.t.bankDescription) === normal(t.bankDescription));
    const i = charges.findLastIndex((c) => same(c) && c.t.date <= t.date && c.base.plus(t.amount.amount).isZero());
    if (i >= 0) charges.splice(i, 1);
  }
  return charges;
}

// Aumento acima da variação comum: a cobrança vinha igual e, um mês depois, no mesmo lugar, veio mais cara.
const jumped = (s: readonly Charge[], next: Charge) => {
  const [before, last] = [s.at(-2)!, s.at(-1)!];
  const gap = days(last.t.date, next.t.date);
  return last.base.equals(before.base) && next.base.gt(last.base) && next.base.lte(last.base.times(RISE_MAX)) && gap >= 25 && gap <= 36;
};

// Só depois de dois meses com o mesmo valor: o que é cobrado em moeda estrangeira muda todo mês, com o câmbio.
function recentRise(s: readonly Charge[], on: string): Subscription["rise"] {
  const now = s.at(-1)!.base;
  const i = s.findLastIndex((c) => !c.base.equals(now)) + 1;
  const [first, before, earlier] = [s[i]!, s[i - 1], s[i - 2]];
  if (!before || !earlier?.base.equals(before.base) || now.lt(before.base) || days(first.t.date, on) > RISE_DAYS) return null;
  return { before: before.base.toFixed(2), after: now.toFixed(2), date: first.t.date };
}

export function reviewSpending(txns: readonly ReviewTransaction[], on: string): SpendingReview {
  const charges = toCharges(txns);
  // Até onde vão os dados de cada conta: fatura ainda não importada não é serviço encerrado.
  const seen = new Map<string, string>();
  for (const t of txns) if (t.date <= on && t.date > (seen.get(t.account) ?? "")) seen.set(t.account, t.date);

  const recurring = new Set<Charge>();
  const subscriptions: Subscription[] = [];
  for (const list of byMerchant(charges.filter((c) => c.t.installment === null))) {
    const series: Charge[][] = [];
    for (const c of list) {
      const s = series.find((x) => addMonths(x.at(-1)!.t.date.slice(0, 7), 1) === c.t.date.slice(0, 7) && near(c.base, x.at(-1)!.base, VARIATION));
      if (s) s.push(c);
      else series.push([c]);
    }
    // Onde se compra muito, valores parecidos coincidem: exige valor idêntico ou que a série seja o principal.
    const monthly = series.filter((s) => s.length >= MIN_MONTHS && (s.every((c) => c.base.equals(s[0]!.base)) || s.length * 2 >= list.length));
    const joined = new Set<Charge[]>();
    for (const s of monthly) {
      if (joined.has(s)) continue;
      for (let next; (next = series.find((x) => x !== s && !joined.has(x) && jumped(s, x[0]!))); ) {
        joined.add(next);
        s.push(...next);
      }
      for (const c of s) recurring.add(c);
      const last = s.at(-1)!;
      subscriptions.push({
        name: last.name, categoryId: last.t.categoryId, amount: last.total.toFixed(2), yearly: last.total.times(12).toFixed(2),
        since: s[0]!.t.date, last: last.t.date, count: s.length,
        stopped: days(last.t.date, seen.get(last.t.account) ?? on) > STOPPED_DAYS,
        rise: recentRise(s, on),
      });
    }
  }

  const instalments: InstalmentPlan[] = [];
  const plans: Charge[] = []; // última parcela de cada compra
  const month = (c: Charge) => c.t.cashDate!.slice(0, 7);
  for (const c of charges.filter((x) => x.t.installment !== null).sort((a, b) => a.t.cashDate!.localeCompare(b.t.cashDate!))) {
    // Liga pelo número da parcela, valor e mês: o nome muda entre a planilha e a fatura.
    const { n, of } = c.t.installment!;
    const i = plans.findIndex((p) => p.t.installment!.of === of && p.t.installment!.n + 1 === n && addMonths(month(p), 1) === month(c) && near(c.base, p.base, "0.01"));
    if (i >= 0) plans[i] = c;
    else plans.push(c);
  }
  for (const p of plans) {
    const { n, of } = p.t.installment!;
    const end = addMonths(month(p), of - n);
    // Algumas faturas repetem o número da parcela no fim do nome ("LOJA 01/05").
    if (n < of && end >= on.slice(0, 7)) instalments.push({ name: p.name.replace(/\s*\d{2}\/\d{2}$/, ""), categoryId: p.t.categoryId, amount: p.total.toFixed(2), n, of, end });
  }

  return {
    subscriptions: subscriptions.sort((a, b) => new Decimal(b.yearly).comparedTo(a.yearly)),
    instalments: instalments.sort((a, b) => a.end.localeCompare(b.end)),
    oneOffs: charges
      .filter((c) => c.t.installment === null && !recurring.has(c))
      .sort((a, b) => b.total.comparedTo(a.total))
      .map((c) => ({ name: c.name, categoryId: c.t.categoryId, amount: c.total.toFixed(2), date: c.t.date, ...(c.t.id === undefined ? {} : { id: c.t.id }) })),
  };
}

// Meses fechados (antes de `current`) e seguidos, até 12, com compras lançadas uma a uma.
export function itemizedMonths(txns: readonly Transaction[], current: string): string[] {
  const have = new Set(txns.flatMap((t) => (t.cashDate === null ? [] : t.cashDate.slice(0, 7))));
  const months: string[] = [];
  for (let m = [...have].filter((x) => x < current).sort().at(-1); m !== undefined && have.has(m) && months.length < 12; m = addMonths(m, -1)) months.unshift(m);
  return months;
}

export interface CategorySpending {
  categoryId: string;
  mean: string;
  low: string;
  high: string;
}

// Gasto por mês de cada categoria. Mês sem valor conta como zero: nele, nada foi lançado.
function monthlyTotals(cells: readonly BudgetCell[], months: readonly string[]): Map<string, Decimal[]> {
  const totals = new Map<string, Decimal[]>();
  for (const c of cells) {
    const i = months.indexOf(`${c.year}-${String(c.month).padStart(2, "0")}`);
    if (i < 0 || !c.categoryId.startsWith("expense/")) continue;
    if (c.amount.currency !== "BRL") throw new Error("a análise só soma reais");
    const row = totals.get(c.categoryId) ?? months.map(() => new Decimal(0));
    row[i] = row[i]!.plus(c.amount.amount);
    totals.set(c.categoryId, row);
  }
  return totals;
}

export function categorySpending(cells: readonly BudgetCell[], months: readonly string[]): CategorySpending[] {
  return [...monthlyTotals(cells, months)].map(([categoryId, row]) => ({
    categoryId,
    mean: row.reduce((s, v) => s.plus(v), new Decimal(0)).div(months.length).toFixed(2),
    low: Decimal.min(...row).toFixed(2),
    high: Decimal.max(...row).toFixed(2),
  }));
}

export interface UnusualMonth {
  categoryId: string;
  month: string;
  total: string;
  usual: string; // mediana dos outros meses
  purchases: OneOff[]; // as do mês, maior primeiro
  unlisted: string; // parte do total sem compra lançada
}
export interface RepeatedCharge {
  name: string;
  categoryId: string;
  amount: string; // de cada cobrança
  dates: string[];
}

// Escolhas de projeto: o mês tem pelo menos o dobro da mediana dos outros e R$ 100 a mais.
const UNUSUAL_TIMES = 2;
const UNUSUAL_GAP = 100;
const REPEAT_DAYS = 3;

export const median = (values: readonly Decimal[]) => {
  const v = [...values].sort((a, b) => a.comparedTo(b));
  const mid = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[mid]! : v[mid - 1]!.plus(v[mid]!).div(2);
};

// Um mês por categoria, o que mais fugiu; maior diferença primeiro. Categoria que costuma ficar em zero
// não entra: ali todo gasto é avulso, e a lista de compras avulsas já o mostra.
export function unusualMonths(txns: readonly ReviewTransaction[], cells: readonly BudgetCell[], months: readonly string[]): UnusualMonth[] {
  if (months.length < MIN_MONTHS) return [];
  const charges = toCharges(txns);
  const found: { alert: UnusualMonth; gap: Decimal }[] = [];
  for (const [categoryId, row] of monthlyTotals(cells, months)) {
    const candidates = row
      .map((total, i) => ({ total, month: months[i]!, usual: median(row.filter((_, j) => j !== i)) }))
      .filter((c) => c.usual.gt(0) && c.total.gte(c.usual.times(UNUSUAL_TIMES)) && c.total.minus(c.usual).gte(UNUSUAL_GAP))
      .sort((a, b) => b.total.minus(b.usual).comparedTo(a.total.minus(a.usual)));
    const top = candidates[0];
    if (!top) continue;
    const inMonth = (t: ReviewTransaction) => t.categoryId === categoryId && t.cashDate?.slice(0, 7) === top.month;
    const listed = txns.filter(inMonth).reduce((s, t) => s.plus(t.amount.amount), new Decimal(0));
    const alert: UnusualMonth = {
      categoryId, month: top.month, total: top.total.toFixed(2), usual: top.usual.toFixed(2),
      purchases: charges.filter((c) => inMonth(c.t)).sort((a, b) => b.total.comparedTo(a.total)).map((c) => ({ name: c.name, categoryId, amount: c.total.toFixed(2), date: c.t.date })),
      unlisted: Decimal.max(top.total.minus(listed), 0).toFixed(2),
    };
    found.push({ alert, gap: top.total.minus(top.usual) });
  }
  return found.sort((a, b) => b.gap.comparedTo(a.gap)).map((f) => f.alert);
}

// Mesmo estabelecimento e mesmo valor, com até três dias entre uma cobrança e a outra. Pode ser compra repetida de propósito.
export function repeatedCharges(txns: readonly ReviewTransaction[]): RepeatedCharge[] {
  const found: RepeatedCharge[] = [];
  for (const list of byMerchant(toCharges(txns).filter((c) => c.t.installment === null))) {
    const runs: Charge[][] = [];
    for (const c of list) {
      const run = runs.find((r) => r[0]!.base.equals(c.base) && days(r.at(-1)!.t.date, c.t.date) <= REPEAT_DAYS);
      if (run) run.push(c);
      else runs.push([c]);
    }
    for (const r of runs.filter((x) => x.length > 1)) found.push({ name: r[0]!.name, categoryId: r[0]!.t.categoryId, amount: r[0]!.base.toFixed(2), dates: r.map((c) => c.t.date) });
  }
  return found.sort((a, b) => new Decimal(b.amount).comparedTo(a.amount));
}
