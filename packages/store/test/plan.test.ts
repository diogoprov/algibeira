import { findCategory, money, type BudgetCell } from "@finapp/core";
import { describe, expect, it } from "vitest";
import { freezePlan, loadPlan } from "../src/plan.js";
import { openStore } from "../src/schema.js";
import { putCells } from "./helpers.js";

// ⚠️ VALORES FICTÍCIOS (ano 2099).
const energia = findCategory("expense", "Energia").id;
const cell = (amount: string, month: number, status: BudgetCell["status"]): BudgetCell => ({
  year: 2099, month, categoryId: energia, amount: money(amount, "BRL"), provenance: "import", status,
});

describe("freezePlan", () => {
  it("congela só o projetado, e o realizado que chega depois não muda o orçado", () => {
    const db = openStore(":memory:");
    putCells(db, [cell("10", 1, "projected"), cell("7", 2, "realized")]);
    expect(freezePlan(db, 2099, false)).toMatchObject({ status: "preview", cells: [{ month: 1 }] });
    expect(loadPlan(db, 2099)).toEqual([]); // prévia não grava

    expect(freezePlan(db, 2099, true).status).toBe("frozen");
    putCells(db, [cell("12.50", 1, "realized")]);
    expect(loadPlan(db, 2099)).toEqual([{ month: 1, categoryId: energia, amount: "10", currency: "BRL" }]);
  });

  it("um ano congelado não é congelado de novo", () => {
    const db = openStore(":memory:");
    putCells(db, [cell("10", 1, "projected")]);
    freezePlan(db, 2099, true, new Date("2099-01-01T00:00:00Z"));
    expect(freezePlan(db, 2099, true)).toEqual({ status: "exists", frozenAt: "2099-01-01T00:00:00.000Z", n: 1 });
  });
});
