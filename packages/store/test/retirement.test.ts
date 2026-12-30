import type { RetirementPlan } from "@finapp/core";
import { expect, it } from "vitest";
import { loadRetirement, saveRetirement } from "../src/retirement.js";
import { openStore } from "../src/schema.js";

// ⚠️ DADOS FICTÍCIOS.
it("retirada: começa vazia, guarda o que foi digitado e recusa o que não dá para usar", () => {
  const db = openStore(":memory:");
  const empty = loadRetirement(db);
  expect(empty).toMatchObject({ birth: null, rates: [null, null, null], excluded: [] });
  const plan: RetirementPlan = { birth: "1986-12", stopAge: 60, untilAge: 90, monthly: "500.00", pension: "1000", pensionAge: 65, rates: ["0", null, "4.5"], excluded: ["Conta F"] };
  saveRetirement(db, plan);
  const bad: [Partial<RetirementPlan>, string][] = [
    [{ birth: "1986-13" }, "Nascimento"], [{ birth: "12/1986" }, "Nascimento"], [{ stopAge: 17 }, "18 a 110"], [{ untilAge: 90.5 }, "18 a 110"], [{ untilAge: 60 }, "maior que a de parar"],
    [{ monthly: "-1" }, "1.234,00"], [{ pension: "abc" }, "1.234,00"], [{ pension: null }, "os dois vazios"], [{ pensionAge: null }, "os dois vazios"],
    [{ rates: ["1", "2"] }, "0 a 20"], [{ rates: ["1", "2", "20.01"] }, "0 a 20"], [{ rates: ["-1", null, null] }, "0 a 20"], [{ rates: ["3", null, "3"] }, "do menor para o maior"], [{ rates: ["9", "10", "2"] }, "do menor para o maior"],
    [{ excluded: [""] }, "Confira"], [{ excluded: ["A", "A"] }, "Confira"],
  ];
  for (const [change, message] of bad) expect(() => saveRetirement(db, { ...plan, ...change })).toThrow(message);
  expect(loadRetirement(db)).toEqual(plan);
  saveRetirement(db, { ...plan, rates: ["9", "10", null] }); // compara como número, não como texto
  saveRetirement(db, empty);
  expect(loadRetirement(db)).toEqual(empty);
  db.close();
});
