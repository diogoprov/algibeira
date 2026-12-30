import { describe, expect, it } from "vitest";
import type { BudgetCell } from "../src/budget.js";
import { findCategory } from "../src/categories.js";
import { money } from "../src/money.js";
import { addTransactions, dedupeKeys, splitParts, type Transaction } from "../src/transactions.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const t = (amount: string, cashDate: string | null, over: Partial<Transaction> = {}): Transaction => ({
  account: "c", date: "2099-01-05", cashDate, amount: money(amount, "BRL"), description: "Loja",
  categoryId: findCategory("expense", "Academia").id, installment: null, ...over,
});

describe("dedupeKeys", () => {
  it("duas compras iguais no mesmo dia têm chaves diferentes; caixa e espaços não contam", () => {
    const [a, b] = dedupeKeys([t("1", null), t("1", null)]);
    expect(a).not.toBe(b);
    expect(dedupeKeys([t("1", null, { description: " LOJA " })])[0]).toBe(a);
  });
});

describe("addTransactions", () => {
  const base: BudgetCell = {
    year: 2099, month: 1, categoryId: findCategory("expense", "Academia").id,
    amount: money("1200", "BRL"), provenance: "import", status: "realized",
  };
  const closed = { year: 2099, month: 1 };

  it("cartão soma ao que saiu da conta; estorno abate; sem data de caixa fica de fora", () => {
    const [c, ...rest] = addTransactions([base], [t("199.10", "2099-01-10"), t("-0.10", "2099-01-10"), t("999", null)], closed);
    expect(rest).toEqual([]);
    expect([c!.amount.amount.toString(), c!.status]).toEqual(["1399", "realized"]);
  });

  it("mês aberto entra como projetado, no mês de caixa e não no da compra", () => {
    const g = addTransactions([], [t("5", "2099-02-10")], closed);
    expect(g).toMatchObject([{ month: 2, status: "projected" }]);
  });
});

describe("splitParts", () => {
  const vestuario = findCategory("expense", "Vestuário").id;
  it("uma linha por categoria; o resto fica na do lançamento e a soma é o valor inteiro", () => {
    const whole = { ...t("100.01", "2099-01-10"), parts: [{ categoryId: vestuario, amount: money("33.34", "BRL") }] };
    expect(splitParts(whole).map((x) => [x.categoryId, x.amount.amount.toString()])).toEqual([[whole.categoryId, "66.67"], [vestuario, "33.34"]]);
  });
  it("sem partes, o lançamento sai igual", () => {
    const whole = { ...t("10", null), parts: [] };
    expect(splitParts(whole)).toEqual([whole]);
  });
});
