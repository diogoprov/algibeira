import { Decimal } from "decimal.js";
import { type AccountStart, addMonths, type DueDay, type Expected, type UpcomingInput } from "@finapp/core";
import type { BudgetResponse } from "./grid";

// Resposta de GET /upcoming.
export interface UpcomingData {
  on: string;
  balances: (AccountStart & { typed: boolean })[];
  invoices: UpcomingInput["invoices"][number][];
  due: DueDay[];
}
export const DAYS = 30;

// Anos que a lista usa: do mês passado até 30 dias à frente.
export function upcomingYears(on: string): number[] {
  const month = on.slice(0, 7);
  return [...new Set([addMonths(month, -1), month, addMonths(month, 1)].map((m) => Number(m.slice(0, 4))))];
}

// Receitas e despesas de cada mês e o que delas falta acontecer. Mês fechado não tem nada pendente.
export function expectedOf(years: readonly BudgetResponse[]): Expected[] {
  return years.flatMap((y) => {
    const flows = new Set(y.categories.filter((c) => c.kind === "income" || c.kind === "expense").map((c) => c.id));
    return y.cells.filter((c) => flows.has(c.categoryId)).map((c) => {
      const amount = new Decimal(c.amount);
      return { categoryId: c.categoryId, month: `${y.year}-${String(c.month).padStart(2, "0")}`, amount, left: c.status === "realized" ? new Decimal(0) : amount.minus(c.done ?? 0) };
    });
  });
}

// "1.234,56", "0" ou "-20,00" → texto decimal; null = não é um valor.
export function typedBalance(text: string): string | null {
  const s = text.trim().replace(/^[−-]\s*/, "-");
  const v = (/^-?[1-9]\d{0,2}(\.\d{3})+(,\d{1,2})?$/.test(s) ? s.replaceAll(".", "") : s).replace(",", ".");
  return /^-?\d+(\.\d{1,2})?$/.test(v) ? v : null;
}

