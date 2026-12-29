import { describe, expect, it } from "vitest";
import type { BudgetCell } from "../src/budget.js";
import { findCategory } from "../src/categories.js";
import { money } from "../src/money.js";
import { parseRules, project, type RecurringRule, projectionYears } from "../src/projection.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const salary = findCategory("income", "Salário").id;
const food = findCategory("expense", "Supermercado").id;
const school = findCategory("expense", "Escola/Faculdade").id;
const cell = (month: number, categoryId: string, amount: string): BudgetCell => ({
  year: 2099, month, categoryId, amount: money(amount, "BRL"), provenance: "import", status: "projected",
});
const rule = (categoryId: string, amount: string, over: Partial<RecurringRule> = {}): RecurringRule => ({
  categoryId, amount, from: "2099-01", to: "2099-12", variable: false, adjusts: false, ...over,
});
const rules = [rule(salary, "100.00"), rule(food, "40.00", { variable: true }), rule(school, "20.00", { from: "2099-03" })];
const run = (cells: BudgetCell[], scenario?: Parameters<typeof project>[5]) => project(cells, rules, "2099-02", "2099-01", "2099-03", scenario);

describe("project", () => {
  it("mês fechado reproduz a grade; os demais usam as regras; a sobra acumula", () => {
    const m = run([cell(1, salary, "90"), cell(1, food, "10")]);
    expect(m.map((x) => [x.closed, x.income, x.expense, x.surplus, x.accumulated])).toEqual([
      [true, "90.00", "10.00", "80.00", "80.00"],
      [false, "100.00", "40.00", "60.00", "140.00"],
      [false, "100.00", "60.00", "40.00", "180.00"],
    ]);
  });
  it("receita conhecida vence a regra; na despesa vale a maior", () => {
    const m = run([cell(2, salary, "70"), cell(2, food, "5"), cell(3, food, "55")]);
    expect(m.slice(1).map((x) => [x.income, x.expense])).toEqual([["70.00", "40.00"], ["100.00", "75.00"]]);
  });
  it("valor digitado vence a regra, mesmo menor", () => {
    const m = run([{ ...cell(2, food, "5"), provenance: "manual" }, { ...cell(3, school, "0"), provenance: "manual" }]);
    expect(m.slice(1).map((x) => x.expense)).toEqual(["5.00", "40.00"]);
  });
  it("duas regras da mesma categoria no mesmo mês somam", () => {
    const m = project([], [rule(salary, "1.00"), rule(salary, "2.00")], "2099-01", "2099-01", "2099-01");
    expect(m[0]!.income).toBe("3.00");
  });
  it("inflação corrige só as regras marcadas, mês a mês, e acumula entre anos", () => {
    const list = [rule(food, "100.00", { adjusts: true, to: "2100-12" }), rule(school, "20.00", { to: "2100-12" })];
    const m = project([], list, "2099-01", "2099-01", "2100-12", undefined, { "2099": "10", "2100": "5" });
    expect([m[0]!, m[11]!, m[23]!].map((x) => x.expense)).toEqual(["120.80", "130.00", "135.50"]); // 1,1^(1/12) = 1,00797
  });
  it("a inflação conta do mês em que o valor foi informado", () => {
    const at = (priceBase: string, month: string) => project([], [rule(food, "100.00", { adjusts: true, to: "2101-12", priceBase })], "2099-01", month, month, undefined, { "2099": "10", "2100": "5" })[0]!.expense;
    expect(at("2098-12", "2099-12")).toBe("110.00"); // igual a não ter mês de base
    expect(at("2099-12", "2100-12")).toBe("105.00"); // sem repetir a inflação de 2099
    expect(at("2099-06", "2099-06")).toBe("100.00");
    expect(at("2099-06", "2099-12")).toBe("104.88"); // √1,1
  });
  it("projeta o ano corrente e o seguinte; em dezembro, os dois próximos", () => {
    expect(["2099-01", "2099-11", "2099-12"].map(projectionYears)).toEqual([[2099, 2100], [2099, 2100], [2100, 2101]]);
  });
  it("cada mês traz o valor por categoria, em centavos, e eles somam o total", () => {
    const list = [rule(food, "10.00", { adjusts: true }), rule(school, "10.00", { adjusts: true })];
    const m = project([], list, "2099-01", "2099-01", "2099-01", undefined, { "2099": "10" })[0]!;
    expect(m.amounts).toEqual({ [food]: "10.08", [school]: "10.08" });
    expect(m.expense).toBe("20.16");
  });
  it("cenário corta só o gasto variável e soma a renda extra no período", () => {
    const m = run([], { cut: { percent: "25", from: "2099-03" }, extra: { amount: "7", from: "2099-01", to: "2099-02" } });
    expect(m.map((x) => [x.income, x.expense])).toEqual([["0.00", "0.00"], ["107.00", "40.00"], ["100.00", "50.00"]]);
  });
});

describe("project com itens cortados", () => {
  const end = (drops: { categoryId: string; amount: string; from: string }[], cells: BudgetCell[] = []) =>
    Number(run(cells, { cut: null, extra: null, drops }).at(-1)!.accumulated);
  const base = end([]);
  it("sem corte reproduz a base; cortes somam a diferença entre as projeções", () => {
    expect(run([], { cut: null, extra: null, drops: [] })).toEqual(run([]));
    const [a, b] = [{ categoryId: food, amount: "15", from: "2099-02" }, { categoryId: school, amount: "5", from: "2099-02" }];
    expect(end([a]) - base).toBe(30);
    expect(end([a, b]) - base).toBe(35); // escola só tem valor em março
  });
  it("não passa do valor esperado e soma cortes da mesma categoria", () => {
    expect(end([{ categoryId: food, amount: "999", from: "2099-03" }]) - base).toBe(40);
    expect(end([{ categoryId: food, amount: "10", from: "2099-03" }, { categoryId: food, amount: "5", from: "2099-03" }]) - base).toBe(15);
  });
  it("valor digitado e já lançado não mudam", () => {
    const manual: BudgetCell = { ...cell(3, food, "40"), provenance: "manual" };
    const drop = [{ categoryId: food, amount: "10", from: "2099-03" }];
    expect(end(drop, [manual])).toBe(end([], [manual]));
    expect(end(drop, [cell(3, food, "40")])).toBe(base);
  });
});

describe("parseRules", () => {
  it("lê regras válidas e recusa categoria, período e valor errados", () => {
    expect(parseRules(JSON.stringify(rules))).toEqual(rules);
    for (const bad of [{ categoryId: "x" }, { from: "2099-13" }, { to: "2098-01" }, { amount: "10" }, { variable: true }, { adjusts: undefined }]) {
      expect(() => parseRules(JSON.stringify([{ ...rules[0], ...bad }]))).toThrow("regra 1");
    }
  });
});
