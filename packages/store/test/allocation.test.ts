import { expect, it } from "vitest";
import { type Allocation, loadAllocation, saveAllocation } from "../src/allocation.js";
import { openStore } from "../src/schema.js";

// ⚠️ DADOS FICTÍCIOS.
it("grava tudo de uma vez; metas que não somam 100% ou classe inválida não mudam nada", () => {
  const db = openStore(":memory:");
  const fund = { account: "XP", asset: "Fundo X", className: "Renda Fixa" };
  const saved: Allocation = { classes: [fund], goals: [{ className: "Ações", percent: "33.5" }, { className: "Renda Fixa", percent: "66.5" }] };
  saveAllocation(db, saved);
  expect(loadAllocation(db)).toEqual(saved);
  expect(() => saveAllocation(db, { ...saved, goals: saved.goals.slice(1) })).toThrow("somar 100%");
  expect(() => saveAllocation(db, { ...saved, goals: [{ className: "Ações", percent: "0" }] })).toThrow("Confira as metas");
  expect(() => saveAllocation(db, { ...saved, goals: [{ className: "A", percent: "50" }, { className: "A", percent: "50" }] })).toThrow("Confira as metas");
  expect(() => saveAllocation(db, { goals: [], classes: [{ ...fund, className: " " }] })).toThrow("Confira as classes");
  expect(() => saveAllocation(db, { goals: [], classes: [fund, fund] })).toThrow("duas classes");
  expect(loadAllocation(db)).toEqual(saved);
  saveAllocation(db, { classes: [], goals: [] });
  expect(loadAllocation(db)).toEqual({ classes: [], goals: [] });
});
