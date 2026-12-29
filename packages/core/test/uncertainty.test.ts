import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import type { BudgetCell } from "../src/budget.js";
import { findCategory } from "../src/categories.js";
import { money } from "../src/money.js";
import { type ProjectedMonth, type RecurringRule } from "../src/projection.js";
import { projectionBand, variableTotals } from "../src/uncertainty.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const food = findCategory("expense", "Supermercado").id;
const school = findCategory("expense", "Escola/Faculdade").id;
const rule = (over: Partial<RecurringRule> = {}): RecurringRule => ({ categoryId: food, amount: "10.00", from: "2099-02", to: "2099-12", variable: true, adjusts: false, ...over });
const row = (month: string, closed = false): ProjectedMonth => ({ month, closed, amounts: {}, income: "0", expense: "0", surplus: "0", accumulated: "100.00" });
const rows = [row("2099-01"), row("2099-02"), row("2099-03")];
const history = [8, 10, 12].map((v) => new Decimal(v)); // desvio-padrão 2
const margins = (...args: Parameters<typeof projectionBand>) => projectionBand(...args)!.high.map((h) => Number(h) - 100);

describe("projectionBand", () => {
  it("fórmula: t × dp × √(H + H²/n); sem gasto variável no mês, não cresce; é simétrica", () => {
    const [none, one, two] = margins(rows, [rule()], history) as [number, number, number];
    expect(none).toBe(0);
    expect(one).toBeCloseTo(1.886 * 2 * Math.sqrt(1 + 1 / 3), 2);
    expect(two).toBeCloseTo(1.886 * 2 * Math.sqrt(2 + 4 / 3), 2);
    const band = projectionBand(rows, [rule()], history)!;
    expect(Number(band.low[2]) + Number(band.high[2])).toBeCloseTo(200, 6);
  });
  it("menos de três meses: sem faixa; mais de doze: usa os doze últimos", () => {
    expect(projectionBand(rows, [rule()], history.slice(1))).toBeNull();
    const twelve = Array.from({ length: 12 }, (_, i) => new Decimal(i));
    expect(projectionBand(rows, [rule()], [new Decimal(9999), ...twelve])).toEqual(projectionBand(rows, [rule()], twelve));
  });
  it("gasto igual todo mês, mês fechado e regra fixa não abrem a faixa", () => {
    expect(margins(rows, [rule()], [10, 10, 10].map((v) => new Decimal(v)))).toEqual([0, 0, 0]);
    expect(margins(rows.map((r) => ({ ...r, closed: true })), [rule()], history)).toEqual([0, 0, 0]);
    expect(margins(rows, [rule({ variable: false })], history)).toEqual([0, 0, 0]);
  });
  it("corte em % estreita e inflação alarga, na mesma proporção", () => {
    const base = margins(rows, [rule()], history)[2]!;
    expect(margins(rows, [rule()], history, { percent: "50", from: "2099-02" })[2]).toBeCloseTo(base / 2, 1);
    expect(margins([rows[0]!, row("2099-12")], [rule({ adjusts: true })], history, null, { 2099: "10" })[1]).toBeCloseTo(margins(rows, [rule()], history)[1]! * 1.1, 1);
  });
});

it("variableTotals soma só as categorias variáveis, mês a mês; sem gasto é zero", () => {
  const cell = (month: number, categoryId: string, amount: string): BudgetCell => ({ year: 2099, month, categoryId, amount: money(amount, "BRL"), provenance: "import", status: "realized" });
  const cells = [cell(1, food, "5"), cell(1, school, "90"), cell(3, food, "7")];
  expect(variableTotals(cells, [rule(), rule({ categoryId: school, variable: false })], ["2099-01", "2099-02", "2099-03"]).map(Number)).toEqual([5, 0, 7]);
});
