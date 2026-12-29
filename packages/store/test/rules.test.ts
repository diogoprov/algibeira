import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { findCategory, type RecurringRule } from "@finapp/core";
import { loadInflation } from "../src/rates.js";
import { deleteRule, loadRules, saveRule, saveRules } from "../src/rules.js";
import { openStore } from "../src/schema.js";
import { loadGrid } from "../src/transactions.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
it("grava, troca por inteiro e não mexe na grade", () => {
  const db = openStore(":memory:");
  const rule: RecurringRule = { categoryId: findCategory("expense", "Energia").id, from: "2099-01", to: "2099-12", amount: "10.00", variable: true, adjusts: true };
  saveRules(db, [rule, rule]);
  saveRules(db, [rule], "2098-12");
  expect(loadRules(db)).toEqual([{ id: 1, ...rule, priceBase: "2098-12" }]);
  expect(loadGrid(db)).toEqual([]);
});

it("um valor por vez: cria, troca, remove e recusa o que somaria duas vezes", () => {
  const db = openStore(":memory:");
  const energy: RecurringRule = { categoryId: findCategory("expense", "Energia").id, from: "2099-01", to: "2099-06", amount: "10.00", variable: false, adjusts: true };
  saveRule(db, null, energy);
  const { id } = loadRules(db)[0]!;
  expect(() => saveRule(db, null, { ...energy, from: "2099-06", to: "2099-12" })).toThrow("já tem um valor");
  saveRule(db, null, { ...energy, from: "2099-07", to: "2099-12" });
  saveRule(db, id, { ...energy, amount: "12.00" }); // trocar não esbarra nele mesmo
  expect(loadRules(db).map((r) => [r.from, r.amount])).toEqual([["2099-01", "12.00"], ["2099-07", "10.00"]]);
  expect(() => saveRule(db, id, { ...energy, to: "2099-08" })).toThrow("já tem um valor");
  deleteRule(db, id);
  expect(loadRules(db).map((r) => r.from)).toEqual(["2099-07"]);
  expect(() => saveRule(db, id, energy)).toThrow("não existe mais");
  const bad = [{ from: "2099-07", to: "2099-01" }, { amount: "10" }, { categoryId: "expense/nada" }, { categoryId: findCategory("income", "Férias").id, variable: true }];
  for (const over of bad) expect(() => saveRule(db, null, { ...energy, ...over })).toThrow("Confira");
});

it("mês dos preços: muda com o valor, não com o período; banco da v18 fica em dezembro de 2026", () => {
  const path = join(mkdtempSync(join(tmpdir(), "finapp-")), "t.db");
  const energy: RecurringRule = { categoryId: findCategory("expense", "Energia").id, from: "2099-01", to: "2099-06", amount: "10.00", variable: false, adjusts: true };
  const old = openStore(path);
  expect(loadInflation(old)).toEqual([]); // banco novo não traz inflação de ninguém
  saveRule(old, null, energy, "2098-11");
  saveRule(old, 1, { ...energy, to: "2099-08" }, "2099-01");
  expect(loadRules(old)[0]!.priceBase).toBe("2098-11");
  saveRule(old, 1, { ...energy, amount: "11.00" }, "2099-01");
  expect(loadRules(old)[0]!.priceBase).toBe("2099-01");
  old.exec("DROP TABLE expected_inflation; ALTER TABLE recurring_rule DROP COLUMN price_base; PRAGMA user_version = 18");
  old.close();
  const db = openStore(path);
  expect(loadRules(db)).toEqual([{ id: 1, ...energy, amount: "11.00", priceBase: "2026-12" }]);
  expect(loadInflation(db).map((i) => [i.year, i.percent])).toEqual([[2027, "5.38"], [2028, "4.07"]]);
  db.close();
});
