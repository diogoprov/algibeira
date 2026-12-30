import { Decimal } from "decimal.js";
import { expect, it } from "vitest";
import { independence, type RetirementPlan, retirementProblem, withdrawal } from "../src/retirement.js";

// ⚠️ DADOS FICTÍCIOS, com contas que dá para conferir à mão.
const D = (v: string | number) => new Decimal(v);
const ONE = D("1.01").pow(12).minus(1).times(100); // 1% ao mês
const brief = (w: ReturnType<typeof withdrawal>) => [w.wealth, w.keep, w.spend].map((v) => v.toFixed(2));

it("retirada com 1% ao mês, conferida pela tabela de juros", () => {
  // 1.000 × 1,126825 + 100 × 12,682503 = 2.395,08; 1% disso; e 2.395,08 × 0,0888488 por 12 meses
  expect(brief(withdrawal({ balance: D(1000), monthly: D(100), percent: ONE, stop: 12, until: 24 }))).toEqual(["2395.08", "23.95", "212.80"]);
});

it("rendimento anual, rendimento zero e quem já parou", () => {
  expect(withdrawal({ balance: D(1000), monthly: D(0), percent: D(10), stop: 24, until: 36 }).wealth.toFixed(6)).toBe("1210.000000");
  expect(brief(withdrawal({ balance: D(1000), monthly: D(100), percent: D(0), stop: 12, until: 34 }))).toEqual(["2200.00", "0.00", "100.00"]);
  expect(brief(withdrawal({ balance: D(1000), monthly: D(999), percent: ONE, stop: 0, until: 1 }))).toEqual(["1000.00", "10.00", "1010.00"]);
});

it("retirar o valor calculado zera o dinheiro no último mês, e retirar só o rendimento o mantém", () => {
  const { wealth, keep, spend } = withdrawal({ balance: D(50000), monthly: D(700), percent: D("4.5"), stop: 100, until: 400 });
  const after = (out: Decimal) => Array.from({ length: 300 }).reduce<Decimal>((w) => w.times(D("1.045").pow(D(1).div(12))).minus(out), wealth);
  expect(after(spend).abs().lt("0.000001")).toBe(true);
  expect(after(keep).minus(wealth).abs().lt("0.000001")).toBe(true);
});

const base = { balance: D(1000), monthly: D(100), percent: D(0), until: 24, spending: D(100), pension: D(0), pensionFrom: 0 };
it("viver de renda: sem rendimento, o dinheiro precisa durar até o fim", () => {
  // No mês t há 1.000 + 100t, e faltam 100 × (24 − t): empata em t = 7.
  expect(independence(base)).toEqual({ keep: null, spend: 7 });
  expect(independence({ ...base, monthly: D(0), spending: D(1000) })).toEqual({ keep: null, spend: 23 });
  expect(independence({ ...base, balance: D(0), monthly: D(0) })).toEqual({ keep: null, spend: null });
});

it("viver de renda: a aposentadoria só conta depois que começa", () => {
  // De t = 12 em diante a aposentadoria paga tudo: faltam 100 × (12 − t), e há 1.000 + 100t.
  expect(independence({ ...base, pension: D(150), pensionFrom: 12 })).toEqual({ keep: 12, spend: 1 });
  // Paga metade: 100 × (12 − t) + 50 × 12 ≤ 1.000 + 100t → t = 4.
  expect(independence({ ...base, pension: D(50), pensionFrom: 12 })).toEqual({ keep: null, spend: 4 });
});

it("viver de renda mantendo o patrimônio: quando 1% do que há paga a despesa", () => {
  // Precisa de 10.000; com 9.000 e 100 por mês: 9.190, 9.381,90, 9.575,72, 9.771,48, 9.969,19 e 10.168,88 no sexto mês.
  expect(independence({ ...base, balance: D(9000), percent: ONE, until: 600 }).keep).toBe(6);
  expect(independence({ ...base, balance: D(10001), percent: ONE, until: 600 })).toMatchObject({ keep: 0, spend: 0 });
});

it("explica o que não dá para usar no plano; campo por preencher não é erro", () => {
  const plan: RetirementPlan = { birth: "1986-12", state: null, stopAge: 60, untilAge: 90, monthly: "500.00", spending: null, pension: "1000", pensionAge: 65, rates: ["0", null, "4.5"], excluded: ["Conta F"], changes: [] };
  const bad: [Partial<RetirementPlan>, string][] = [
    [{ birth: "1986-13" }, "Nascimento"], [{ birth: "12/1986" }, "Nascimento"], [{ state: "XX" }, "estado da lista"],
    [{ changes: [{ name: " ", from: "2099-01", kind: "once", amount: "1" }] }, "Dê um nome"], [{ changes: [{ name: "A", from: "2099-13", kind: "once", amount: "1" }] }, "A: use mês e ano"],
    [{ changes: [{ name: "A", from: "2099-01", kind: "x" as "once", amount: "1" }] }, "A: escolha o que muda"], [{ changes: [{ name: "A", from: "2099-01", kind: "once", amount: "0.00" }] }, "A: use um valor"],
    [{ changes: [{ name: "A", from: "2099-01", kind: "other", amount: "-1" }] }, "A: use um valor"], [{ state: "toString" }, "estado da lista"], [{ stopAge: 17 }, "18 a 110"], [{ untilAge: 90.5 }, "18 a 110"], [{ untilAge: 60 }, "maior que a de parar"],
    [{ monthly: "-1" }, "1.234,00"], [{ pension: "abc" }, "1.234,00"], [{ pension: null }, "os dois vazios"], [{ pensionAge: null }, "os dois vazios"],
    [{ rates: ["1", "2"] }, "0 a 20"], [{ rates: ["1", "2", "20.01"] }, "0 a 20"], [{ rates: ["-1", null, null] }, "0 a 20"], [{ rates: ["3", null, "3"] }, "do menor para o maior"], [{ rates: ["9", "10", "2"] }, "do menor para o maior"],
    [{ excluded: [""] }, "Confira"], [{ excluded: ["A", "A"] }, "Confira"],
  ];
  for (const [change, message] of bad) expect(retirementProblem({ ...plan, ...change })).toContain(message);
  expect(retirementProblem(plan)).toBeNull();
  expect(retirementProblem({ ...plan, rates: ["9", "10", null] })).toBeNull(); // compara como número, não como texto
  expect(retirementProblem({ birth: null, state: null, stopAge: null, untilAge: null, monthly: null, spending: null, pension: null, pensionAge: null, rates: [null, null, null], excluded: [], changes: [] })).toBeNull();
});
