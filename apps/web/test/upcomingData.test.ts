import { CATEGORIES, findCategory, type UpcomingItem } from "@finapp/core";
import { expect, it } from "vitest";
import { calendarEvents, expectedOf, importReminder, typedBalance, upcomingYears } from "../src/upcomingData";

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
it("calendário: só o que há para pagar de hoje em diante; mudar o dia não muda a identidade", () => {
  const item = (over: Partial<UpcomingItem>): UpcomingItem => ({ kind: "expected", date: "2099-01-10", month: "2099-01", name: null, categoryId: "aluguel", account: null, amount: "-1234.5", balance: null, ...over });
  const events = calendarEvents([item({}), item({ date: "2099-01-12" }), item({ amount: "50" }), item({ date: "2099-01-04" }), item({ date: null }), item({ kind: "invoice", name: "Fatura", categoryId: null })], "2099-01-05", (i) => i.name ?? "Aluguel");
  expect(events).toEqual([
    { uid: "expected-2099-01-aluguel", date: "2099-01-10", title: "Pagar Aluguel: R$ 1.234,50" },
    { uid: "expected-2099-01-aluguel", date: "2099-01-12", title: "Pagar Aluguel: R$ 1.234,50" },
    { uid: "invoice-2099-01-Fatura", date: "2099-01-10", title: "Pagar Fatura: R$ 1.234,50" },
  ]);
});
it("lembrete de importar: a próxima segunda, nunca hoje", () => {
  // 05/01/2099 é uma segunda-feira.
  expect(["2099-01-04", "2099-01-05", "2099-01-06", "2099-01-11"].map((d) => importReminder(d).date)).toEqual(["2099-01-05", "2099-01-12", "2099-01-12", "2099-01-12"]);
});
