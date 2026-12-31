import { expect, it } from "vitest";
import { brl, comma, formatBRL, inCurrency, list } from "../src/format";

it("writes one minus sign, before the currency symbol", () => {
  expect([formatBRL("-1234.5"), brl("-659.63"), brl("659.63"), brl(null), brl("-0.001"), inCurrency("US$", "-10")]).toEqual(["−1.234,50", "−R$ 659,63", "R$ 659,63", "—", "R$ 0,00", "−US$ 10,00"]);
  expect([comma("-0.5"), comma("12.5")]).toEqual(["−0,5", "12,5"]);
});
it("joins a list with commas and a final 'e'", () => {
  expect([[], ["A"], ["A", "B"], ["A", "B", "C"]].map(list)).toEqual(["", "A", "A e B", "A, B e C"]);
});
