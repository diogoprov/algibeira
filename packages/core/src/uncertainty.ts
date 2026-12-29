import { Decimal } from "decimal.js";
import type { BudgetCell } from "./budget.js";
import { priceFactor, type ProjectedMonth, type RecurringRule, type Scenario } from "./projection.js";

// Faixa da projeção: quanto a sobra acumulada pode variar porque o gasto variável muda de um mês para
// o outro e porque a média dele foi estimada com poucos meses. É o intervalo de previsão de 80% para
// a soma de meses futuros (t de Student), somado aos valores de project(). Supõe meses independentes.

// Quantil 0,90 da t, por graus de liberdade (meses − 1).
const T90 = ["", "", "1.886", "1.638", "1.533", "1.476", "1.440", "1.415", "1.397", "1.383", "1.372", "1.363"];
export const MIN_BAND_MONTHS = 3;

// Total por mês das categorias de gasto variável.
export function variableTotals(cells: readonly BudgetCell[], rules: readonly RecurringRule[], months: readonly string[]): Decimal[] {
  const ids = new Set(rules.filter((r) => r.variable).map((r) => r.categoryId));
  return months.map((m) =>
    cells
      .filter((c) => ids.has(c.categoryId) && `${c.year}-${String(c.month).padStart(2, "0")}` === m)
      .reduce((s, c) => s.plus(c.amount.amount), new Decimal(0)));
}

export interface Band {
  low: string[]; // um valor por mês da projeção
  high: string[];
}

// null = poucos meses para dizer alguma coisa.
export function projectionBand(
  rows: readonly ProjectedMonth[], rules: readonly RecurringRule[], history: readonly Decimal[],
  cut: Scenario["cut"] = null, inflation: Record<string, string> = {},
): Band | null {
  const n = Math.min(history.length, 12); // a tabela vai até 12 meses
  if (n < MIN_BAND_MONTHS) return null;
  const used = history.slice(-n);
  const mean = Decimal.sum(...used).div(n);
  const sd = Decimal.sum(...used.map((v) => v.minus(mean).pow(2))).div(n - 1).sqrt();
  let [sum, squares] = [new Decimal(0), new Decimal(0)];
  const margins = rows.map((row) => {
    const active = row.closed ? [] : rules.filter((r) => r.variable && r.from <= row.month && row.month <= r.to);
    const total = active.reduce((s, r) => s.plus(r.amount), new Decimal(0));
    if (total.gt(0)) {
      // Preço mais alto e corte em % mudam a variação na mesma proporção que o gasto.
      const priced = active.reduce((s, r) => s.plus(new Decimal(r.amount).times(r.adjusts ? priceFactor(row.month, inflation, r.priceBase) : 1)), new Decimal(0));
      const kept = cut && row.month >= cut.from ? new Decimal(100).minus(cut.percent).div(100) : 1;
      const weight = priced.div(total).times(kept);
      sum = sum.plus(weight);
      squares = squares.plus(weight.pow(2));
    }
    return sd.times(T90[n - 1]!).times(squares.plus(sum.pow(2).div(n)).sqrt());
  });
  return {
    low: rows.map((r, i) => new Decimal(r.accumulated).minus(margins[i]!).toFixed(2)),
    high: rows.map((r, i) => new Decimal(r.accumulated).plus(margins[i]!).toFixed(2)),
  };
}
