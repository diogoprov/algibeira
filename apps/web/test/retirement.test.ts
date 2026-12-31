import { ACCOUNT_CATEGORIES, CATEGORIES, type RetirementPlan } from "@finapp/core";
import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import type { BudgetResponse } from "../src/grid";
import { lifeView } from "../src/lifeCycle";
import type { AccountReturn, MonthRates } from "../src/netWorth";
import { objectivesView, outsideReserve } from "../src/objectives";
import { ageText, type Measured, measured, retirementView } from "../src/retirement";

// ⚠️ DADOS FICTÍCIOS (anos 2098 e 2099), com contas que dá para conferir à mão.
const account = (kind: string, name: string) => ({ ...ACCOUNT_CATEGORIES[0]!, id: `${kind}/${name}`, kind: kind as "investContribution", name });
const cell = (month: number, categoryId: string, amount: string, status: "projected" | "realized" = "realized") => ({ month, categoryId, amount, currency: "BRL" as const, provenance: "import", status });
const energia = CATEGORIES.find((c) => c.name === "Energia")!.id;
const year = (y: number, cells: BudgetResponse["cells"]): BudgetResponse => ({ year: y, categories: [...CATEGORIES, account("investContribution", "A"), account("investContribution", "B")], plan: [], cells });
const ret = (name: string, from: number, percents: string[], locked = false): AccountReturn => ({
  account: name, from: "", to: "", percent: "", cdi: null, ofCdi: null, goal: null, locked, byShare: false,
  months: percents.map((percent, i) => ({ month: `2099-${String(from + i).padStart(2, "0")}`, percent })),
});
const ipca = (percent: string): MonthRates[] => Array.from({ length: 12 }, (_, i) => ({ month: `2099-${String(i + 1).padStart(2, "0")}`, cdi: null, ipca: percent, usd: null }));

it("aplicação medida: o que entrou menos o que saiu, pelos meses fechados do último ano", () => {
  const before = year(2098, [cell(1, "investContribution/A", "9999"), cell(5, energia, "1"), cell(5, "investContribution/A", "600")]);
  const now = year(2099, [cell(1, "investContribution/A", "1000"), cell(2, "investContribution/A", "-300"), cell(2, "investContribution/B", "500"), cell(3, energia, "10"), cell(4, "investContribution/A", "777", "projected"), cell(5, "investContribution/A", "9999")]);
  // 600 (mai/98) + 1.000 + (−300 + 500) + 0 em quatro meses; maio/2099 está aberto, abril só tem previsão e jan/98 ficou fora dos 12 meses.
  expect(measured([before, now], [], [], [], [], "2099-05-10").monthly).toEqual({ amount: new Decimal(450), months: 4 });
  expect(measured([before, now], [], [], [], ["B"], "2099-05-10").monthly!.amount.toString()).toBe("325");
  expect(measured([year(2099, [])], [], [], [], [], "2099-05-10")).toEqual({ monthly: null, rate: null });
});

it("rendimento medido: sem inflação, sem imposto, pesado pelo saldo", () => {
  const invested = [{ name: "A", amount: "300" }, { name: "B", amount: "100" }, { name: "Sem taxa", amount: "900" }];
  const twelve = (total: string) => [...Array.from({ length: 11 }, () => "0.00"), total]; // acumulado no ano
  const returns = [ret("A", 1, twelve("20.00")), ret("B", 1, twelve("0.00"), true)];
  // A: 20% − 15% de imposto = 17%; B: 0%, mesmo sem resgate agora. Sem inflação: (300 × 17 + 100 × 0) ÷ 400 = 12,75.
  const r = measured([], returns, ipca("0.00"), invested, [], "2100-01-10").rate!;
  expect([r.percent.toString(), r.months, r.accounts]).toEqual(["12.75", 12, ["A", "B"]]);
  // Inflação de 1% ao mês = 12,68% no ano: 1,17 ÷ 1,126825 = 1,0383.
  expect(measured([], returns, ipca("1.00"), invested, ["B"], "2100-01-10").rate!.percent.toFixed(2)).toBe("3.83");
  expect(measured([], returns, [], invested, [], "2100-01-10").rate).toBeNull(); // falta o IPCA
  // Perda não ganha desconto de imposto.
  expect(measured([], [ret("A", 1, twelve("-10.00"))], ipca("0.00"), invested, [], "2100-01-10").rate!.percent.toString()).toBe("-10");
});

