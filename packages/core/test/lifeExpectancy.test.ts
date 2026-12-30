import { describe, expect, it } from "vitest";
import { lifeOutlook } from "../src/lifeExpectancy.js";
import { LIFE_TABLE } from "../src/lifeTable.js";
import { STATE_RATIOS, STATES } from "../src/stateRatios.js";

describe("conta, numa tábua inventada de três idades", () => {
  // Chance de morrer em cada idade (60, 61 e 62), em 100, para 2099, 2100 e 2101.
  const rows = [[50, 90, 90], [90, 50, 90], [90, 90, 0]];
  const table = { firstYear: 2099, firstAge: 60, per: 100, women: rows, men: [[0, 0, 0]] };
  it("segue a pessoa: a cada aniversário, usa a tábua do ano seguinte", () => {
    // 60 em 2099 (50%), 61 em 2100 (50%), 62 em 2101 (0%): vivos 0,5, 0,25 e 0,25.
    expect(lifeOutlook("women", 2039, 2099, null, table)).toEqual({ average: 61.5, quarter: 63, tenth: 63 });
    // 61 em 2099 (90%): só 1 em 10 chega aos 62; aos 62, em 2100, 90%.
    const old = lifeOutlook("women", 2038, 2099, null, table)!;
    expect([old.average.toFixed(2), old.quarter]).toEqual(["61.61", 61]);
  });
  it("repete o último ano projetado e não responde fora das idades da tábua", () => {
    expect(lifeOutlook("men", 2040, 2100, null, table)).toEqual({ average: 63.5, quarter: 63, tenth: 63 });
    expect([lifeOutlook("men", 2040, 2099, null, table), lifeOutlook("men", 2036, 2099, null, table)]).toEqual([null, null]);
  });
});

describe("ajuste por estado, em números inventados", () => {
  const flat = [[50, 50, 50, 50], [50, 50, 50, 50]];
  const table = { firstYear: 2099, firstAge: 60, per: 100, women: flat, men: flat };
  const ratios = { firstYear: 2090, yearStep: 10, firstAge: 60, ageStep: 2, women: { XX: [[100, 0], [200, 0]], YY: [[100, 100], [100, 100]] }, men: { XX: [[100, 200], [100, 200]] } };
  const average = (sex: "women" | "men", state: string | null, birth = 2040) => lifeOutlook(sex, birth, 2100, state, table, ratios)!.average;
  it("dobra a taxa de morte quando a razão é 2, e não muda quando é 1", () => {
    expect(average("women", null)).toBe(60.5 + 0.5 + 0.25 + 0.125 + 0.0625);
    expect(average("women", "YY")).toBe(average("women", null));
    expect(average("women", "XX")).toBe(60.5 + 0.25 + 0.0625 * 3); // 0,5² aos 60 e 61; razão 0 aos 62 e 63: ninguém morre
    expect(average("men", "XX")).toBe(60.5 + 0.5 + 0.25 + 0.0625 + 0.015625); // a última faixa vale também para as idades seguintes
  });
  it("entre dois anos da tabela, usa a média pesada", () => {
    const old = { ...table, firstYear: 2095 };
    expect(lifeOutlook("women", 2032, 2095, "XX", old, ratios)!.average).toBe(64.5); // 63 anos: razão 0
    expect(lifeOutlook("women", 2034, 2095, "XX", old, ratios)!.average).toBeCloseTo(61.5 + 0.5 ** 1.5 * 3, 10); // 61 em 2095: razão 1,5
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
  it("tem os 27 estados, com todos os anos e faixas", () => {
    expect(Object.keys(STATES).length).toBe(27);
    for (const sex of [STATE_RATIOS.women, STATE_RATIOS.men]) {
      expect(Object.keys(sex)).toEqual(Object.keys(STATES));
      expect(Object.values(sex).every((rows) => rows.length === 10 && rows.every((r) => r.length === 15 && r.every((v) => v > 40 && v < 300)))).toBe(true);
    }
  });
});
