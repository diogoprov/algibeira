import { ACCOUNT_CATEGORIES, CATEGORIES } from "@finapp/core";
import { Decimal } from "decimal.js";
import { expect, it } from "vitest";
import type { BudgetResponse } from "../src/grid";
import { monthlySpending, reserveOptions, reserveStatus } from "../src/reserve";

// ⚠️ DADOS FICTÍCIOS (anos 2098 e 2099).
const id = (name: string) => CATEGORIES.find((c) => c.kind === "expense" && c.name === name)!.id;
const cell = (month: number, name: string, amount: string, status: "projected" | "realized" = "realized") => ({ month, categoryId: id(name), amount, currency: "BRL" as const, provenance: "import", status });
const year = (y: number, cells: BudgetResponse["cells"]): BudgetResponse => ({ year: y, categories: [...CATEGORIES, ...ACCOUNT_CATEGORIES], plan: [], cells });

it("despesa: mediana dos seis últimos meses fechados e realizados, atravessando o ano", () => {
  const before = year(2098, [cell(8, "Energia", "9999"), ...[9, 10, 11, 12].map((m) => cell(m, "Energia", `${m}0`))]);
  const now = year(2099, [cell(1, "Energia", "100"), cell(1, "Entrada do carro", "600"), cell(2, "Energia", "50"), cell(2, "Entrada do carro", "50", "projected"), cell(3, "Energia", "100"), cell(4, "Energia", "9999")]);
  const s = monthlySpending([before, now], "2099-04")!;
  expect(s.months).toEqual(["2098-09", "2098-10", "2098-11", "2098-12", "2099-01", "2099-03"]); // fevereiro tem projetado; abril está aberto
  expect([s.total.toString(), s.fixed.toString()]).toEqual(["105", "100"]); // 90, 100, 110, 120, 700 e 100; a compra grande de janeiro não pesa
  expect(monthlySpending([year(2099, [cell(1, "Energia", "10"), cell(2, "Energia", "20"), cell(3, "Energia", "90")])], "2099-04")!.total.toString()).toBe("20");
  const refund = [year(2099, [cell(1, "Energia", "-500"), cell(2, "Energia", "1000")])]; // num mês, voltou mais do que saiu
  expect(monthlySpending(refund, "2099-04")!.total.toString()).toBe("250");
  expect(monthlySpending(refund, "2099-04", (m) => new Decimal(m === "2099-02" ? 400 : 0))!.total.toString()).toBe("50"); // (600 − 500) ÷ 2
  expect(monthlySpending([year(2099, [])], "2099-04")).toBeNull();
});

const options = reserveOptions(
  [{ account: "Banco F", month: "2099-01", asOf: "2099-01-31", amount: "10" }, { account: "Banco F", month: "2099-02", asOf: "2099-02-28", amount: "300" }, { account: "Vazio", month: "2099-02", asOf: "2099-02-28", amount: "0" }],
  [{ account: "Corretora", asOf: "2099-02-28", currency: "USD", total: "100", brl: "500", assets: [{ name: "Fundo X", quantity: null, price: null, value: "80", percent: "80" }, { name: "Ação Y", quantity: null, price: null, value: "20", percent: "20" }] }],
  [{ name: "Corretora", amount: "500" }, { name: "Previdência F", amount: "50" }],
);
it("opções: último saldo do banco, cada ativo em reais e a conta sem posição", () => {
  expect(options.map((o) => [o.account, o.asset, o.value.toString()])).toEqual([["Banco F", null, "300"], ["Corretora", "Fundo X", "400"], ["Corretora", "Ação Y", "100"], ["Previdência F", "Saldo investido", "50"]]);
});

it("conta meses para baixo, a distância até a meta e avisa o que sumiu", () => {
  const spending = { total: new Decimal(360), fixed: new Decimal(100), months: ["2099-01"] };
  const sources = [{ account: "Banco F", asset: null }, { account: "Corretora", asset: "Fundo X" }, { account: "Corretora", asset: "Vendido" }];
  const s = reserveStatus({ months: 3, sources }, options, spending);
  expect(s).toMatchObject({ covers: "1.9", coversFixed: "7.0", missing: [{ asset: "Vendido" }] });
  expect([s.saved, s.target, s.gap].map(String)).toEqual(["700", "1080", "380"]);
  expect(reserveStatus({ months: 1, sources }, options, spending).gap!.toString()).toBe("-340");
  expect(reserveStatus({ months: 3, sources }, options, null)).toMatchObject({ covers: null, target: null, gap: null });
  expect(reserveStatus({ months: null, sources: [] }, options, spending)).toMatchObject({ covers: "0.0", target: null });
});
