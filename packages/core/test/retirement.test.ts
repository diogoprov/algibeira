import { Decimal } from "decimal.js";
import { expect, it } from "vitest";
import { contribution, independence, requiredSavings, type RetirementPlan, retirementProblem, withdrawal } from "../src/retirement.js";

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

const save = (v: ReturnType<typeof requiredSavings>) => [v.until?.toFixed(2) ?? null, v.forever?.toFixed(2) ?? null];
const want = { balance: D(1000), percent: D(0), stop: 10, until: 30, income: D(100), pension: D(0), pensionFrom: 0 };
it("quanto guardar: sem rendimento, é o que falta dividido pelos meses", () => {
  expect(save(requiredSavings(want))).toEqual(["100.00", null]); // (20 × 100 − 1.000) ÷ 10; sem rendimento, um dia acaba
  // Aposentadoria de 60 a partir do 15º mês: 5 × 100 + 15 × 40 = 1.100. Se ela paga tudo, bastam os 5 meses: 500.
  expect(save(requiredSavings({ ...want, pension: D(60), pensionFrom: 15 }))).toEqual(["10.00", null]);
  expect(save(requiredSavings({ ...want, balance: D(0), pension: D(150), pensionFrom: 15 }))).toEqual(["50.00", "50.00"]);
  expect(save(requiredSavings({ ...want, pension: D(150), pensionFrom: 99 }))[0]).toBe("100.00"); // começa depois do fim
});
it("quanto guardar: com 1% ao mês, conferido pela tabela de juros", () => {
  // Nunca acabar: 100 ÷ 1% = 10.000. 12 meses: (10.000 − 1.126,83) ÷ 12,682503 = 699,64.
  // Durar 12 meses: 100 × 11,255077 = 1.125,51, menos que os 1.126,83 que já haverá.
  expect(save(requiredSavings({ ...want, percent: ONE, stop: 12, until: 24 }))).toEqual(["0.00", "699.64"]);
});
it("quanto guardar: quem já parou só pode contar com o que tem", () => {
  expect(save(requiredSavings({ ...want, stop: 0 }))).toEqual([null, null]);
  expect(save(requiredSavings({ ...want, stop: 0, balance: D(3000) }))).toEqual(["0.00", null]);
});
it("quanto guardar é o inverso da retirada e da idade de viver de renda", () => {
  const input = { balance: D(20000), percent: D("4.5"), stop: 200, until: 560 };
  const { until, forever } = requiredSavings({ ...input, income: D(3000), pension: D(0), pensionFrom: 0 });
  expect(withdrawal({ ...input, monthly: until! }).spend.toFixed(6)).toBe("3000.000000");
  expect(withdrawal({ ...input, monthly: forever! }).keep.toFixed(6)).toBe("3000.000000");
  const late = { income: D(3000), pension: D(1200), pensionFrom: 260 };
  const monthly = requiredSavings({ ...input, ...late }).until!;
  const reach = (extra: string) => independence({ ...input, monthly: monthly.plus(extra), spending: late.income, pension: late.pension, pensionFrom: 260 }).spend!;
  expect([reach("0.01") <= 200, reach("-1") > 200]).toEqual([true, true]);
});

it("objetivo: quanto aplicar por mês até a data", () => {
  const save = (goal: number, balance: number, percent: Decimal, months: number) => contribution({ goal: D(goal), balance: D(balance), percent, months })?.toFixed(2) ?? null;
  expect(save(12000, 3000, D(0), 18)).toBe("500.00");
  expect(save(2395.08, 1000, ONE, 12)).toBe("100.00"); // a mesma tabela de juros da retirada
  expect([save(1000, 1000, D(0), 10), save(1100, 1000, ONE, 12), save(1000, 1000, D(0), 0), save(1001, 1000, D(0), 0)]).toEqual(["0.00", "0.00", "0.00", null]);
});

it("explica o que não dá para usar no plano; campo por preencher não é erro", () => {
  const plan: RetirementPlan = { birth: "1986-12", state: null, stopAge: 60, untilAge: 90, monthly: "500.00", spending: null, income: null, pension: "1000", pensionAge: 65, rates: ["0", null, "4.5"], excluded: ["Conta F"], changes: [], objectives: [] };
  const bad: [Partial<RetirementPlan>, string][] = [
    [{ birth: "1986-13" }, "Nascimento"], [{ birth: "12/1986" }, "Nascimento"], [{ state: "XX" }, "estado da lista"],
    [{ changes: [{ name: " ", from: "2099-01", kind: "once", amount: "1" }] }, "Dê um nome"], [{ changes: [{ name: "A", from: "2099-13", kind: "once", amount: "1" }] }, "A: use mês e ano"],
    [{ changes: [{ name: "A", from: "2099-01", kind: "x" as "once", amount: "1" }] }, "A: escolha o que muda"], [{ changes: [{ name: "A", from: "2099-01", kind: "once", amount: "0.00" }] }, "A: use um valor"],
    [{ changes: [{ name: "A", from: "2099-01", kind: "other", amount: "-1" }] }, "A: use um valor"], [{ state: "toString" }, "estado da lista"], [{ stopAge: 17 }, "18 a 110"], [{ untilAge: 90.5 }, "18 a 110"], [{ untilAge: 60 }, "maior que a de parar"],
    [{ monthly: "-1" }, "1.234,00"], [{ income: "1,5" }, "1.234,00"], [{ pension: "abc" }, "1.234,00"], [{ pension: null }, "os dois vazios"], [{ pensionAge: null }, "os dois vazios"],
    ...([[{ name: " " }, "Dê um nome"], [{ name: "x".repeat(61) }, "Dê um nome"], [{ reason: "x".repeat(201) }, "A: escreva o motivo"], [{ by: "2099-13" }, "A: use mês e ano"], [{ cost: "0.00" }, "A: use um valor"], [{ cost: "?" }, "A: use um valor"], [{ saved: "-1" }, "A: use um valor"]] as const)
      .map(([o, message]): [Partial<RetirementPlan>, string] => [{ objectives: [{ name: "A", reason: "", by: "2099-01", cost: "1.00", saved: "0", ...o }] }, message]),
    [{ rates: ["1", "2"] }, "0 a 20"], [{ rates: ["1", "2", "20.01"] }, "0 a 20"], [{ rates: ["-1", null, null] }, "0 a 20"], [{ rates: ["3", null, "3"] }, "do menor para o maior"], [{ rates: ["9", "10", "2"] }, "do menor para o maior"],
    [{ excluded: [""] }, "Confira"], [{ excluded: ["A", "A"] }, "Confira"],
  ];
  for (const [change, message] of bad) expect(retirementProblem({ ...plan, ...change })).toContain(message);
  expect(retirementProblem(plan)).toBeNull();
  expect(retirementProblem({ ...plan, rates: ["9", "10", null] })).toBeNull(); // compara como número, não como texto
  expect(retirementProblem({ birth: null, state: null, stopAge: null, untilAge: null, monthly: null, spending: null, income: null, pension: null, pensionAge: null, rates: [null, null, null], excluded: [], changes: [], objectives: [] })).toBeNull();
});
