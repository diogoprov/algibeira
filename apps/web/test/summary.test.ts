import { ACCOUNT_CATEGORIES, CATEGORIES } from "@finapp/core";
import { describe, expect, it } from "vitest";
import type { BudgetResponse } from "../src/grid";
import {
  allProjected,
  defaultMonth,
  expenseAlerts,
  groupDetail,
  lastBalanceMonth,
  monthResult,
  monthStatement,
  monthSummaries,
  parts,
  yearSummary,
} from "../src/summary";

// ⚠️ DADOS FICTÍCIOS (ano 2099): só a forma da resposta do servidor.
const id = (kind: string, name: string) => [...CATEGORIES, ...ACCOUNT_CATEGORIES].find((c) => c.kind === kind && c.name === name)!.id;
const cell = (
  month: number,
  kind: string,
  name: string,
  amount: string,
  status: "projected" | "realized" = "realized",
  currency: "BRL" | "USD" = "BRL",
) => ({ month, categoryId: id(kind, name), amount, currency, provenance: "import", status });
const data: BudgetResponse = {
  year: 2099,
  categories: [...CATEGORIES, ...ACCOUNT_CATEGORIES],
  cells: [
    cell(1, "income", "Salário", "0.1"),
    cell(1, "income", "Auxílio alimentação", "0.2"),
    cell(1, "expense", "Energia", "0.05"),
    cell(1, "expense", "Água", "0.05"),
    cell(1, "expense", "Combustível", "0.2"),
    cell(1, "investBalance", "XP", "100"),
    cell(1, "investBalance", "Inter", "50"),
    cell(2, "expense", "Energia", "0"),
    cell(3, "income", "Salário", "1", "projected"),
    cell(3, "expense", "Energia", "1"),
  ],
  plan: [],
};

describe("monthSummaries", () => {
  const s = monthSummaries(data);

  it("soma em decimal, sem erro de float", () => {
    expect(s[0]!.income.amount).toBe("0.3");
    expect(s[0]!.net.amount).toBe("0");
  });

  it("mês sem célula é NA; zero é valor; saldo do mês precisa das duas pontas", () => {
    expect(s[1]!.income.amount).toBeNull();
    expect(s[1]!.expense.amount).toBe("0");
    expect(s[1]!.net.amount).toBeNull();
    expect(s[3]!.expense.amount).toBeNull();
  });

  it("um valor projetado marca o total como projetado", () => {
    expect([s[2]!.income.projected, s[2]!.expense.projected, s[2]!.net.projected]).toEqual([true, false, true]);
    expect(s[2]!.income.projectedAmount).toBe("1");
    expect(s[0]!.income.projectedAmount).toBe("0");
  });

  it("mês padrão é o último com valor realizado", () => {
    expect(defaultMonth(s)).toBe(3); // março tem despesa realizada
    expect(defaultMonth(monthSummaries({ ...data, cells: [cell(5, "income", "Férias", "1", "projected")] }))).toBe(5);
    // Ano que acabou de começar, só com projeção: abre no primeiro mês, não em dezembro.
    expect(defaultMonth(monthSummaries({ ...data, cells: [1, 12].map((m) => cell(m, "income", "Férias", "1", "projected")) }))).toBe(1);
    expect(defaultMonth(monthSummaries({ ...data, cells: [] }))).toBeNull();
  });

  it("último saldo até o mês escolhido", () => {
    expect(lastBalanceMonth(s, 3)?.month).toBe(1);
    expect(lastBalanceMonth(s, 3)?.balance.amount).toBe("150");
  });
});

describe("parts", () => {
  it("despesa por grupo, maior primeiro", () => {
    expect(parts(data, "expense", "group", 1)).toEqual([
      { name: "Transporte", amount: "0.2" },
      { name: "Habitação", amount: "0.1" },
    ]);
  });

  it("saldo por conta", () => {
    expect(parts(data, "investBalance", "name", 1).map((p) => p.name)).toEqual(["XP", "Inter"]);
  });
});

