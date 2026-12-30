import type { RetirementPlan } from "@finapp/core";
import { expect, it } from "vitest";
import { loadRetirement, saveRetirement } from "../src/retirement.js";
import { openStore } from "../src/schema.js";

// ⚠️ DADOS FICTÍCIOS.
it("retirada: começa vazia, guarda o que foi digitado e recusa o que não dá para usar", () => {
  const db = openStore(":memory:");
  const empty = loadRetirement(db);
  expect(empty).toMatchObject({ birth: null, rates: [null, null, null], excluded: [] });
  const plan: RetirementPlan = { birth: "1986-12", state: null, stopAge: 60, untilAge: 90, monthly: "500.00", pension: "1000", pensionAge: 65, rates: ["0", null, "4.5"], excluded: ["Conta F"] };
  saveRetirement(db, plan);
  expect(() => saveRetirement(db, { ...plan, untilAge: 60 })).toThrow("maior que a de parar"); // as regras têm teste no core
  expect(loadRetirement(db)).toEqual(plan);
  saveRetirement(db, { ...plan, rates: ["9", "10", null] }); // compara como número, não como texto
  saveRetirement(db, { ...plan, state: "AC" });
  expect(loadRetirement(db).state).toBe("AC");
  // Gravado pela versão anterior, que não tinha o estado.
  db.prepare("UPDATE setting SET value = ? WHERE name = 'retirement'").run(JSON.stringify({ ...plan, state: undefined }));
  expect(loadRetirement(db)).toEqual({ ...plan, state: null });
  saveRetirement(db, empty);
  expect(loadRetirement(db)).toEqual(empty);
  db.close();
});
