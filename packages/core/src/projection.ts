import { Decimal } from "decimal.js";
import type { BudgetCell } from "./budget.js";
import { categoryById, kindOf } from "./categories.js";

// Valor mensal esperado de uma categoria, em reais, para os meses ainda sem valor.
export interface RecurringRule {
  categoryId: string;
  from: string; // AAAA-MM
  to: string;
  amount: string;
  variable: boolean; // gasto que dá para reduzir
  adjusts: boolean; // corrigido pela inflação esperada, contada de priceBase em diante
  priceBase?: string; // AAAA-MM: mês em que o valor foi informado. Sem ele, dezembro anterior ao primeiro ano com inflação
}
// O que muda em relação à base.
export interface Scenario {
  cut: { percent: string; from: string } | null; // menos gasto variável
  extra: { amount: string; from: string; to: string } | null; // renda a mais, por mês
  // Valor mensal, em preços de hoje, que sai do esperado de uma categoria. Nunca mexe em valor já lançado.
  drops?: readonly { categoryId: string; amount: string; from: string }[];
}
export interface ProjectedMonth {
  month: string;
  closed: boolean; // mês fechado: só o que aconteceu, sem regra
  amounts: Record<string, string>; // por categoria, só receita e despesa
  income: string;
  expense: string;
  surplus: string;
  accumulated: string; // sobra acumulada desde o primeiro mês pedido
}

export const addMonths = (month: string, n: number): string => {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
// Anos da projeção: dois, a partir do ano do mês seguinte. Em dezembro, já são os dois próximos.
export function projectionYears(current: string): [number, number] {
  const first = Number(addMonths(current, 1).slice(0, 4));
  return [first, first + 1];
}
// Inflação esperada por ano ("2099" → "5.38", em %). Quanto os preços sobem de `base` (sem ela, dezembro
// anterior ao primeiro ano) até o mês, com a taxa do ano espalhada por igual nos doze meses.
export function priceFactor(month: string, inflation: Record<string, string>, base?: string): Decimal {
  if (base !== undefined) return month <= base ? new Decimal(1) : priceFactor(month, inflation).div(priceFactor(base, inflation));
  const [year, m] = [month.slice(0, 4), Number(month.slice(5))];
  return Object.entries(inflation).reduce((f, [y, percent]) => {
    if (y > year) return f;
    return f.times(new Decimal(percent).div(100).plus(1).pow(y === year ? new Decimal(m).div(12) : 1));
  }, new Decimal(1));
}
const within = (month: string, r: { from: string; to: string }) => r.from <= month && month <= r.to;

// Mês a mês, de `from` a `to`. Mês fechado (antes de `current`) reproduz a grade. Nos demais:
// receita da grade vale mais que a regra; na despesa vale a maior das duas, porque uma fatura ainda
// pela metade mostra só parte do gasto do mês. Valor digitado pelo usuário vence sempre.
export function project(
  cells: readonly BudgetCell[], rules: readonly RecurringRule[], current: string, from: string, to: string,
  scenario: Scenario = { cut: null, extra: null }, inflation: Record<string, string> = {},
): ProjectedMonth[] {
  if (cells.some((c) => c.amount.currency !== "BRL")) throw new Error("a projeção só soma reais");
  const known = new Map(cells.map((c) => [`${c.year}-${String(c.month).padStart(2, "0")}|${c.categoryId}`, c.amount.amount]));
  const manual = new Set(cells.filter((c) => c.provenance === "manual").map((c) => `${c.year}-${String(c.month).padStart(2, "0")}|${c.categoryId}`));
  const result: ProjectedMonth[] = [];
  let accumulated = new Decimal(0);
  for (let month = from; month <= to; month = addMonths(month, 1)) {
    const closed = month < current;
    const expected = new Map<string, Decimal>();
    const drops = new Map<string, Decimal>();
    for (const d of (scenario.drops ?? []).filter((x) => month >= x.from)) drops.set(d.categoryId, (drops.get(d.categoryId) ?? new Decimal(0)).plus(d.amount));
    for (const r of closed ? [] : rules.filter((x) => within(month, x))) {
      const cut = r.variable && scenario.cut && month >= scenario.cut.from ? scenario.cut.percent : "0";
      // Primeiro sai o item; o percentual vale para o que sobra. Uma regra não fica negativa.
      const drop = Decimal.min(drops.get(r.categoryId) ?? 0, r.amount);
      drops.set(r.categoryId, (drops.get(r.categoryId) ?? new Decimal(0)).minus(drop));
      const amount = new Decimal(r.amount).minus(drop).times(r.adjusts ? priceFactor(month, inflation, r.priceBase) : 1).times(new Decimal(100).minus(cut)).div(100);
      expected.set(r.categoryId, (expected.get(r.categoryId) ?? new Decimal(0)).plus(amount));
    }
    const amounts: Record<string, string> = {};
    const total = { income: new Decimal(0), expense: new Decimal(0) };
    const ids = new Set([...expected.keys(), ...[...known.keys()].filter((k) => k.startsWith(`${month}|`)).map((k) => k.slice(8))]);
    for (const id of ids) {
      const kind = kindOf(id);
      if (kind !== "income" && kind !== "expense") continue;
      const [cell, rule] = [known.get(`${month}|${id}`), expected.get(id)];
      // Arredonda por categoria: assim as partes somam o total em qualquer tela.
      const amount = (cell === undefined ? rule! : rule === undefined || kind === "income" || manual.has(`${month}|${id}`) ? cell : Decimal.max(cell, rule)).toDecimalPlaces(2);
      amounts[id] = amount.toFixed(2);
      total[kind] = total[kind].plus(amount);
    }
    if (!closed && scenario.extra && within(month, scenario.extra)) total.income = total.income.plus(scenario.extra.amount);
    const [income, expense] = [total.income.toDecimalPlaces(2), total.expense.toDecimalPlaces(2)];
    accumulated = accumulated.plus(income).minus(expense);
    result.push({
      month, closed, amounts, income: income.toFixed(2), expense: expense.toFixed(2),
      surplus: income.minus(expense).toFixed(2), accumulated: accumulated.toFixed(2),
    });
  }
  return result;
}

const isMonth = (v: unknown) => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
export function isRule(r: RecurringRule, exists: (id: string) => boolean): boolean {
  const kind = exists(r.categoryId) ? kindOf(r.categoryId) : undefined;
  return (kind === "income" || kind === "expense") && isMonth(r.from) && isMonth(r.to) && r.from <= r.to &&
    (r.priceBase === undefined || isMonth(r.priceBase)) && typeof r.amount === "string" && /^\d+\.\d{2}$/.test(r.amount) && typeof r.variable === "boolean" && typeof r.adjusts === "boolean" && !(r.variable && kind === "income");
}

// Lê as regras de um arquivo JSON escrito à mão. `exists`: a categoria está na lista do banco.
export function parseRules(text: string, exists = (id: string) => categoryById(id) !== undefined): RecurringRule[] {
  const rules = JSON.parse(text) as RecurringRule[];
  if (!Array.isArray(rules) || rules.length === 0) throw new Error("regras inválidas: esperava uma lista");
  rules.forEach((r, i) => {
    if (!isRule(r, exists)) throw new Error(`regra ${i + 1} inválida: ${r.categoryId}`);
  });
  return rules;
}
