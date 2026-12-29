import { expect, it } from "vitest";
import { loadGoals, saveGoals } from "../src/goals.js";
import { openStore } from "../src/schema.js";

// ⚠️ DADOS FICTÍCIOS.
it("grava a lista inteira; valor inválido, grupo inexistente ou repetido não muda nada", () => {
  const db = openStore(":memory:");
  saveGoals(db, [{ target: "", amount: "500.00" }, { target: "Habitação", amount: "200.00" }]);
  saveGoals(db, [{ target: "Habitação", amount: "210.00" }]);
  const kept = [{ target: "Habitação", amount: "210.00" }];
  expect(loadGoals(db)).toEqual(kept);
  const bad = [[{ target: "Nada", amount: "1.00" }], [{ target: "", amount: "0.00" }], [{ target: "", amount: "-1.00" }], [{ target: "", amount: "1" }], [...kept, ...kept]];
  for (const goals of bad) expect(() => saveGoals(db, goals)).toThrow("Confira");
  expect(loadGoals(db)).toEqual(kept);
  saveGoals(db, []);
  expect(loadGoals(db)).toEqual([]);
});
