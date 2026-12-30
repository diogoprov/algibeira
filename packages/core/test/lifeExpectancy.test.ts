import { describe, expect, it } from "vitest";
import { lifeOutlook } from "../src/lifeExpectancy.js";
import { LIFE_TABLE } from "../src/lifeTable.js";

describe("conta, numa tábua inventada de três idades", () => {
  // Chance de morrer em cada idade (60, 61 e 62), em 100, para 2099, 2100 e 2101.
  const rows = [[50, 90, 90], [90, 50, 90], [90, 90, 0]];
  const table = { firstYear: 2099, firstAge: 60, per: 100, women: rows, men: [[0, 0, 0]] };
  it("segue a pessoa: a cada aniversário, usa a tábua do ano seguinte", () => {
    // 60 em 2099 (50%), 61 em 2100 (50%), 62 em 2101 (0%): vivos 0,5, 0,25 e 0,25.
    expect(lifeOutlook("women", 2039, 2099, table)).toEqual({ average: 61.5, quarter: 63, tenth: 63 });
    // 61 em 2099 (90%): só 1 em 10 chega aos 62; aos 62, em 2100, 90%.
    const old = lifeOutlook("women", 2038, 2099, table)!;
    expect([old.average.toFixed(2), old.quarter]).toEqual(["61.61", 61]);
  });
  it("repete o último ano projetado e não responde fora das idades da tábua", () => {
    expect(lifeOutlook("men", 2040, 2100, table)).toEqual({ average: 63.5, quarter: 63, tenth: 63 });
    expect([lifeOutlook("men", 2040, 2099, table), lifeOutlook("men", 2036, 2099, table)]).toEqual([null, null]);
  });
});

describe("tábua do Brasil (ONU, 2024)", () => {
  it("tem todos os anos e idades", () => {
    expect([LIFE_TABLE.firstYear, LIFE_TABLE.firstAge]).toEqual([2026, 18]);
    for (const rows of [LIFE_TABLE.women, LIFE_TABLE.men]) {
      expect(rows.length).toBe(75); // 2026 a 2100
      expect(rows.every((r) => r.length === 82 && r.every((v) => Number.isInteger(v) && v > 0 && v < 100_000))).toBe(true); // 18 a 99
    }
  });
  // Referência: a mesma conta feita à parte, em Python, com todas as casas dos arquivos da ONU e o que se vive depois dos 100.
  it.each([
    ["women", 1950, 87.55, 92, 96], ["women", 1980, 84.53, 92, 97], ["women", 2000, 85.74, 94, 99],
    ["men", 1950, 86.23, 90, 95], ["men", 1980, 80.65, 90, 95], ["men", 2000, 81.26, 92, 97],
  ] as const)("%s, nascimento em %i", (sex, birth, average, quarter, tenth) => {
    const o = lifeOutlook(sex, birth, 2026)!;
    expect(Math.abs(o.average - average)).toBeLessThan(0.25);
    expect([o.quarter, o.tenth]).toEqual([quarter, tenth]);
  });
});