describe("yearSummary", () => {
  it("usa só meses com receita e despesa realizadas, e só a parte realizada", () => {
    const y = yearSummary(monthSummaries(data));
    // jan: 0.3 − 0.3; mar: receita só projetada → fora; fev: sem receita → fora
    expect(y.months).toEqual([1]);
    expect([y.income, y.expense, y.net, y.savingsRate]).toEqual(["0.3", "0.3", "0", "0.0"]);
  });

  it("mês com parte ainda projetada fica fora até completar", () => {
    const mixed = [
      ...data.cells,
      cell(4, "income", "Salário", "1"),
      cell(4, "income", "Auxílio alimentação", "9", "projected"),
      cell(4, "expense", "Energia", "5"),
    ];
    expect(yearSummary(monthSummaries({ ...data, cells: mixed })).months).toEqual([1]);
  });

  it("sem meses usados: taxa NA", () => {
    expect(yearSummary(monthSummaries({ ...data, cells: [] })).savingsRate).toBeNull();
  });
});

describe("groupDetail", () => {
  it("valor do mês, média e n dos meses com dado", () => {
    const d = groupDetail(data, "Habitação", 2);
    expect(d.find((x) => x.name === "Energia")).toEqual({ name: "Energia", amount: "0", projected: false, mean: "0.35", n: 3 });
    expect(d.find((x) => x.name === "Água")).toEqual({ name: "Água", amount: null, projected: false, mean: "0.05", n: 1 });
  });
});

describe("aplicações no ano e expenseAlerts", () => {
  const more: BudgetResponse = {
    ...data,
    cells: [
      cell(1, "investContribution", "XP", "10"),
      cell(2, "investContribution", "XP", "-4"),
      cell(1, "investContribution", "Inter", "1"),
      ...[1, 2, 3, 4].map((m) => cell(m, "expense", "Energia", "100")),
      cell(5, "expense", "Energia", "100"),
      cell(5, "expense", "Combustível", "400"),
    ],
  };

  it("aporte menos resgate por conta no ano", () => {
    expect(parts(more, "investContribution", "name")).toEqual([
      { name: "XP", amount: "6" },
      { name: "Inter", amount: "1" },
    ]);
  });

  it("alerta o mês acima de 1,5× a mediana e aponta o maior item", () => {
    const a = expenseAlerts(more, monthSummaries(more));
    expect(a).toEqual([{ month: 5, expense: "500", median: "100.00", ratio: "5.0", topItem: { name: "Combustível", amount: "400" } }]);
  });

  it("com menos de 3 meses, nenhum alerta", () => {
    expect(expenseAlerts(data, monthSummaries({ ...data, cells: data.cells.filter((c) => c.month === 1) }))).toEqual([]);
  });
});

describe("correções da revisão", () => {
  it("saldo investido com conta faltando é NA, com a conta que falta", () => {
    const d = { ...data, cells: [cell(1, "investBalance", "XP", "100"), cell(1, "investBalance", "Inter", "50"), cell(2, "investBalance", "XP", "120")] };
    const s = monthSummaries(d);
    expect(s[0]!.balance.amount).toBe("150");
    expect([s[1]!.balance.amount, s[1]!.balanceMissing]).toEqual([null, ["Inter"]]);
    expect(lastBalanceMonth(s, 2)?.month).toBe(1);
  });

  it("mês projetado não entra na mediana nem vira alerta", () => {
    const d = {
      ...data,
      cells: [...[1, 2, 3].map((m) => cell(m, "expense", "Energia", "100")), cell(4, "expense", "Energia", "900", "projected")],
    };
    expect(expenseAlerts(d, monthSummaries(d))).toEqual([]);
  });

  it("média do item usa só realizados", () => {
    const d = { ...data, cells: [cell(1, "expense", "Energia", "10"), cell(2, "expense", "Energia", "90", "projected")] };
    expect(groupDetail(d, "Habitação", 2)[0]).toMatchObject({ amount: "90", projected: true, mean: "10.00", n: 1 });
  });

  it("BRL e USD no mesmo total: erro, nunca soma silenciosa", () => {
    const d = { ...data, cells: [cell(1, "income", "Salário", "1"), cell(1, "income", "Auxílio alimentação", "1", "realized", "USD")] };
    expect(() => monthSummaries(d)).toThrow(/Moedas diferentes/);
  });

  it("allProjected compara como número, não como texto", () => {
    expect(allProjected({ amount: "1.10", projected: true, projectedAmount: "1.1" })).toBe(true);
  });
});

