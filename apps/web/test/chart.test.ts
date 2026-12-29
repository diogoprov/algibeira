import { describe, expect, it } from "vitest";
import { niceTicks, seriesColor } from "../src/chart";

describe("niceTicks", () => {
  it("cobre do menor ao maior valor", () => {
    expect(niceTicks(0, 95)).toEqual([0, 25, 50, 75, 100]);
  });
  it("sem dados ou com valores iguais, a escala ainda tem altura", () => {
    for (const [min, max] of [[0, 0], [5, 5]] as const) {
      const ticks = niceTicks(min, max);
      expect(ticks.at(-1)!).toBeGreaterThan(ticks[0]!);
    }
  });
});

describe("cor das séries", () => {
  const s = (name: string, goalOf?: string) => ({ name, points: [], ...(goalOf ? { goalOf } : {}) });
  it("cada conta tem a sua, a meta usa a da conta, e nenhuma repete as de nome fixo", () => {
    const list = [s("CDI"), s("IPCA"), s("Meta Azul", "Azul"), s("Verde"), s("Azul")];
    expect(list.map((x) => seriesColor(list, x.name))).toEqual(["1", "2", "3", "7", "3"]);
  });
});
