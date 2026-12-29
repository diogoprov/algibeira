import { CATEGORIES, findCategory } from "@finapp/core";
import { expect, it } from "vitest";
import { expectedOf, typedBalance, upcomingYears } from "../src/upcomingData";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
it("o que falta de cada valor: tira o que já aconteceu; mês fechado não deve nada", () => {
  const cell = (month: number, name: string, amount: string, over = {}) => ({ month, categoryId: findCategory("expense", name).id, amount, currency: "BRL" as const, provenance: "rule", status: "projected" as const, ...over });
  const cells = [cell(1, "Energia", "50", { status: "realized" as const }), cell(2, "Energia", "60", { done: "15.5" }), cell(3, "Energia", "70"), { ...cell(3, "Energia", "9"), categoryId: "outra" }];
  expect(expectedOf([{ year: 2099, categories: [...CATEGORIES], cells, plan: [] }]).map((e) => [e.month, e.amount.toString(), e.left.toString()])).toEqual([
    ["2099-01", "50", "0"], ["2099-02", "60", "44.5"], ["2099-03", "70", "70"],
  ]);
});
it("anos da lista: vira o ano em dezembro e em janeiro", () => {
  expect([upcomingYears("2099-06-10"), upcomingYears("2099-12-29"), upcomingYears("2100-01-05")]).toEqual([[2099], [2099, 2100], [2099, 2100]]);
});
it("saldo digitado: aceita zero e negativo", () => {
  expect(["1.234,56", "0", "-20,5", "− 3", "1234.5", "1.234", "", "abc", "1,234"].map(typedBalance)).toEqual(["1234.56", "0", "-20.5", "-3", "1234.5", "1234", null, null, null]);
});
