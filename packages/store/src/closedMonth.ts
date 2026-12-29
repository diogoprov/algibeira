import { today } from "@finapp/core";

// Último mês fechado no fuso do computador: o anterior ao corrente (jan → dez do ano anterior).
export function lastClosedMonth(now: Date): { year: number; month: number } {
  const [y, m] = today(now).split("-").map(Number) as [number, number];
  return m === 1 ? { year: y - 1, month: 12 } : { year: y, month: m - 1 };
}
