import { type BudgetCell, itemizedMonths, money, project, type ProjectedMonth, projectionBand, projectionYears, type ReviewTransaction, today, type TransactionPart, variableTotals } from "@finapp/core";
import { Decimal } from "decimal.js";
import { budgetCells, type ExpectedInflation, inflationByYear } from "./annualReport";
import type { StoredRule } from "./Expected";
import { median } from "./goals";
import type { BudgetResponse } from "./grid";
import { leveledCells, type StoredSpread } from "./spreads";
import { read } from "./WealthCards";

// Dados da projeção, usados em Planejar e no resumo do Início.
export const YEARS = projectionYears(today().slice(0, 7));
export const [FROM, TO] = [`${YEARS[0]}-01`, `${YEARS[1]}-12`];

export type SplitTransaction = ReviewTransaction & { readonly parts: readonly TransactionPart[] };
export interface PlanData {
  cells: BudgetCell[];
  even: BudgetCell[]; // com os gastos diluídos: só para médias e variação
  spreads: StoredSpread[];
  rules: StoredRule[];
  txns: SplitTransaction[];
  inflation: ExpectedInflation[];
}

export async function loadPlan(): Promise<PlanData> {
  // Além dos anos projetados, os meses recentes, para a média dos gastos.
  const year = Number(today().slice(0, 4));
  const years = [...new Set([year - 1, year, ...YEARS])];
  type Row = Omit<ReviewTransaction, "amount"> & { amount: string; currency: "BRL" | "USD"; parts: { categoryId: string; amount: string }[] };
  const [budgets, rules, rows, inflation] = await Promise.all([
    Promise.all(years.map((y) => read<BudgetResponse>(`/budget/${y}`))), read<StoredRule[]>("/rules"), read<Row[]>("/transactions"), read<ExpectedInflation[]>("/inflation"),
  ]);
  const cells = budgets.flatMap(budgetCells);
  const spreads = budgets[0]!.spreads ?? [];
  return {
    cells, even: leveledCells(cells, spreads, today().slice(0, 7)), spreads,
    rules, txns: rows.map((t) => ({ ...t, amount: money(t.amount, t.currency), parts: t.parts.map((p) => ({ ...p, amount: money(p.amount, t.currency) })) })), inflation,
  };
}

// Quanto deve sobrar por mês nos próximos 12 meses abertos, depois de todos os gastos esperados.
export interface MonthlySurplus {
  from: string;
  to: string;
  income: string; // médias por mês
  expense: string;
  surplus: string;
  typical: string; // mediana da sobra: 13º e contas anuais não a puxam
  lowest: { month: string; surplus: string };
}
export function monthlySurplus(rows: readonly ProjectedMonth[]): MonthlySurplus | null {
  const open = rows.filter((r) => !r.closed).slice(0, 12);
  if (open.length === 0) return null;
  const mean = (key: "income" | "expense" | "surplus") => open.reduce((s, r) => s.plus(r[key]), new Decimal(0)).div(open.length).toFixed(2);
  const { month, surplus } = open.reduce((a, b) => (new Decimal(b.surplus).lt(a.surplus) ? b : a));
  return {
    from: open[0]!.month, to: open.at(-1)!.month, income: mean("income"), expense: mean("expense"), surplus: mean("surplus"),
    typical: median(open.map((r) => new Decimal(r.surplus))), lowest: { month, surplus },
  };
}

// Sobra acumulada no fim da projeção, sem cenário: o mesmo número que o Planejar mostra ao abrir.
export function baseProjection({ cells, even, rules, txns, inflation }: PlanData, current: string) {
  const stored = inflationByYear(inflation);
  const missing = YEARS.filter((y) => stored[y] === undefined);
  const prices = { ...stored, ...Object.fromEntries(missing.map((y) => [y, "0"])) };
  const rows = project(cells, rules, current, FROM, TO, undefined, prices);
  const band = projectionBand(rows, rules, variableTotals(even, rules, itemizedMonths(txns, current)), null, prices);
  return { surplus: rows.at(-1)!.accumulated, low: band?.low.at(-1) ?? null, high: band?.high.at(-1) ?? null, missing, monthly: monthlySurplus(rows) };
}
