import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import { findCategory } from "../src/categories.js";
import type { Debt } from "../src/debts.js";
import { type Expected, upcoming, type UpcomingInput } from "../src/upcoming.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const cat = (kind: "income" | "expense", name: string) => findCategory(kind, name).id;
const [salario, aluguel, energia, mercado] = [cat("income", "Salário"), cat("expense", "Condomínio"), cat("expense", "Energia"), cat("expense", "Supermercado")];
const exp = (categoryId: string, month: string, amount: string, left = amount): Expected => ({ categoryId, month, amount: new Decimal(amount), left: new Decimal(left) });
const run = (over: Partial<UpcomingInput>) =>
  upcoming({ on: "2099-01-05", days: 30, balances: [{ account: "Conta XP", asOf: "2099-01-04", amount: "1000" }], invoices: [], debts: [], expected: [], due: [], ...over });
const brief = (r: ReturnType<typeof upcoming>) => r.items.map((i) => [i.date, i.name ?? i.categoryId, i.amount, i.balance]);
const debt = (dueDate: string, amount: string, paid: Debt["installments"][number]["paid"] = null): Debt => ({ id: "d", name: "Carro", start: "2098-01-01", quotes: [], installments: [{ number: 1, dueDate, amount, paid }] });

describe("upcoming", () => {
  it("mês com sobra que fica negativo no meio: aponta o primeiro dia e quanto falta", () => {
    const r = run({
      invoices: [{ account: "Conta XP", name: "Fatura", dueDate: "2099-01-10", amount: "1500" }],
      expected: [exp(salario, "2099-01", "3000"), exp(aluguel, "2099-01", "400")],
      due: [{ categoryId: salario, day: 20, account: "Conta XP" }, { categoryId: aluguel, day: 12, account: null }],
    });
    expect(brief(r)).toEqual([["2099-01-10", "Fatura", "-1500", "-500"], ["2099-01-12", aluguel, "-400", "-900"], ["2099-01-20", salario, "3000", "2100"]]);
    expect(r.short).toEqual({ date: "2099-01-10", missing: "500" });
    expect(r.lowest).toEqual({ date: "2099-01-12", balance: "-900" });
  });

  it("sem dia, fica à parte e não mexe no saldo; o que já aconteceu some", () => {
    const r = run({ expected: [exp(mercado, "2099-01", "800", "300"), exp(energia, "2099-01", "90", "0"), exp(aluguel, "2099-02", "400")], due: [{ categoryId: energia, day: 10, account: null }] });
    expect(r.items).toEqual([]);
    expect(r.undated.map((i) => [i.categoryId, i.month, i.amount])).toEqual([[mercado, "2099-01", "-300"], [aluguel, "2099-02", "-400"]]);
    expect([r.short, r.lowest]).toEqual([null, { date: "2099-01-05", balance: "1000" }]);
  });

  it("dia 31 cai no fim do mês curto; fora dos 30 dias não entra; no mesmo dia, a entrada vem antes", () => {
    const due = [{ categoryId: aluguel, day: 31, account: null }, { categoryId: salario, day: 31, account: null }];
    const expected = [exp(aluguel, "2099-01", "1200"), exp(salario, "2099-01", "500"), exp(aluguel, "2099-02", "1200")];
    const r = run({ expected, due });
    expect(brief(r)).toEqual([["2099-01-31", salario, "500", "1500"], ["2099-01-31", aluguel, "-1200", "300"]]);
    expect(r.short).toBeNull();
    expect(brief(run({ on: "2099-02-10", balances: [], expected, due }))).toEqual([["2099-02-28", aluguel, "-1200", null]]);
  });

  it("parcela de dívida igual a um valor esperado conta uma vez; paga, nenhuma", () => {
    const expected = [exp(energia, "2099-01", "250")];
    const due = [{ categoryId: energia, day: null, account: "Conta XP" }];
    const r = run({ debts: [debt("2099-01-24", "250.00")], expected, due });
    expect(r.items).toMatchObject([{ date: "2099-01-24", name: "Carro", categoryId: energia, account: "Conta XP", amount: "-250" }]);
    expect(r.undated).toEqual([]);
    expect(run({ debts: [debt("2099-01-24", "250.00")], expected: [exp(energia, "2099-01", "250", "0")] }).items).toEqual([]); // o extrato já confirma
    expect(run({ debts: [debt("2099-01-24", "250.00", { date: "2099-01-02", amount: "240.00" })] }).items).toEqual([]);
    expect(run({ debts: [debt("2099-01", "70.00")] }).undated).toMatchObject([{ name: "Carro", month: "2099-01", amount: "-70" }]); // sem dia combinado
  });

  it("dia que o saldo já cobre, sem confirmação no extrato, vai para a lista de conferir", () => {
    const due = [{ categoryId: aluguel, day: 3, account: "Conta XP" }, { categoryId: energia, day: 5, account: "Conta XP" }];
    const r = run({ expected: [exp(aluguel, "2099-01", "400"), exp(energia, "2099-01", "90")], due, debts: [debt("2098-12-20", "70.00")] });
    expect(r.unconfirmed.map((i) => [i.date, i.amount])).toEqual([["2098-12-20", "-70"], ["2099-01-03", "-400"]]);
    expect(brief(r)).toEqual([["2099-01-05", energia, "-90", "910"]]);
  });

  it("virada do mês: o que venceu depois do saldo e antes de hoje ainda conta; o que o saldo cobre, não", () => {
    const r = run({
      on: "2099-02-02", balances: [{ account: "Conta XP", asOf: "2099-01-28", amount: "1000" }],
      expected: [exp(aluguel, "2099-01", "400"), exp(energia, "2099-01", "90"), exp(mercado, "2099-01", "300")],
      due: [{ categoryId: aluguel, day: 30, account: null }, { categoryId: energia, day: 10, account: null }],
    });
    expect(brief(r)).toEqual([["2099-01-30", aluguel, "-400", "600"]]);
    expect([r.undated, r.unconfirmed]).toEqual([[], []]);
  });

  it("uma conta negativa com a soma positiva: diz qual e quanto transferir", () => {
    const balances = [{ account: "Conta XP", asOf: "2099-01-04", amount: "100" }, { account: "Conta Inter", asOf: "2099-01-04", amount: "900" }];
    const r = run({ balances, invoices: [{ account: "Conta XP", name: "Fatura", dueDate: "2099-01-10", amount: "300" }] });
    expect(r.short).toBeNull();
    expect(r.transfers).toEqual([{ account: "Conta XP", date: "2099-01-10", missing: "200" }]);
  });

  it("sem saldo nenhum: lista sem saldo e sem aviso; reembolso esperado não vira dinheiro certo", () => {
    const r = run({ balances: [], expected: [exp(aluguel, "2099-01", "400"), exp(energia, "2099-01", "-50")], due: [{ categoryId: aluguel, day: 10, account: null }, { categoryId: energia, day: 9, account: null }] });
    expect(brief(r)).toEqual([["2099-01-10", aluguel, "-400", null]]);
    expect(r.undated).toMatchObject([{ categoryId: energia, amount: "50" }]);
    expect([r.short, r.lowest, r.transfers]).toEqual([null, null, []]);
  });
});
