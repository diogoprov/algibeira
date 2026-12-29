import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import { ACCOUNT_CATEGORIES, CATEGORIES, type CategoryKind, findCategory } from "@finapp/core";
import { type BudgetResponse, buildGrid } from "../src/grid";
import { annualReport, taxSummary, withExpected } from "../src/annualReport";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
type Entry = [CategoryKind, string, number, string, ("projected" | "realized")?];
const make = (entries: Entry[]): BudgetResponse => ({
  year: 2099, categories: [...CATEGORIES, ...ACCOUNT_CATEGORIES], plan: [],
  cells: entries.map(([kind, name, month, amount, status = "realized"]) => ({
    month, categoryId: findCategory(kind, name).id, amount, currency: "BRL", provenance: "import", status,
  })),
});
const data = make([
  ["income", "Salário", 1, "100.10"], ["income", "Salário", 2, "100"], ["income", "Salário", 3, "10"],
  ["income", "Salário", 4, "100", "projected"], ["income", "Empréstimos recebidos", 1, "50"],
  ["expense", "Médicos/Terapeutas", 1, "30"], ["expense", "Médicos/Terapeutas", 2, "-5"], ["expense", "Medicamentos", 1, "7"],
  ["expense", "Dentista", 2, "20"], ["expense", "Entrada do carro", 3, "40"], ["expense", "Financiamento do carro", 4, "3"],
  ["expense", "Escola/Faculdade", 4, "9.99"],
]);

describe("annualReport", () => {
  const r = annualReport(data);
  it("fecha com os totais da grade, ao centavo", () => {
    for (const [kind, total, rows] of [["income", r.income, r.incomeRows], ["expense", r.expense, r.expenseRows]] as const) {
      const grid = buildGrid(data).find((s) => s.kind === kind)!.totals.reduce((s, v) => s.plus(v ?? 0), new Decimal(0));
      expect(total).toBe(grid.toString());
      expect(rows.reduce((s, x) => s.plus(x.amount), new Decimal(0)).toString()).toBe(grid.toString());
    }
    expect([r.income, r.expense, r.net, r.savingsRate]).toEqual(["360.1", "104.99", "255.11", "70.8"]);
  });
  it("aponta os meses projetados e os que parecem incompletos", () => {
    expect([r.projected, r.suspicious]).toEqual([[4], [3]]);
  });
  it("ordena as categorias pelo valor, com a parte de cada uma", () => {
    expect(r.incomeRows.map((x) => [x.name, x.percent])).toEqual([["Salário", "86.1"], ["Empréstimos recebidos", "13.9"]]);
  });
});

describe("withExpected", () => {
  const id = (kind: CategoryKind, name: string) => findCategory(kind, name).id;
  const rule = (categoryId: string, amount: string) => ({ categoryId, amount, from: "2099-01", to: "2099-12", variable: false, adjusts: false });
  const rules = [rule(id("income", "Salário"), "100.00"), rule(id("expense", "Supermercado"), "60.00")];
  const cells = make([["income", "Salário", 1, "90"], ["expense", "Supermercado", 1, "5"], ["expense", "Supermercado", 2, "70", "projected"], ["investBalance", "XP", 1, "1000"]]);
  it("mês fechado fica como está; os abertos recebem o esperado, igual ao Planejar", () => {
    const r = annualReport(withExpected(cells, rules, "2099-02"));
    expect([r.income, r.expense, r.net]).toEqual(["1190", "675", "515"]); // 90 + 11 × 100; 5 + 70 + 10 × 60
    expect(r.projected).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(r.summaries[0]!.balance.amount).toBe("1000");
  });
  it("o que já aconteceu continua na célula quando o esperado é maior", () => {
    const open = { ...cells, cells: cells.cells.map((c) => (c.month === 2 ? { ...c, amount: "20", done: "15" } : c)) };
    expect(withExpected(open, rules, "2099-02").cells.find((c) => c.month === 2 && c.categoryId === id("expense", "Supermercado"))).toMatchObject({ amount: "60.00", done: "15" });
  });
  it("sem meses abertos, nada muda", () => {
    expect(withExpected(cells, rules, "2100-01").cells).toEqual(cells.cells);
  });
});

describe("taxSummary", () => {
  const t = taxSummary(data);
  it("saúde sem remédio e já com reembolso; escola; carro pelo que foi pago", () => {
    expect([t.health, t.education, t.carPaid]).toEqual(["45", "9.99", "43"]);
  });
  it("previsão fica de fora, e os meses dela são apontados", () => {
    const s = taxSummary(make([
      ["income", "Salário", 1, "100"], ["income", "Salário", 2, "100", "projected"], ["expense", "Dentista", 1, "20"],
      ["expense", "Dentista", 3, "30", "projected"], ["expense", "Financiamento do carro", 2, "50", "projected"], ["investBalance", "XP", 4, "1", "projected"],
    ]));
    expect([s.income.map((x) => x.amount), s.health, s.carPaid, s.pending, s.empty]).toEqual([["100"], "20", "0", [2, 3], false]);
    expect(taxSummary(make([["income", "Salário", 1, "100", "projected"]])).empty).toBe(true);
  });
  it("empréstimo é apontado como não renda", () => {
    expect(t.income.find((x) => x.name === "Empréstimos recebidos")!.note).toContain("Não é renda");
  });
});
