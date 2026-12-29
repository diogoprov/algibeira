import { expect, it } from "vitest";
import { checkedMonths, setMonthChecked } from "../src/checkedMonth.js";
import { openStore } from "../src/schema.js";
import { loadTheme, saveTheme } from "../src/theme.js";

// ⚠️ Meses fictícios (ano 2099).
it("mês conferido: marca, repete sem duplicar, desfaz e não mexe nas outras escolhas", () => {
  const db = openStore(":memory:");
  saveTheme(db, "dark");
  expect(checkedMonths(db)).toEqual([]);
  for (const m of ["2099-03", "2099-01", "2099-03"]) setMonthChecked(db, m, true);
  expect(checkedMonths(db)).toEqual(["2099-01", "2099-03"]);
  setMonthChecked(db, "2099-01", false);
  expect(checkedMonths(db)).toEqual(["2099-03"]);
  expect(loadTheme(db)).toBe("dark");
});
