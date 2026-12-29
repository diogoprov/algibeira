import { type RecurringRule, today } from "@finapp/core";
import { type ExpectedInflation, inflationByYear, withExpected } from "./annualReport";
import { setCategories } from "./categoryList";
import type { BudgetResponse } from "./grid";
import { read } from "./WealthCards";

// O ano como está na grade e com os valores esperados do Planejar nos meses abertos.
export interface YearData {
  grid: BudgetResponse;
  expected: BudgetResponse;
  firstYear: number; // primeiro ano com dados
}
export async function loadYear(year: number): Promise<YearData> {
  const [grid, rules, inflation, first] = await Promise.all([
    read<BudgetResponse>(`/budget/${year}`), read<RecurringRule[]>("/rules"), read<ExpectedInflation[]>("/inflation"), read<{ year: number }>("/first-year"),
  ]);
  setCategories(grid.categories);
  return { grid, expected: withExpected(grid, rules, today().slice(0, 7), inflationByYear(inflation)), firstYear: first.year };
}
