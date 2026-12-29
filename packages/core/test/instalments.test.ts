import { describe, expect, it } from "vitest";
import { compareInstalments } from "../src/instalments.js";

const school = (cash: string, over = {}) =>
  compareInstalments({ cash, count: 12, amount: "100.00", first: 0, cashback: "0", yearly: "10", ...over });

describe("compareInstalments", () => {
  // Exemplo: empate entre 26% e 28% ao ano, que é o de 10% de desconto.
  it("anuidade com 10% de desconto à vista empata em 26,5% ao ano", () => {
    expect(Number(school("1080.00").breakEven)).toBeCloseTo(26.5, 1);
  });
  it("5% e 15% de desconto", () => {
    expect(Number(school("1140.00").breakEven)).toBeCloseTo(12.0, 1);
    expect(Number(school("1020.00").breakEven)).toBeCloseTo(44.3, 1);
  });
  it("no rendimento de empate, as duas opções custam o mesmo", () => {
    const { breakEven } = school("1080.00");
    expect(Math.abs(Number(school("1080.00", { yearly: breakEven! }).difference))).toBeLessThan(0.05);
  });
  it("sem desconto, parcelar nunca custa mais: sem empate", () => {
    const r = school("1200.00");
    expect(r.breakEven).toBeNull();
    expect(Number(r.difference)).toBeLessThan(0);
  });
  it("cashback abate cada parcela", () => expect(school("1080.00", { cashback: "2" }).installments).toBe("1176.00"));
  it("uma parcela paga hoje não rende: sem empate", () => expect(school("90.00", { count: 1 }).breakEven).toBeNull());
});
