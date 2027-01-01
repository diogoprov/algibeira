import { NO_PROTECTION, type ProtectionPlan } from "@finapp/core";
import { expect, it } from "vitest";
import { loadProtection, saveProtection } from "../src/protection.js";
import { openStore } from "../src/schema.js";

// ⚠️ DADOS FICTÍCIOS.
it("riscos e proteção: começa vazio, guarda o que foi digitado e recusa o que não dá para usar", () => {
  const db = openStore(":memory:");
  expect(loadProtection(db)).toEqual(NO_PROTECTION);
  const plan: ProtectionPlan = {
    ...NO_PROTECTION, cases: { ...NO_PROTECTION.cases, death: { spending: "1000.00", length: 10, benefit: "0", benefitLength: null, income: null, once: "500" } },
    policies: [{ name: "Seguro Teste", amount: "1000", covers: ["death"], until: "2099-05" }], assets: ["Casa Teste"],
  };
  saveProtection(db, plan);
  expect(() => saveProtection(db, { ...plan, assets: [""] })).toThrow("patrimônio"); // as regras têm teste no core
  expect(loadProtection(db)).toEqual(plan);
  db.close();
});