const plan: RetirementPlan = { birth: "2059-01", state: null, stopAge: 41, untilAge: 42, monthly: "100", spending: null, income: null, pension: null, pensionAge: null, rates: ["0", "3", null], excluded: ["Fora"], changes: [], objectives: [] };
const none: Measured = { monthly: null, rate: null };
const invested = [{ name: "A", amount: "1000" }, { name: "Fora", amount: "5000" }];
const spending = { total: new Decimal(100), fixed: new Decimal(1), months: ["2098-12"] };
const ok = (p: Partial<RetirementPlan>, known = none, on = "2099-01-10") => {
  const v = retirementView({ ...plan, ...p }, known, invested, spending, on);
  if (v.status !== "ok") throw new Error(JSON.stringify(v));
  return v;
};

it("faz a conta com as idades e só com as contas marcadas", () => {
  const v = ok({});
  expect([v.balance.toString(), v.age, v.start, v.scenarios.map((s) => s.name)]).toEqual(["1000", 480, 492, ["Baixo", "Médio"]]);
  // Rendimento 0: 1.000 + 12 × 100 = 2.200, em 12 meses. No mês t faltam 100 × (24 − t), e há 1.000 + 100t: t = 7.
  expect([v.scenarios[0]!.wealth.toString(), v.scenarios[0]!.spend.toFixed(2), v.scenarios[0]!.ageSpend, v.scenarios[0]!.ageKeep]).toEqual(["2200", "183.33", 487, null]);
  expect(ok({ stopAge: 30 }).start).toBe(480); // já passou da idade de parar: conta a partir de hoje
  expect(ok({ pension: "100", pensionAge: 41 }).scenarios[0]).toMatchObject({ ageSpend: 481, ageKeep: 492 }); // faltam 100 × (12 − t)
});

it("campo vazio usa o medido; o digitado vale mais", () => {
  const known: Measured = { monthly: { amount: new Decimal(50), months: 3 }, rate: { percent: new Decimal("4.5"), months: 6, accounts: ["A"] } };
  const v = ok({ monthly: null, rates: [null, null, "6"] }, known);
  expect([v.monthly.toString(), v.scenarios.map((s) => s.percent.toString())]).toEqual(["50", ["0", "4.5", "6"]]);
  expect(ok({ monthly: "0", rates: [null, "2", null] }, known)).toMatchObject({ scenarios: [{ name: "Baixo" }, { name: "Médio", percent: new Decimal(2) }] });
  expect(retirementView({ ...plan, monthly: null, rates: [null, null, null], birth: null }, none, invested, spending, "2099-01-10")).toEqual({ status: "missing", fields: ["o nascimento", "a aplicação por mês", "o rendimento médio"] });
  // Resgatou mais do que aplicou ou perdeu da inflação: não vira aplicação nem rendimento negativo.
  const loss: Measured = { monthly: { amount: new Decimal(-5), months: 3 }, rate: { percent: new Decimal(-1), months: 6, accounts: ["A"] } };
  expect(retirementView({ ...plan, monthly: null, rates: [null, null, null] }, loss, invested, spending, "2099-01-10")).toMatchObject({ fields: ["a aplicação por mês", "o rendimento médio"] });
  expect(retirementView({ ...plan, rates: ["5", null, null] }, known, invested, spending, "2099-01-10")).toMatchObject({ message: "Ponha os rendimentos do menor para o maior." });
});

it("explica o que impede a conta", () => {
  const problem = (p: Partial<RetirementPlan>, on = "2099-01-10") => retirementView({ ...plan, ...p }, none, invested, spending, on);
  expect(problem({ untilAge: 41 })).toMatchObject({ status: "problem", message: expect.stringContaining("maior que a de parar") });
  expect(problem({}, "2101-01-10")).toMatchObject({ message: expect.stringContaining("maior que a de hoje") });
  expect(problem({ birth: "2099-02" })).toMatchObject({ status: "problem" });
  expect(retirementView(plan, none, invested, null, "2099-01-10")).toMatchObject({ scenarios: [{ ageSpend: null }, {}] }); // sem despesa para comparar
});

it("idade por extenso", () => expect([600, 601, 611].map(ageText)).toEqual(["50 anos", "50 anos e 1 mês", "50 anos e 11 meses"]));

