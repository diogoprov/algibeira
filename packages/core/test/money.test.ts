import { describe, expect, it } from "vitest";
import { add, formatBRL, money, sum } from "../src/money.js";

describe("Money", () => {
  it("soma sem erro de ponto flutuante", () => {
    // 0.1 + 0.2 = 0.30000000000000004 em number
    expect(add(money("0.1", "BRL"), money("0.2", "BRL")).amount.toString()).toBe("0.3");
  });

  it("soma várias parcelas ao centavo", () => {
    const total = sum(
      [money("1234.56", "BRL"), money("2345.67", "BRL"), money("100.00", "BRL")],
      "BRL",
    );
    expect(total.amount.toFixed(2)).toBe("3680.23");
  });

  it("recusa somar moedas diferentes", () => {
    expect(() => add(money("1", "BRL"), money("1", "USD"))).toThrow(/Moedas diferentes/);
  });

  it("recusa valor não numérico", () => {
    expect(() => money("NaN", "BRL")).toThrow();
  });
});

describe("formatBRL", () => {
  it("formata sem passar por float", () => {
    expect(formatBRL("1234567.891")).toBe("1.234.567,89");
    expect(formatBRL("-5254.43")).toBe("-5.254,43");
    expect(formatBRL("0")).toBe("0,00");
    expect(formatBRL("0.005")).toBe("0,01");
    expect(formatBRL("-0.001")).toBe("0,00");
    expect(formatBRL("152336.179828636")).toBe("152.336,18");
  });
});
