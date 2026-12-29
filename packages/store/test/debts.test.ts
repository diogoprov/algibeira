import { describe, expect, it } from "vitest";
import type { Debt } from "@finapp/core";
import { deleteAssetValue, deleteDebt, loadAssetValues, loadDebts, saveDebt, setAssetValue } from "../src/debts.js";
import { openStore } from "../src/schema.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const debt: Debt = {
  id: "carro", name: "Carro", start: "2099-01-01",
  installments: [
    { number: 1, dueDate: "2099-02-10", amount: "100.00", paid: { date: "2099-02-01", amount: "99.00" } },
    { number: 2, dueDate: "2099-03-10", amount: "100.00", paid: null },
  ],
  quotes: [{ number: 2, payDate: "2099-02-01", amount: "99.10" }],
};

describe("dívidas", () => {
  it("grava, lê igual e troca a versão anterior por inteiro", () => {
    const db = openStore(":memory:");
    saveDebt(db, debt);
    expect(loadDebts(db)).toEqual([debt]);
    const next = { ...debt, installments: [debt.installments[0]!], quotes: [] };
    saveDebt(db, next);
    expect(loadDebts(db)).toEqual([next]);
    saveDebt(db, { ...debt, id: "outra" });
    deleteDebt(db, "carro");
    expect(loadDebts(db)).toEqual([{ ...debt, id: "outra" }]);
  });
});

describe("bens", () => {
  it("prévia não grava; o valor é guardado por data", () => {
    const db = openStore(":memory:");
    setAssetValue(db, "Carro", "2099-01-31", "1.000,00", false);
    expect(loadAssetValues(db)).toEqual([]);
    setAssetValue(db, "Carro", "2099-01-31", "1.000,00", true);
    setAssetValue(db, "Carro", "2099-02-28", "900,50", true);
    expect(loadAssetValues(db)).toEqual([
      { name: "Carro", asOf: "2099-01-31", amount: "1000.00" },
      { name: "Carro", asOf: "2099-02-28", amount: "900.50" },
    ]);
    deleteAssetValue(db, "Carro", "2099-02-28");
    expect(loadAssetValues(db).map((a) => a.asOf)).toEqual(["2099-01-31"]);
  });
  it("recusa data impossível e valor malformado", () => {
    const db = openStore(":memory:");
    expect(() => setAssetValue(db, "Carro", "2099-02-31", "1,00", true)).toThrow("data");
    expect(() => setAssetValue(db, "Carro", "2099-02-01", "-1,00", true)).toThrow();
    expect(() => setAssetValue(db, "Carro", "2099-02-01", "mil", true)).toThrow();
  });
});
