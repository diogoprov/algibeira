import { findCategory } from "@finapp/core";
import { describe, expect, it } from "vitest";
import { byDay, byName, cashMonths, filterTransactions, longDate, NO_FILTER, reviewReason, totalBRL, type Txn } from "../src/transactionList";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const outros = findCategory("expense", "Outros").id;
const academia = findCategory("expense", "Academia").id;
const t = (id: number, over: Partial<Txn> = {}): Txn => ({
  id, account: "Cartão A", date: "2099-01-05", cashDate: "2099-02-10", amount: "10", currency: "BRL",
  description: "Loja", categoryId: academia, installment: null, reviewed: false, ...over,
});
const ids = (list: Txn[]) => list.map((x) => x.id);

describe("fila de revisão", () => {
  it("entra o que está em Outros sem revisão e o que não tem fatura", () => {
    expect(reviewReason(t(1))).toBeNull();
    expect(reviewReason(t(1, { categoryId: outros }))).toBe("category");
    expect(reviewReason(t(1, { categoryId: outros, reviewed: true }))).toBeNull();
    expect(reviewReason(t(1, { cashDate: null, reviewed: true }))).toBe("invoice");
    expect(reviewReason(t(1, { cashDate: null, categoryId: outros }))).toBe("category"); // o que dá para resolver vem antes
  });
});

describe("agrupar", () => {
  it("por dia, na ordem da lista", () => {
    const list = [t(4, { date: "2099-01-20" }), t(1), t(2)];
    expect(byDay(list).map((d) => [d.date, ids(d.txns)])).toEqual([["2099-01-20", [4]], ["2099-01-05", [1, 2]]]);
    expect(longDate("2099-01-05")).toBe("segunda-feira, 5 de janeiro de 2099");
  });
  it("por nome, sem contar acento e maiúscula; nome diferente não se mistura", () => {
    const list = [t(1, { description: "MP *Ana" }), t(2, { description: "Café" }), t(3, { description: "CAFE " }), t(4, { description: "MP *Bia" })];
    expect(byName(list).map((g) => [g.name, ids(g.txns)])).toEqual([["Café", [2, 3]], ["MP *Ana", [1]], ["MP *Bia", [4]]]);
  });
});

describe("filtros", () => {
  const list = [
    t(1, { description: "Café São João" }),
    t(2, { cashDate: "2099-03-10", account: "Cartão B" }),
    t(3, { cashDate: null, amount: "5", currency: "USD" }),
    t(4, { categoryId: outros, date: "2099-01-20" }),
  ];
  it("mais recente primeiro; busca ignora acento e maiúscula", () => {
    expect(ids(filterTransactions(list, NO_FILTER))).toEqual([4, 1, 2, 3]);
    expect(ids(filterTransactions(list, { ...NO_FILTER, search: " cafe sao" }))).toEqual([1]);
    expect(ids(filterTransactions(list, { ...NO_FILTER, search: "academia" }))).toEqual([1, 2, 3]);
  });
  it("mês é o da saída da conta; sem fatura é um filtro próprio", () => {
    expect(ids(filterTransactions(list, { ...NO_FILTER, month: "2099-02" }))).toEqual([4, 1]);
    expect(ids(filterTransactions(list, { ...NO_FILTER, month: "none" }))).toEqual([3]);
    expect(cashMonths(list)).toEqual(["2099-03", "2099-02"]);
  });
  it("combina conta, categoria e fila", () => {
    expect(ids(filterTransactions(list, { ...NO_FILTER, account: "Cartão B" }))).toEqual([2]);
    expect(ids(filterTransactions(list, { ...NO_FILTER, categoryId: outros, month: "2099-03" }))).toEqual([]);
    expect(ids(filterTransactions(list, { ...NO_FILTER, onlyReview: true }))).toEqual([4, 3]);
  });
  it("o total soma só o que está em reais", () => {
    expect(totalBRL([t(1, { amount: "0.1" }), t(2, { amount: "0.2" }), t(3, { amount: "5", currency: "USD" })])).toEqual({ total: "0.3", foreign: 1 });
  });
});
