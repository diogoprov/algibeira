import { money, spreadIn, sum, yearlyPerMonth } from "@finapp/core";
import { Decimal } from "decimal.js";
import { classedAssets } from "./allocation";
import { isFixed } from "./freedom";
import type { BudgetResponse } from "./grid";
import type { AccountBalance, AccountPosition } from "./netWorth";
import type { Part } from "./summary";

// Reserva de emergência: quantos meses de despesa o dinheiro escolhido paga. Só conta: não diz quanto guardar nem onde.
export interface ReserveSource {
  account: string;
  asset: string | null; // null = a conta inteira
}
export interface Reserve {
  months: number | null;
  sources: ReserveSource[];
}
export interface ReserveOption extends ReserveSource {
  value: Decimal; // em reais
}
export const sameSource = (a: ReserveSource, b: ReserveSource) => a.account === b.account && a.asset === b.asset;

// O que pode contar: o último saldo de cada conta de banco, cada ativo da última posição importada e, sem posição,
// o saldo da conta de investimento.
export function reserveOptions(accounts: readonly AccountBalance[], positions: readonly AccountPosition[], invested: readonly Part[]): ReserveOption[] {
  const latest = new Map<string, AccountBalance>();
  for (const b of accounts) if (b.asOf >= (latest.get(b.account)?.asOf ?? "")) latest.set(b.account, b);
  const banks = [...latest.values()].map((b) => ({ account: b.account, asset: null, value: new Decimal(b.amount) }));
  const assets = classedAssets(positions, []).assets.map(({ account, asset, value }) => ({ account, asset, value }));
  const others = invested.filter((p) => !positions.some((x) => x.account === p.name)).map((p) => ({ account: p.name, asset: "Saldo investido", value: new Decimal(p.amount) }));
  return [...banks, ...[...assets, ...others].sort((a, b) => b.value.comparedTo(a.value))].filter((o) => !o.value.isZero());
}

export interface MonthlySpending {
  total: Decimal; // mediana dos meses: uma compra grande isolada não a muda
  fixed: Decimal; // só os custos fixos
  yearly: Decimal; // parte de `total` que vem dos gastos anuais diluídos
  months: string[]; // AAAA-MM usados
}
const WINDOW = 6;

// Mês típico: a mediana dos últimos seis meses fechados (antes de `current`, AAAA-MM) com despesa toda realizada. null = nenhum.
// Gasto diluído sai do mês em que foi pago; o anual volta como 1/12, somado depois da mediana, para valer assim que o mês fecha.
// `less`: o que tirar do total de cada mês antes da mediana.
export function monthlySpending(years: readonly BudgetResponse[], current: string, less: (month: string) => Decimal = () => new Decimal(0)): MonthlySpending | null {
  const spreads = years[0]?.spreads ?? [];
  const fixedIds = new Set(years.flatMap((y) => y.categories.filter(isFixed).map((c) => c.id)));
  const isFixedId = (id: string) => fixedIds.has(id);
  const months = years
    .flatMap((data) => {
      const cat = new Map(data.categories.map((c) => [c.id, c]));
      return Array.from({ length: 12 }, (_, i) => {
        const cells = data.cells.filter((c) => c.month === i + 1 && cat.get(c.categoryId)?.kind === "expense");
        const add = (list: typeof cells) => sum(list.map((c) => money(c.amount, c.currency)), "BRL").amount;
        return { key: `${data.year}-${String(i + 1).padStart(2, "0")}`, complete: cells.length > 0 && cells.every((c) => c.status === "realized"), total: add(cells), fixed: add(cells.filter((c) => isFixed(cat.get(c.categoryId)!))) };
      });
    })
    .filter((m) => m.key < current && m.complete)
    .sort((a, b) => a.key.localeCompare(b.key))
    .slice(-WINDOW);
  if (months.length === 0) return null;
  const median = (values: Decimal[]) => {
    const v = [...values].sort((a, b) => a.comparedTo(b));
    return v[Math.floor((v.length - 1) / 2)]!.plus(v[Math.floor(v.length / 2)]!).div(2);
  };
  const yearly = yearlyPerMonth(spreads, current);
  return {
    total: median(months.map((m) => m.total.minus(less(m.key)).minus(spreadIn(spreads, m.key)))).plus(yearly),
    fixed: median(months.map((m) => m.fixed.minus(spreadIn(spreads, m.key, isFixedId)))).plus(yearlyPerMonth(spreads, current, isFixedId)),
    yearly, months: months.map((m) => m.key),
  };
}

export interface ReserveStatus {
  saved: Decimal;
  covers: string | null; // meses de despesa, 1 casa para baixo; null = sem despesa para comparar
  coversFixed: string | null; // meses só de custos fixos
  target: Decimal | null; // reais para a meta
  gap: Decimal | null; // quanto falta; zero ou negativo = meta atingida
  missing: ReserveSource[]; // escolhido antes, mas não está mais na carteira
}
export function reserveStatus(reserve: Reserve, options: readonly ReserveOption[], spending: MonthlySpending | null): ReserveStatus {
  const saved = options.filter((o) => reserve.sources.some((s) => sameSource(s, o))).reduce((s, o) => s.plus(o.value), new Decimal(0));
  const covers = (perMonth?: Decimal) => (perMonth?.gt(0) ? Decimal.max(0, saved).div(perMonth).toFixed(1, Decimal.ROUND_DOWN) : null);
  const target = reserve.months !== null && spending?.total.gt(0) ? spending.total.times(reserve.months) : null;
  return {
    saved, covers: covers(spending?.total), coversFixed: covers(spending?.fixed), target, gap: target && target.minus(saved),
    missing: reserve.sources.filter((s) => !options.some((o) => sameSource(s, o))),
  };
}
