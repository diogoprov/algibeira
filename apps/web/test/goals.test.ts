import { type BudgetCell, ACCOUNT_CATEGORIES, CATEGORIES, findCategory, money } from "@finapp/core";
import { describe, expect, it } from "vitest";
import { fixedGroups, goalStatus, typicalMonth } from "../src/goals";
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
    expect(s).toMatchObject([{ spent: "100", percent: 100, over: null, excess: "0" }, { spent: "50.1", percent: 100, over: "passou", excess: "0.1" }]);
  });
  it("só com previsão, deve passar; mês sem lançamento não é zero", () => {
    const d = data([cell(1, "Energia", "40"), cell(1, "Água", "20", "projected")]);
    expect(goalStatus(d, goals, 1)[1]).toMatchObject({ over: "deve passar", excess: "10", percent: 120 });
    expect(goalStatus(d, goals, 2)[1]).toMatchObject({ spent: null, percent: null, over: null });
  });
  it("gasto que não se repete fica fora; grupo que não existe mais é ignorado", () => {
    const d = data([cell(1, "Entrada do carro", "9999"), cell(1, "Combustível", "10")]);
    expect(goalStatus(d, [...goals, { target: "Nada", amount: "1.00" }], 1)).toMatchObject([{ spent: "10", over: null }, { spent: null }]);
    expect(fixedGroups(CATEGORIES)).not.toContain("Variáveis");
  });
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