describe("monthStatement", () => {
  const d: BudgetResponse = {
    ...data,
    cells: [
      cell(1, "income", "Salário", "10000"),
      cell(1, "expense", "Energia", "1000"),
      cell(2, "income", "Salário", "10000"),
      cell(2, "expense", "Energia", "2000"),
      cell(2, "expense", "Combustível", "30"),
    ],
    plan: [{ month: 2, categoryId: id("expense", "Energia"), amount: "1500", currency: "BRL" }],
  };
  const st = monthStatement(d, 2);

  it("compara com o mês anterior e destaca só variação relevante (R$ e %)", () => {
    const hab = st.expense.find((l) => l.label === "Habitação")!;
    expect(hab).toMatchObject({ current: "2000", prior: "1000", delta: "1000", deltaPct: "100.0", material: true });
    const transp = st.expense.find((l) => l.label === "Transporte")!;
    expect(transp).toMatchObject({ current: "30", prior: null, delta: null, deltaPct: null, material: false });
  });

  it("orçado congelado vira coluna; grupo sem orçado fica null, não zero", () => {
    expect(st.hasPlan).toBe(true);
    expect(st.expense.find((l) => l.label === "Habitação")).toMatchObject({ plan: "1500", planDelta: "500" });
    expect(st.expense.find((l) => l.label === "Transporte")!.plan).toBeNull();
  });

  it("orçado parcial: o total não ganha Δ orçado (Transporte tem valor e não tem orçado)", () => {
    expect(st.expenseTotal).toMatchObject({ plan: null, planDelta: null });
    expect(st.net).toMatchObject({ plan: null, planDelta: null });
  });

  it("mês anterior projetado é marcado, como o do mês", () => {
    const p = monthStatement({ ...d, cells: [...d.cells, cell(1, "expense", "Gás", "1", "projected")] }, 2);
    expect(p.expense.find((l) => l.label === "Habitação")).toMatchObject({ projected: false, priorProjected: true });
    expect([p.expenseTotal.priorProjected, p.net.priorProjected, p.incomeTotal.priorProjected]).toEqual([true, true, false]);
  });

  it("resultado e taxa de poupança do mês e do anterior", () => {
    expect(st.net).toMatchObject({ current: "7970", prior: "9000", delta: "-1030" });
    expect(st.savingsRate).toEqual({ current: "79.7", prior: "90.0" });
  });

  it("janeiro não tem mês anterior (NA, não zero)", () => {
    const jan = monthStatement(d, 1);
    expect(jan.incomeTotal).toMatchObject({ current: "10000", prior: null, delta: null });
    expect(jan.hasPlan).toBe(false);
  });
});

describe("monthResult", () => {
  const of = (cells: BudgetResponse["cells"]) => monthSummaries({ ...data, cells });
  const month = (m: number, income: string, expense: string, status: "projected" | "realized" = "realized") => [
    cell(m, "income", "Salário", income, status),
    cell(m, "expense", "Energia", expense),
  ];

  it("diz se sobrou ou faltou, contra o mês anterior", () => {
    const s = of([...month(1, "100", "120"), ...month(2, "100", "66.6")]);
    expect(monthResult(s[0]!, undefined)).toEqual({ title: "Faltou no mês", amount: "20", change: null, spent: 120 });
    expect(monthResult(s[1]!, s[0])).toEqual({ title: "Sobrou no mês", amount: "33.4", change: "53.4", spent: 67 });
  });

  it("previsão não é comparada nem dita como fato", () => {
    const s = of([...month(1, "100", "50"), ...month(2, "100", "60", "projected")]);
    expect(monthResult(s[1]!, s[0])).toMatchObject({ title: "Deve sobrar no mês", amount: "40", change: null });
  });

  it("sem receita ou despesa, não inventa sobra; renda zero não tem percentual", () => {
    const s = of([cell(1, "expense", "Energia", "10"), ...month(2, "0", "10")]);
    expect(monthResult(s[0]!, undefined)).toEqual({ title: "Sobra do mês", amount: null, change: null, spent: null });
    expect(monthResult(s[1]!, s[0])).toMatchObject({ title: "Faltou no mês", change: null, spent: null });
  });
});
