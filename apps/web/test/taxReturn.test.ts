import { type ImportedPayer, NO_TAX_RETURN, type TaxReturn } from "@finapp/core";
import { expect, it } from "vitest";
import type { BudgetResponse, GridCell } from "../src/grid";
import { type AccountLine, deductionItems, otherIncome, payments, taxView } from "../src/taxReturn";
import type { Txn } from "../src/transactionList";

// ⚠️ DADOS FICTÍCIOS.
const category = (kind: "income" | "expense", name: string, tax: string | null) => ({ id: `${kind}/${name}`, kind, group: "Teste", name, hidden: false, origin: "app", fixed: false, cuttable: false, locked: false, tax });
const cell = (id: string, month: number, amount: string, status: GridCell["status"] = "realized") => ({ month, categoryId: id, amount, currency: "BRL", provenance: "import", status });
const txn = (id: number, amount: string, more: Partial<Txn> = {}): Txn => ({ id, account: "Cartão Exemplo", date: "2026-02-10", cashDate: "2026-03-10", amount, currency: "BRL", description: `Compra ${id}`, categoryId: "expense/Médicos", installment: null, reviewed: true, parts: [], ...more });
const data = {
  year: 2026, plan: [],
  categories: [category("income", "Salário", "salary"), category("income", "Extras", null), category("income", "Bolsa", null), category("expense", "Médicos", "health"), category("expense", "Escola", "education"), category("expense", "Mercado", null)],
  cells: [cell("income/Salário", 1, "9000"), cell("income/Extras", 1, "4000"), cell("income/Extras", 2, "500"), cell("income/Bolsa", 1, "1100"), cell("expense/Médicos", 3, "730"), cell("expense/Médicos", 4, "-100"), cell("expense/Escola", 1, "6000"), cell("expense/Escola", 12, "500", "projected"), cell("expense/Mercado", 1, "800")],
} as unknown as BudgetResponse;
const line = (id: number, amount: string, more: Partial<AccountLine> = {}): AccountLine => ({ id, date: "2026-03-15", description: `Pix ${id}`, amount, status: "entry", categoryId: "expense/Médicos", ...more });
const paid = payments([txn(1, "300"), txn(2, "500", { parts: [{ categoryId: "expense/Mercado", amount: "120" }] }), txn(3, "50", { categoryId: "expense/Mercado", parts: [] }), txn(4, "99", { cashDate: "2025-03-10" })],
  [line(1, "-30"), line(2, "-700", { status: "budgeted" }), line(3, "100", { date: "2026-04-02" })]);

it("lista cada pagamento de saúde e escola, do cartão ou da conta, e o que não tem nome fica em uma linha do mês", () => {
  expect(deductionItems(data, paid).map((i) => [i.key, i.use, i.month, i.label, i.amount.toString(), i.projected])).toEqual([
    ["2026-01|6000|expense/Escola", "education", 1, "Escola", "6000", false],
    ["t1|2026-03-10|300|expense/Médicos", "health", 3, "Médicos: Compra 1", "300", false],
    ["t2|2026-03-10|380|expense/Médicos", "health", 3, "Médicos: Compra 2", "380", false], // 120 dos 500 foram para outra categoria
    ["e1|2026-03-15|30|expense/Médicos", "health", 3, "Médicos: Pix 1", "30", false],
    ["2026-03|20|expense/Médicos", "health", 3, "Médicos", "20", false], // 730 − 300 − 380 − 30
    ["e3|2026-04-02|-100|expense/Médicos", "health", 4, "Médicos: Pix 3", "-100", false], // reembolso
    ["2026-12|500|expense/Escola", "education", 12, "Escola", "500", true],
  ]);
});

it("receitas sem informe de salário: separa o tributável e conta o que falta revisar", () => {
  expect(otherIncome(data, { "income/Extras": "4000.00" }).map((o) => [o.name, o.amount, o.taxable?.toString() ?? null])).toEqual([["Extras", "4500", "4000"], ["Bolsa", "1100", null]]);
  expect(otherIncome(data, { "income/Extras": "all", "income/Bolsa": "none" }).map((o) => o.taxable!.toString())).toEqual(["4500", "0"]);
});

