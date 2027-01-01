import { NO_TAX_RETURN, type TaxReturn } from "@finapp/core";
import { expect, it } from "vitest";
import { openStore } from "../src/schema.js";
import { loadTaxReturn, saveTaxReturn } from "../src/taxReturn.js";

// ⚠️ DADOS FICTÍCIOS.
it("imposto na declaração: um por ano, começa vazio e recusa o que não dá para usar", () => {
  const db = openStore(":memory:");
  expect(loadTaxReturn(db, 2026)).toEqual(NO_TAX_RETURN);
  const typed: TaxReturn = { ...NO_TAX_RETURN, payers: [{ name: "Empresa Teste", income: "1000.00", repaid: null, social: "10", withheld: null, health: null, healthBack: null }], dependents: 0 };
  saveTaxReturn(db, 2026, typed);
  saveTaxReturn(db, 2027, { ...typed, dependents: 1 });
  expect(() => saveTaxReturn(db, 2026, { ...typed, years: 0 })).toThrow("anos"); // as regras têm teste no core
  expect(loadTaxReturn(db, 2026)).toEqual(typed);
  expect(loadTaxReturn(db, 2027).dependents).toBe(1);
  db.close();
});
