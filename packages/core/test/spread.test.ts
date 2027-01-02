import { describe, expect, it } from "vitest";
import { cameBack, renewals, type Spread, spreadIn, spreadPeriods, spreadShares, type SpreadValue, yearlyPerMonth } from "../src/index.js";

// ⚠️ DADOS FICTÍCIOS (anos 2098 a 2100).
const A = "expense/Teste/Seguro";
const B = "expense/Teste/Casa";
const value = (over: Partial<SpreadValue> = {}, amount = "1200"): SpreadValue => ({ txnId: 1, categoryId: A, name: "SEGURADORA TESTE", month: "2099-01", parts: [{ categoryId: A, amount }], ...over });
const yearly = (from: string, to: string, amount = "1200"): Spread => ({ txnId: 1, kind: "yearly", from, to, parts: [{ categoryId: A, amount }] });

it("spreadShares: 12 partes em centavos que somam o valor exato, a partir do pagamento", () => {
  const shares = spreadShares({ txnId: 1, kind: "yearly", from: "2099-03", to: "2100-02", parts: [{ categoryId: A, amount: "100.01" }, { categoryId: B, amount: "12" }] });
  const a = shares.filter((s) => s.categoryId === A);
  expect(a.map((s) => s.month)).toEqual(["2099-03", "2099-04", "2099-05", "2099-06", "2099-07", "2099-08", "2099-09", "2099-10", "2099-11", "2099-12", "2100-01", "2100-02"]);
  expect(a.reduce((s, x) => s.plus(x.amount), a[0]!.amount.minus(a[0]!.amount)).toFixed(2)).toBe("100.01");
  expect(new Set(a.map((s) => s.amount.toFixed(2)))).toEqual(new Set(["8.33", "8.34"]));
  expect(shares.filter((s) => s.categoryId === B).every((s) => s.amount.toFixed(2) === "1.00")).toBe(true);
  expect(spreadShares({ ...yearly("2099-01", "2099-01"), kind: "once" })).toEqual([]);
});

describe("cameBack", () => {
  const next = (over: Partial<SpreadValue>, amount?: string) => cameBack(value(), value({ txnId: 2, month: "2100-01", ...over }, amount));
  it("mesmo lugar, de 10 a 14 meses depois, até 30% diferente", () => {
    expect(next({})).toBe(true);
    expect([next({ month: "2099-10" }), next({ month: "2099-11" }), next({ month: "2100-03" }), next({ month: "2100-04" })]).toEqual([false, true, true, false]);
    expect([next({}, "1560"), next({}, "1560.01"), next({}, "840"), next({}, "839.99")]).toEqual([true, false, true, false]);
    expect(next({ name: "Segura*teste 2100" })).toBe(true);
    expect(next({ name: "PADARIA" })).toBe(false);
  });
  it("na Planilha, vale a categoria; compra e Planilha não se misturam", () => {
    const cell = value({ txnId: null, name: "" });
    expect(cameBack(cell, { ...cell, month: "2100-01" })).toBe(true);
    expect(cameBack(cell, { ...cell, month: "2100-01", categoryId: B })).toBe(false);
    expect(next({ txnId: null })).toBe(false);
  });
});

it("spreadPeriods: pago de novo antes da hora, o novo substitui o antigo", () => {
  const list = [value(), value({ txnId: 2, month: "2099-12" })].map((v) => ({ ...v, kind: "yearly" as const }));
  expect(spreadPeriods(list).map((s) => [s.from, s.to])).toEqual([["2099-01", "2099-11"], ["2099-12", "2100-11"]]);
  expect(spreadPeriods([{ ...value(), kind: "once" as const }])[0]).toMatchObject({ from: "2099-01", to: "2099-01" });
});

it("renewals: duas apólices no mesmo lugar voltam cada uma com o seu valor", () => {
  const a = { ...value({ txnId: 1 }, "1200"), kind: "yearly" as const };
  const b = { ...value({ txnId: 2 }, "1300"), kind: "yearly" as const };
  const [a2, b2] = [value({ txnId: 3, month: "2099-12" }, "1210"), value({ txnId: 4, month: "2100-01" }, "1310")];
  const found = renewals([a, b], [b2, a2]);
  expect([found.get(a), found.get(b)]).toEqual([a2, b2]);
  // Só uma foi paga antes da hora: a outra segue até o fim.
  expect(spreadPeriods([a, b], [a, b, a2]).map((s) => s.to)).toEqual(["2099-11", "2099-12"]);
});

it("yearlyPerMonth: conta depois que o mês do pagamento fecha e até fechar o mês em que voltaria", () => {
  const s = [yearly("2099-01", "2099-12")];
  const on = (current: string) => yearlyPerMonth(s, current).toFixed(2);
  expect([on("2099-01"), on("2099-02"), on("2100-01"), on("2100-02")]).toEqual(["0.00", "100.00", "100.00", "0.00"]);
  expect(yearlyPerMonth(s, "2099-02", (id) => id === B).toFixed(2)).toBe("0.00");
  expect(spreadIn(s, "2099-01").toFixed(2)).toBe("1200.00");
  expect(spreadIn(s, "2099-02").toFixed(2)).toBe("0.00");
});
