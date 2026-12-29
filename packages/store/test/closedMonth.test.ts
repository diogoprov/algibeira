import { afterEach, describe, expect, it, vi } from "vitest";
import { lastClosedMonth } from "../src/closedMonth.js";

afterEach(() => vi.unstubAllEnvs());

describe("lastClosedMonth", () => {
  it("o mês corrente ainda está aberto: realizado vai até o anterior", () => {
    expect(lastClosedMonth(new Date("2099-12-20T12:00:00"))).toEqual({ year: 2099, month: 11 });
  });

  it("em janeiro, o último fechado é dezembro do ano anterior", () => {
    expect(lastClosedMonth(new Date("2099-01-05T12:00:00"))).toEqual({ year: 2098, month: 12 });
  });

  it.each([
    ["America/Rio_Branco", 10], // 30/11, 21h
    ["Asia/Tokyo", 11], // 1º/12, 11h
  ])("usa o fuso do computador: 1º de dez às 02:00 UTC em %s", (zone, month) => {
    vi.stubEnv("TZ", zone);
    expect(lastClosedMonth(new Date("2099-12-01T02:00:00Z"))).toEqual({ year: 2099, month });
  });
});
