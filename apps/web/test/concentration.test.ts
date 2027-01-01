import { describe, expect, it } from "vitest";
import { concentration, type StockRow, type UsRow } from "../src/concentration";
import type { AccountPosition } from "../src/netWorth";

// ⚠️ DADOS FICTÍCIOS.
const position = (account: string, currency: "BRL" | "USD", brl: string | null, assets: [string, string][]): AccountPosition => {
  const total = String(assets.reduce((s, [, v]) => s + Number(v), 0));
  return { account, asOf: "2099-01-31", currency, total, brl, assets: assets.map(([name, value]) => ({ name, value, quantity: null, price: null, percent: "" })) };
};
const row = (ticker: string, sector: string | null) => ({ ticker, held: true, data: { sector } }) as StockRow;
const us = (ticker: string, cik: string | null, sector: string | null) => ({ ticker, name: "", cik, data: sector === null ? null : { sector } }) as UsRow;

describe("concentração", () => {
  it("pesa cada empresa e setor no total investido e nas ações", () => {
    const c = concentration(
      [position("Corretora", "BRL", "800", [["AAAA3 · Ações", "100"], ["AAAA4 · Ações", "50"], ["BBBB3 · Ações", "50"], ["ETFX11 · Ações", "100"], ["Fundo · Fundos de Investimentos", "500"]]),
        position("Conta USD", "USD", "100", [["TSTU · TEST", "10"], ["ETFY · TEST ETF", "10"]])],
      [{ name: "Corretora", amount: "1" }, { name: "Só saldo", amount: "100" }],
      [row("AAAA3", "Energia"), row("AAAA4", "Energia"), row("BBBB3", null)], [us("TSTU", "1", "Testing"), us("ETFY", null, null)],
    );
    // Total: 800 + 100 + 100 do saldo digitado. Ações: 150 + 50 + metade da conta em dólar.
    expect([c.total.toString(), c.stocks.toString()]).toEqual(["1000", "250"]);
    expect(c.companies.map((s) => [s.key, s.label, s.value.toString(), s.ofTotal, s.ofStocks])).toEqual([
      ["AAAA", "AAAA3 e AAAA4", "150", "15.0", "60.0"], ["BBBB", "BBBB3", "50", "5.0", "20.0"], ["TSTU EUA", "TSTU (EUA)", "50", "5.0", "20.0"]]);
    expect(c.sectors.map((s) => [s.label, s.ofTotal])).toEqual([["Energia", "15.0"], ["Setor não informado", "5.0"], ["Testing (EUA)", "5.0"]]);
  });

  it("dois tipos de ação com o mesmo número da SEC são uma empresa", () => {
    const c = concentration([position("Conta USD", "USD", "100", [["TSTA · TEST A", "10"], ["TSTB · TEST B", "10"]])], [], [], [us("TSTA", "1", "Testing"), us("TSTB", "1", "Testing")]);
    expect(c.companies.map((s) => [s.key, s.label, s.ofStocks])).toEqual([["TSTA EUA", "TSTA (EUA) e TSTB (EUA)", "100.0"]]);
  });

  it("conta em dólar sem a taxa do mês fica fora e é avisada", () => {
    const c = concentration([position("Conta USD", "USD", null, [["TSTU · TEST", "10"]])], [], [], [us("TSTU", "1", null)]);
    expect(c).toMatchObject({ companies: [], noRate: ["Conta USD"] });
  });
});
