import { type BudgetCell, ACCOUNT_CATEGORIES, CATEGORIES, findCategory, money } from "@finapp/core";
import { describe, expect, it } from "vitest";
import { fixedGroups, gaugePoint, gaugeTone, goalStatus, typicalMonth } from "../src/goals";
import type { BudgetResponse } from "../src/grid";
import { monthlySurplus } from "../src/projection";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const id = (name: string) => findCategory("expense", name).id;
const cell = (month: number, name: string, amount: string, status: "realized" | "projected" = "realized") =>
  ({ month, categoryId: id(name), amount, currency: "BRL" as const, provenance: "import", status });
const data = (cells: BudgetResponse["cells"]): BudgetResponse => ({ year: 2099, categories: [...CATEGORIES, ...ACCOUNT_CATEGORIES], cells, plan: [] });
const goals = [{ target: "", amount: "100.00" }, { target: "Habitação", amount: "50.00" }];

describe("goalStatus", () => {
  it("passou quando o realizado supera; no limite exato, não", () => {
    const s = goalStatus(data([cell(1, "Energia", "50.10"), cell(1, "Combustível", "49.90")]), goals, 1);
    expect(s).toMatchObject([{ spent: "100", percent: 100, over: null, excess: "0", left: "0" }, { spent: "50.1", percent: 100, over: "passou", excess: "0.1", left: "0" }]);
  });
  it("só com previsão, deve passar; mês sem lançamento não é zero", () => {
    const d = data([cell(1, "Energia", "40"), cell(1, "Água", "20", "projected")]);
    expect(goalStatus(d, goals, 1)[1]).toMatchObject({ over: "deve passar", excess: "10", percent: 120, realizedPercent: 80 });
    expect(goalStatus(d, goals, 1)[0]).toMatchObject({ over: null, left: "40", percent: 60, realizedPercent: 40 });
    // Mês aberto: a parte já gasta de um valor projetado conta; se ela sozinha passa, já passou.
    const open = data([{ ...cell(1, "Energia", "80", "projected"), done: "30" }, cell(1, "Água", "5", "projected")]);
    expect(goalStatus(open, goals, 1)[1]).toMatchObject({ spent: "85", done: "30", percent: 170, realizedPercent: 60, over: "deve passar", excess: "35" });
    expect(goalStatus(data([{ ...cell(1, "Energia", "80", "projected"), done: "60" }]), goals, 1)[1]).toMatchObject({ over: "passou", excess: "10" });
    expect(goalStatus(d, goals, 2)[1]).toMatchObject({ spent: null, percent: null, realizedPercent: null, over: null });
  });
  it("gasto que não se repete fica fora; grupo que não existe mais é ignorado", () => {
    const d = data([cell(1, "Entrada do carro", "9999"), cell(1, "Combustível", "10")]);
    expect(goalStatus(d, [...goals, { target: "Nada", amount: "1.00" }], 1)).toMatchObject([{ spent: "10", over: null }, { spent: null }]);
    expect(fixedGroups(CATEGORIES)).not.toContain("Variáveis");
  });
});

it("velocímetro: amarelo de 80% até a meta, vermelho quando o ponteiro passa dela", () => {
  const tone = (amount: string, status: "realized" | "projected" = "realized") => gaugeTone(goalStatus(data([cell(1, "Energia", amount, status)]), goals, 1)[0]!);
  expect(["79.99", "80", "100", "100.01"].map((v) => tone(v))).toEqual(["", "is-near", "is-near", "is-over"]);
  expect([tone("85", "projected"), tone("120", "projected"), tone("-10")]).toEqual(["is-near", "is-over", ""]);
  expect(gaugeTone(goalStatus(data([]), goals, 1)[0]!)).toBe("");
});

it("velocímetro: vai de 0 a 150% da meta, e o ponteiro para nas pontas", () => {
  const at = (percent: number) => gaugePoint(percent, 10).map((v) => Number(v.toFixed(2)) + 0);
  expect([at(0), at(75), at(150)]).toEqual([[-10, 0], [0, -10], [10, 0]]);
  expect(at(100)).toEqual([5, -8.66]);
  expect([at(-20), at(400)]).toEqual([at(0), at(150)]);
});

it("typicalMonth: mediana dos meses fechados; sem histórico, nada", () => {
  const cells = [cell(1, "Energia", "10"), cell(2, "Energia", "900"), cell(3, "Combustível", "5"), cell(4, "Energia", "20"), cell(5, "Energia", "777")]
    .map((c) => ({ ...c, year: 2099, amount: money(c.amount, "BRL") })) as BudgetCell[];
  expect(typicalMonth(cells, CATEGORIES, "Habitação", "2099-05")).toBe("15.00"); // 0, 10, 20, 900
  expect(typicalMonth([], CATEGORIES, "", "2099-05")).toBeNull();
});

it("monthlySurplus: 12 meses abertos, com média, mediana e o mês mais apertado", () => {
  const row = (month: string, income: string, expense: string, surplus: string, closed = false) => ({ month, closed, amounts: {}, income, expense, surplus, accumulated: "0" });
  expect(monthlySurplus([row("2099-01", "0", "0", "999", true), row("2099-02", "100", "90", "10"), row("2099-03", "100", "120", "-20"), row("2099-04", "200", "80", "120")])).toEqual({
    from: "2099-02", to: "2099-04", income: "133.33", expense: "96.67", surplus: "36.67", typical: "10.00", lowest: { month: "2099-03", surplus: "-20" },
  });
  expect(monthlySurplus([])).toBeNull();
});
