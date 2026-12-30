import { findCategory, money } from "@finapp/core";
import { describe, expect, it } from "vitest";
import { loadCells } from "../src/budget.js";
import { addAccount } from "../src/categories.js";
import { clearManualCell, setManualCell } from "../src/manual.js";
import { openStore } from "../src/schema.js";
import { loadGrid } from "../src/transactions.js";
import { putCells } from "./helpers.js";

// ⚠️ VALORES FICTÍCIOS (ano 2099).
const now = new Date("2099-06-15T12:00:00");
const input = { category: "Salário", month: "2099-05", amount: "1.234,56" };
const only = (db: ReturnType<typeof openStore>) => [...loadCells(db).values()][0];

describe("setManualCell", () => {
  it("prévia não grava; gravado, fica marcado como manual", () => {
    const db = openStore(":memory:");
    expect(setManualCell(db, input, false, now).previous).toBeNull();
    expect(only(db)).toBeUndefined();
    setManualCell(db, input, true, now);
    expect(only(db)).toMatchObject({ provenance: "manual", status: "realized" });
    expect(only(db)!.amount.amount.toString()).toBe("1234.56");
  });

  it("substitui um valor importado e devolve o anterior; mês aberto é projetado", () => {
    const db = openStore(":memory:");
    setManualCell(db, input, true, now);
    expect(setManualCell(db, { ...input, amount: "10" }, true, now).previous!.amount.amount.toString()).toBe("1234.56");
    expect(setManualCell(db, { ...input, month: "2099-06" }, false, now).cell.status).toBe("projected");
  });

  it("mês aberto: vira realizado na grade quando o mês fecha; importado projetado continua projetado", () => {
    const db = openStore(":memory:");
    setManualCell(db, { ...input, month: "2099-06" }, true, now);
    const imported = {
      year: 2099, month: 6, categoryId: findCategory("income", "13º Salário").id,
      amount: money("9", "BRL"), provenance: "import", status: "projected",
    } as const;
    putCells(db, [imported]);
    const status = (when: string) =>
      Object.fromEntries(loadGrid(db, new Date(when)).map((c) => [c.provenance, c.status]));
    expect(status("2099-06-30T12:00:00")).toEqual({ manual: "projected", import: "projected" });
    expect(status("2099-07-01T12:00:00")).toEqual({ manual: "realized", import: "projected" });
  });

  it("saldo investido do mês corrente é medido, não projetado; de mês futuro, projetado", () => {
    const db = openStore(":memory:");
    addAccount(db, "XP");
    const xp = { category: "investBalance/Investimentos/XP", amount: "10" };
    setManualCell(db, { ...xp, month: "2099-06" }, true, now);
    setManualCell(db, { ...xp, month: "2099-07" }, true, now);
    expect(loadGrid(db, now).map((c) => [c.month, c.status])).toEqual([[6, "realized"], [7, "projected"]]);
  });

  it("apaga só o valor digitado: a célula fica sem dado, e o importado não sai", () => {
    const db = openStore(":memory:");
    const salario = findCategory("income", "Salário").id;
    setManualCell(db, input, true, now);
    expect(clearManualCell(db, salario, "2099-04")).toBe(false);
    expect(clearManualCell(db, salario, "2099-05")).toBe(true);
    expect(only(db)).toBeUndefined();
    putCells(db, [{ year: 2099, month: 5, categoryId: salario, amount: money("9", "BRL"), provenance: "import", status: "realized" }]);
    expect(clearManualCell(db, salario, "2099-05")).toBe(false);
    expect(only(db)!.amount.amount.toString()).toBe("9");
  });

  it("recusa valor ambíguo, categoria ambígua e mês inválido", () => {
    const db = openStore(":memory:");
    addAccount(db, "XP");
    expect(() => setManualCell(db, { ...input, amount: "1.234" }, true, now)).toThrow(/valor inválido/);
    expect(() => setManualCell(db, { ...input, category: "XP" }, true, now)).toThrow(/ambígua/);
    expect(() => setManualCell(db, { ...input, month: "2099-13" }, true, now)).toThrow(/mês inválido/);
  });
});
