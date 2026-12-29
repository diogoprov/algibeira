import { describe, expect, it } from "vitest";
import { type BudgetCell, monthTotal, totalsByKind } from "../src/budget.js";
import { findCategory } from "../src/categories.js";
import { money } from "../src/money.js";

// ⚠️ VALORES FICTÍCIOS: não são dados do usuário.
const energia = findCategory("expense", "Energia").id;
const agua = findCategory("expense", "Água").id;
const salario = findCategory("income", "Salário").id;
const cell = (
  categoryId: string,
  amount: string,
  provenance: BudgetCell["provenance"] = "import",
  status: BudgetCell["status"] = "realized",
): BudgetCell => ({ year: 2099, month: 1, categoryId, amount: money(amount, "BRL"), provenance, status });

describe("monthTotal", () => {
  it("soma só o tipo pedido e conta n", () => {
    const cells = [cell(energia, "1.10"), cell(agua, "2.20"), cell(salario, "100")];
    const t = monthTotal(cells, 2099, 1, "expense");
    expect(t.total.amount.toFixed(2)).toBe("3.30");
    expect(t.n).toBe(2);
  });

  it("mês sem células: total 0 com n = 0", () => {
    expect(monthTotal([], 2099, 2, "expense").n).toBe(0);
  });
});

describe("totalsByKind", () => {
  it("conta e soma por tipo, na ordem de exibição, sem tipos vazios", () => {
    const e = findCategory("expense", "Energia").id;
    const r = findCategory("income", "Salário").id;
    const c = (categoryId: string, amount: string): BudgetCell => ({
      year: 2099, month: 1, categoryId, amount: money(amount, "BRL"), provenance: "import", status: "realized",
    });
    const t = totalsByKind([c(e, "0.10"), c(e, "0.20"), c(r, "5")]);
    expect(t.map((k) => [k.kind, k.n, k.sum.amount.toString()])).toEqual([
      ["income", 1, "5"],
      ["expense", 2, "0.3"],
    ]);
  });
});
