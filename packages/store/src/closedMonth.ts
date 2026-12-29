// Último mês fechado no fuso de Campo Grande: o anterior ao corrente (jan → dez do ano anterior).
export function lastClosedMonth(now: Date): { year: number; month: number } {
  const [y, m] = now
    .toLocaleDateString("en-CA", { timeZone: "America/Campo_Grande" })
    .split("-")
    .map(Number) as [number, number];
  return m === 1 ? { year: y - 1, month: 12 } : { year: y, month: m - 1 };
}
