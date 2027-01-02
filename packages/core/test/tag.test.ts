import { describe, expect, it } from "vitest";
import { type Currency, money } from "../src/money.js";
import { samePurchase, tagTotals } from "../src/tag.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const item = (amount: string, categoryId: string | null, currency: Currency = "BRL") => ({ amount: money(amount, currency), shares: [{ categoryId, amount: money(amount, currency) }] });

describe("tagTotals", () => {
  it("separa gasto de devolvido; a categoria mostra o líquido, da maior para a menor", () => {
    const mixed = { amount: money("100", "BRL"), shares: [{ categoryId: "hotel", amount: money("70", "BRL") }, { categoryId: "comida", amount: money("30", "BRL") }] };
    expect(tagTotals([mixed, item("50", "comida"), item("-20", "hotel"), item("10", null)])).toEqual([
      { currency: "BRL", spent: "160.00", returned: "20.00", net: "140.00", categories: [{ categoryId: "comida", amount: "80.00" }, { categoryId: "hotel", amount: "50.00" }, { categoryId: null, amount: "10.00" }] },
    ]);
  });
  it("dólar fica em total separado; sem compra, sem total", () => {
    expect(tagTotals([item("5", "a", "USD"), item("7", "a")]).map((t) => [t.currency, t.net])).toEqual([["BRL", "7.00"], ["USD", "5.00"]]);
    expect(tagTotals([])).toEqual([]);
  });
});

describe("samePurchase", () => {
  const p = (n: number, date: string, extra: object = {}) => ({ account: "Cartão", date, amount: money("100.00", "BRL"), description: "LOJA 01/03", installment: { n, of: 3 }, ...extra });
  const first = p(1, "2099-01-31");
  it("reconhece a parcela seguinte com outro nome, centavos a mais e mês curto", () => {
    expect(samePurchase(first, p(2, "2099-02-28", { description: "Loja Cidade", amount: money("100.02", "BRL") }))).toBe(true);
    expect(samePurchase(first, p(3, "2099-03-31", { description: "Apelido", bankDescription: "LOJA CIDADE BRA" }))).toBe(true);
    expect(samePurchase(p(3, "2099-02-15"), p(1, "2098-12-15"))).toBe(true); // vira o ano
  });
  it("recusa outra conta, outro plano, outra data, outro valor, outra loja e compra à vista", () => {
    for (const other of [
      p(2, "2099-02-28", { account: "Outro" }), p(2, "2099-02-28", { installment: { n: 2, of: 4 } }), p(2, "2099-02-20"), p(2, "2099-02-28", { amount: money("102", "BRL") }),
      p(2, "2099-02-28", { description: "Padaria" }), p(2, "2099-02-28", { installment: null }), p(1, "2099-01-31"), p(2, "2099-02-28", { amount: money("100", "USD") }),
    ]) expect(samePurchase(first, other)).toBe(false);
  });
});
