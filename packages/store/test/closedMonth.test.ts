import { describe, expect, it } from "vitest";
import { lastClosedMonth } from "../src/closedMonth.js";

describe("lastClosedMonth", () => {
  it("o mês corrente ainda está aberto: realizado vai até o anterior", () => {
    expect(lastClosedMonth(new Date("2099-12-20T12:00:00-04:00"))).toEqual({ year: 2099, month: 11 });
  });

  it("em janeiro, o último fechado é dezembro do ano anterior", () => {
    expect(lastClosedMonth(new Date("2099-01-05T12:00:00-04:00"))).toEqual({ year: 2098, month: 12 });
  });

  it("usa o fuso de Campo Grande: 1º de dez às 02:00 UTC ainda é novembro lá", () => {
    expect(lastClosedMonth(new Date("2099-12-01T02:00:00Z"))).toEqual({ year: 2099, month: 10 });
  });
});
