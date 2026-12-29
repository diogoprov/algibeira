import { Decimal } from "decimal.js";
import { type BudgetCell, type CategoryKind, type IncomeTax, money, project, type RecurringRule, type TaxUse } from "@finapp/core";
import type { BudgetResponse } from "./grid";
import { type MonthSummary, monthSummaries, parts, realizedPart } from "./summary";

// Relatório anual e resumo para o IR, a partir da resposta de GET /budget/:ano.

// Resposta de GET /inflation: mediana do Boletim Focus (Banco Central), em %. Vale no Planejar, no Início e no Relatório.
export interface ExpectedInflation {
  year: number;
  percent: string;
  asOf: string;
}
export const inflationByYear = (list: readonly ExpectedInflation[]): Record<string, string> => Object.fromEntries(list.map((i) => [i.year, i.percent]));

// Células da resposta do servidor no formato do core.
export const budgetCells = (b: BudgetResponse): BudgetCell[] =>
  b.cells.map((c) => ({ ...c, year: b.year, amount: money(c.amount, c.currency) }) as BudgetCell);

// O ano com os valores esperados do Planejar nos meses ainda abertos (de `current`, AAAA-MM, em diante).
export function withExpected(data: BudgetResponse, rules: readonly RecurringRule[], current: string, inflation: Record<string, string> = {}): BudgetResponse {
  const cells = new Map(data.cells.map((c) => [`${c.month}|${c.categoryId}`, c]));
  const flows = budgetCells({ ...data, cells: data.cells.filter((c) => data.categories.some((k) => k.id === c.categoryId && (k.kind === "income" || k.kind === "expense"))) });
  project(flows, rules, current, `${data.year}-01`, `${data.year}-12`, undefined, inflation).forEach((m, i) => {
    if (m.closed) return;
    for (const [categoryId, amount] of Object.entries(m.amounts)) {
      const key = `${i + 1}|${categoryId}`;
      if (new Decimal(cells.get(key)?.amount ?? NaN).eq(amount)) continue; // o valor da grade prevaleceu
      const done = cells.get(key)?.done;
      cells.set(key, { ...(done === undefined ? {} : { done }), month: i + 1, categoryId, amount, currency: "BRL", provenance: "rule", status: "projected" });
    }
  });
  return { ...data, cells: [...cells.values()] };
}

export interface CategoryTotal {
  id: string;
  group: string;
  name: string;
  amount: string;
  percent: string; // do total do tipo, 1 casa
}
export interface AnnualReport {
  summaries: MonthSummary[];
  income: string;
  expense: string;
  net: string;
  savingsRate: string | null; // %, 1 casa
  projected: number[]; // meses com alguma parte projetada
  suspicious: number[]; // meses com receita ou despesa baixa demais: devem estar incompletos
  incomeRows: CategoryTotal[]; // maior primeiro
  expenseRows: CategoryTotal[];
}

// Abaixo desta fração da mediana do ano, o mês provavelmente está sem parte dos lançamentos.
const LOW = 0.25;

function categoryTotals(data: BudgetResponse, kind: CategoryKind): CategoryTotal[] {
  const total = parts(data, kind, "group").reduce((s, p) => s.plus(p.amount), new Decimal(0));
  return data.categories
    .filter((c) => c.kind === kind && data.cells.some((x) => x.categoryId === c.id))
    .map((c) => {
      const amount = parts({ ...data, categories: [c] }, kind, "name")[0]!.amount;
      return { id: c.id, group: c.group, name: c.name, amount, percent: total.isZero() ? "0.0" : new Decimal(amount).div(total).times(100).toFixed(1) };
    })
    .filter((r) => !new Decimal(r.amount).isZero())
    .sort((a, b) => new Decimal(b.amount).comparedTo(a.amount));
}

export function annualReport(data: BudgetResponse): AnnualReport {
  const summaries = monthSummaries(data);
  const add = (key: "income" | "expense") => summaries.reduce((s, m) => s.plus(m[key].amount ?? 0), new Decimal(0));
  const [income, expense] = [add("income"), add("expense")];
  const net = income.minus(expense);
  const low = (key: "income" | "expense") => {
    const values = summaries.flatMap((m) => realizedPart(m[key]) ?? []).sort((a, b) => a.comparedTo(b));
    const limit = (values[Math.floor(values.length / 2)] ?? new Decimal(0)).times(LOW);
    return summaries.filter((m) => realizedPart(m[key])?.lt(limit)).map((m) => m.month);
  };
  return {
    summaries,
    income: income.toString(),
    expense: expense.toString(),
    net: net.toString(),
    savingsRate: income.isZero() ? null : net.div(income).times(100).toFixed(1),
    projected: summaries.filter((m) => m.income.projected || m.expense.projected).map((m) => m.month),
    suspicious: [...new Set([...low("income"), ...low("expense")])].sort((a, b) => a - b),
    incomeRows: categoryTotals(data, "income"),
    expenseRows: categoryTotals(data, "expense"),
  };
}

// ── Resumo para o IR ────────────────────────────────────────────────────
// O app guarda valores líquidos: servem para conferir, não para declarar.
const PAYSLIP = "Use o bruto e o IR retido do informe de quem pagou.";
const INCOME_NOTE: Record<IncomeTax, string> = {
  salary: PAYSLIP,
  perdiem: `${PAYSLIP} Diárias têm regra própria.`,
  thirteenth: `${PAYSLIP} É tributado à parte.`,
  yield: "Use o informe de cada banco ou corretora.",
  refund: "É imposto devolvido, não salário.",
  loan: "Não é renda. Veja as dívidas.",
};

export interface TaxSummary {
  income: (CategoryTotal & { note: string })[];
  health: string; // já sem os reembolsos
  education: string;
  carPaid: string; // entrada + parcelas pagas no ano
  pending: number[]; // meses com valores que ficaram de fora, por serem previsão
  empty: boolean; // nada realizado no ano
}

// Só o que aconteceu: previsão não se declara.
export function taxSummary(data: BudgetResponse): TaxSummary {
  const { incomeRows, expenseRows } = annualReport({ ...data, cells: data.cells.filter((c) => c.status === "realized") });
  const use = new Map(data.categories.map((c) => [c.id, c.tax])); // escolhido em Ajustes
  const add = (tax: TaxUse) =>
    expenseRows.filter((r) => use.get(r.id) === tax).reduce((s, r) => s.plus(r.amount), new Decimal(0)).toString();
  return {
    income: incomeRows.map((r) => ({ ...r, note: INCOME_NOTE[use.get(r.id) as IncomeTax] ?? "Confirme com o contador se é tributável." })),
    health: add("health"),
    education: add("education"),
    carPaid: add("car"),
    pending: annualReport(data).projected,
    empty: incomeRows.length === 0 && expenseRows.length === 0,
  };
}
