import { type BudgetCell, findCategory, money } from "@finapp/core";
import { describe, expect, it } from "vitest";
import { monthlyAverage } from "../src/Expected";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const energy = findCategory("expense", "Energia").id;
const cell = (month: number, amount: string, categoryId = energy, status: BudgetCell["status"] = "realized"): BudgetCell =>
  ({ year: 2099, month, categoryId, amount: money(amount, "BRL"), provenance: "import", status });

describe("monthlyAverage", () => {
  it("divide pelos meses fechados com lançamento; mês sem a categoria vale zero", () => {
    const cells = [cell(1, "30"), cell(2, "9", findCategory("income", "Férias").id), cell(3, "60"), cell(4, "999"), cell(2, "999", energy, "projected")];
    expect(monthlyAverage(cells, energy, "2099-04")).toEqual({ amount: "30.00", months: 3 });
  });
  it("só os 12 meses mais recentes; sem histórico, nada", () => {
    const old = { ...cell(1, "500"), year: 2098 };
    const year = Array.from({ length: 12 }, (_, i) => cell(i + 1, "12"));
    expect(monthlyAverage([old, ...year], energy, "2100-01")).toEqual({ amount: "12.00", months: 12 });
    expect(monthlyAverage([cell(1, "5", findCategory("income", "Férias").id)], energy, "2099-04")).toBeNull();
  });
});