const typed: TaxReturn = {
  ...NO_TAX_RETURN, dependents: 1, students: 1, excluded: ["t2|2026-03-10|380|expense/Médicos"], others: { "income/Extras": "4000.00", "income/Bolsa": "none" },
  payers: [{ name: "Empresa Teste", income: "100000.00", repaid: "4000.00", social: "10000", withheld: "12000", health: "600", healthBack: "50" }],
};
it("junta o que foi digitado com o que o app tem", () => {
  const v = taxView(typed, data, paid)!;
  // Renda: 100.000 − 4.000 + 4.000. Saúde: 300 + 50 − 100, mais 600 do holerite, menos 50 de ressarcimento.
  expect([v.gross, v.income, v.social, v.withheld, v.result!.health, v.result!.education, v.result!.limit].map((x) => x!.toString())).toEqual(["104000", "100000", "10000", "12000", "800", "3561.5", "12000"]);
  expect(v.missing).toEqual([]);
  const bare = { ...typed.payers[0]!, social: null, withheld: null };
  expect(taxView({ ...typed, payers: [bare] }, data, paid)!.missing).toEqual(["previdência oficial de Empresa Teste", "imposto retido de Empresa Teste"]);
  expect(taxView({ ...typed, fund: "100" }, data, paid)!.missing).toEqual(["parte do governo no fundo do servidor"]);
  // Sem fonte pagadora não há conta, só a lista do que falta.
  expect(taxView(NO_TAX_RETURN, data, paid)).toMatchObject({ result: null, missing: ["dependentes", "estudantes", "2 receitas para revisar"] });
});

it("soma os holerites importados; o que foi digitado vale no lugar", () => {
  const slip: ImportedPayer = { name: "Órgão Teste", income: "50000.00", repaid: "1000.00", social: "5000.00", withheld: "3000.00", health: null, healthBack: null, fund: "900.00", sponsor: null, yearly: false, known: [1], repeated: [2], absent: [] };
  const totals = (t: TaxReturn, i: ImportedPayer[]) => { const v = taxView(t, data, paid, i)!; return [v.income, v.social, v.withheld, v.result!.pension].map(String); };
  // 100.000 + 50.000 − 1.000. O fundo do servidor sem a parte do governo cabe nos 12% e é avisado.
  expect(totals(typed, [slip])).toEqual(["149000", "15000", "15000", "900"]);
  expect(taxView(typed, data, paid, [slip])!.missing).toEqual(["parte do governo no fundo do servidor"]);
  expect(taxView(typed, data, paid, [{ ...slip, sponsor: "900.00" }])!.missing).toEqual([]);
  expect(totals({ ...typed, fund: "0", sponsor: "0" }, [slip])).toEqual(["149000", "15000", "15000", "0"]);
  expect(totals(typed, [{ ...slip, name: "Empresa Teste" }]).slice(0, 3)).toEqual(["100000", "10000", "12000"]);
  expect(taxView(NO_TAX_RETURN, data, paid, [slip])!.result).not.toBeNull();
});

it("quanto um PGBL muda: o imposto de agora e o do resgate", () => {
  // Completa: 100.000 − 10.000 − 2.275,08 − 800 − 3.561,50 = 83.363,42, acima dos 82.360 da simplificada.
  // Com mais 5.000 de PGBL, a base cai para 78.363,42. A economia conta só a partir da simplificada: 82.360 − 78.363,42 = 3.996,58 × 27,5%.
  const s = taxView({ ...typed, extra: "5000", years: 11 }, data, paid)!.simulation!;
  expect([s.saving.toFixed(2), s.over.toFixed(2), s.regressive!.toFixed(2)]).toEqual(["1099.06", "0.00", "500.00"]);
  // Resgatar 5.000 com a mesma renda: na simplificada, o desconto já está no teto; 5.000 × 27,5%.
  expect(s.progressive.toFixed(2)).toBe("1375.00");
  expect(taxView({ ...typed, extra: "15000" }, data, paid)!.simulation).toMatchObject({ regressive: null, percent: null });
  expect(taxView({ ...typed, extra: "15000" }, data, paid)!.simulation!.over.toFixed(2)).toBe("3000.00");
});
