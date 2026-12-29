import { describe, expect, it } from "vitest";
import { findCategory } from "@finapp/core";
import { baseMismatches, cutPercent } from "../src/Spending";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
describe("cutPercent", () => {
  it("aceita de 0 a 100; vazio é sem corte", () => {
    expect(["", "10", "12,5", "12.5", "100", "101", "-1", "x"].map(cutPercent)).toEqual(["0", "10", "12.5", "12.5", "100", null, null, null]);
  });
});

describe("baseMismatches", () => {
  const id = (name: string) => findCategory("expense", name).id;
  const s = (name: string, mean: string) => ({ categoryId: id(name), mean, low: "0", high: "0" });
  it("só diferença acima de 25% e de R$ 50; categoria fora da projeção conta como zero", () => {
    const month = { month: "2099-06", closed: false, income: "0", expense: "0", surplus: "0", accumulated: "0", amounts: { [id("Energia")]: "100", [id("Água")]: "10", [id("Gás")]: "900" } };
    const r = baseMismatches([s("Energia", "200"), s("Água", "50"), s("Gás", "1000"), s("Passagens", "300")], month);
    expect(r.map((x) => [x.categoryId, x.projected])).toEqual([[id("Passagens"), "0"], [id("Energia"), "100"]]);
  });
});