describe("ciclo financeiro de vida", () => {
  const life = (p: Partial<RetirementPlan>) => lifeView({ ...plan, ...p }, ok(p), spending, "2099-01-10");
  const good = (p: Partial<RetirementPlan>) => {
    const v = life(p);
    if (v.status !== "ok") throw new Error(v.message);
    return v;
  };
  it("sem mudança, chega ao parar com o patrimônio da calculadora de retirada", () => {
    const v = good({ rates: ["0", "3", null] });
    expect(v.work.toString()).toBe("200"); // despesa 100 + aplicação 100
    for (const [i, s] of v.scenarios.entries()) expect(s.points.find((p) => p.months === 492)!.wealth.toFixed(6)).toBe(ok({}).scenarios[i]!.wealth.toFixed(6));
    // Rendimento 0: 1.000, 2.200 ao parar e 2.200 − 1.200 = 1.000 no fim. Teoria: (1.000 + 2.400) ÷ 24.
    const low = v.scenarios[0]!;
    expect(low.points.map((p) => [p.months, String(p.income), String(p.expense), String(p.wealth)])).toEqual([[480, "200", "100", "1000"], [492, "0", "100", "2200"], [504, "0", "100", "1000"]]);
    expect([low.out, low.left.toString(), low.expense.toFixed(4), low.debt]).toEqual([null, "1000", "141.6667", false]);
  });
  it("as mudanças contam a partir do seu mês, e a que já passou não conta", () => {
    const changes = [
      { name: "Antiga", from: "2098-12", kind: "expense" as const, amount: "-50.00" }, { name: "Filho", from: "2100-01", kind: "expense" as const, amount: "150.00" },
      { name: "Obra", from: "2099-01", kind: "once" as const, amount: "-900.00" },
    ];
    const low = good({ changes }).scenarios[0]!; // 1.000 − 900 + 12 × 100 = 1.300; 250 por mês: paga 5 meses
    expect([low.out, low.left.toString(), low.points[1]!.wealth.toString()]).toEqual([492 + 5, "0", "1300"]);
  });
  it("um objetivo tira o custo inteiro no mês dele", () => {
    const objectives = [{ name: "Viagem", reason: "", by: "2099-04", cost: "300.00", saved: "200.00" }, { name: "Antigo", reason: "", by: "2098-12", cost: "999.00", saved: "0" }];
    expect(good({ objectives }).scenarios[0]!.left.toString()).toBe("700"); // 1.000 sem ele
  });
  it("começa hoje e segue pelos aniversários", () => {
    expect(lifeView(plan, ok({}, none, "2099-07-10"), spending, "2099-07-10")).toMatchObject({ scenarios: [{ points: [{ months: 486 }, { months: 492 }, { months: 504 }] }, {}] });
  });
  it("explica a despesa ou a renda abaixo de zero", () => {
    expect(life({ changes: [{ name: "A", from: "2099-05", kind: "expense", amount: "-101" }] })).toMatchObject({ message: expect.stringContaining("despesa abaixo de zero") });
    expect(life({ changes: [{ name: "A", from: "2099-05", kind: "work", amount: "-201" }] })).toMatchObject({ message: expect.stringContaining("renda abaixo de zero") });
  });
});

describe("objetivos", () => {
  const item = (name: string, by: string, cost: string, saved = "0") => ({ name, reason: "", by, cost, saved });
  it("quanto falta e quanto guardar por mês em cada cenário; o que já passou não soma", () => {
    const v = objectivesView({ ...plan, rates: [null, null, null], objectives: [item("Antigo", "2098-12", "50", "10"), item("Agora", "2099-01", "100"), item("Viagem", "2099-07", "1000", "400"), item("Obra", "2099-04", "100", "150"), item("Curso", "2099-04", "10")] }, none, "2099-01-10");
    expect([v.names, v.saved.toString(), v.total.map(String)]).toEqual([["Baixo"], "550", ["103.34"]]); // 100,00 + 3,34, com o centavo para cima
    expect(v.rows.map((r) => [r.past, r.missing.toString(), r.perMonth.map((p) => p?.toFixed(2) ?? null)])).toEqual([[true, "40", []], [false, "100", [null]], [false, "600", ["100.00"]], [false, "0", ["0.00"]], [false, "10", ["3.33"]]]);
  });
  it("usa o rendimento medido, e ignora o que está escrito errado", () => {
    const known: Measured = { monthly: null, rate: { percent: new Decimal(5), months: 6, accounts: ["A"] } };
    expect(objectivesView({ ...plan, rates: [null, "abc", null] }, known, "2099-01-10").names).toEqual(["Baixo", "Médio"]);
  });
  it("fora da reserva: tudo menos o que foi marcado nela", () => {
    const options = [{ account: "Banco", asset: null, value: new Decimal(100) }, { account: "A", asset: "CDB", value: new Decimal(700) }, { account: "A", asset: "Fundo", value: new Decimal(50) }];
    expect(outsideReserve(options, { months: 6, sources: [{ account: "A", asset: "CDB" }] }).toString()).toBe("150");
  });
});
