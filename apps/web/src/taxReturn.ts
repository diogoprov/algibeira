import { lowestTax, redemptionRate, type TaxInput, type TaxResult, type TaxReturn, taxReturnResult, type TaxRules, taxRules } from "@finapp/core";
import { Decimal } from "decimal.js";
import { annualReport } from "./annualReport";
import type { BudgetResponse } from "./grid";
import type { Txn } from "./transactionList";

// Junta o que o usuário digitou com o que o app já tem: saúde, escola e as receitas sem informe de salário.

export interface DeductionItem {
  key: string; // o que a tela guarda quando o usuário desmarca
  use: "health" | "education";
  month: number;
  label: string;
  amount: Decimal; // negativo = reembolso
  projected: boolean;
}
// Um item por lançamento do cartão. O resto da célula (conta, planilha) não tem lançamento e vira um item do mês.
export function deductionItems(data: BudgetResponse, txns: readonly Txn[]): DeductionItem[] {
  return [...data.cells].sort((a, b) => a.month - b.month).flatMap((cell) => {
    const category = data.categories.find((c) => c.id === cell.categoryId);
    const use = category?.tax;
    if (!category || (use !== "health" && use !== "education")) return [];
    const cash = `${data.year}-${String(cell.month).padStart(2, "0")}`;
    const shared = { use, month: cell.month, projected: cell.status === "projected" } as const;
    const items = txns.filter((t) => t.cashDate?.startsWith(cash)).flatMap((t): DeductionItem[] => {
      const part = t.parts.find((p) => p.categoryId === category.id);
      if (!part && t.categoryId !== category.id) return [];
      const amount = part ? new Decimal(part.amount) : t.parts.reduce((left, p) => left.minus(p.amount), new Decimal(t.amount));
      return [{ ...shared, key: `${t.id}|${category.id}`, label: `${category.name}: ${t.description}`, amount }];
    });
    const rest = items.reduce((left, i) => left.minus(i.amount), new Decimal(cell.amount));
    return rest.isZero() ? items : [...items, { ...shared, key: `${category.id}|${cell.month}`, label: category.name, amount: rest }];
  });
}

export interface OtherIncome {
  id: string;
  name: string;
  amount: string;
  taxable: Decimal | null; // null = falta revisar
}
// Receita sem uso no imposto escolhido em Ajustes. Salário, 13º, rendimento, restituição e empréstimo têm lugar próprio.
export function otherIncome(data: BudgetResponse, others: TaxReturn["others"]): OtherIncome[] {
  const untagged = new Set(data.categories.filter((c) => c.tax === null).map((c) => c.id));
  return annualReport(data).incomeRows.filter((r) => untagged.has(r.id)).map(({ id, name, amount }) => {
    const choice = others[id];
    return { id, name, amount, taxable: choice === undefined ? null : new Decimal(choice === "all" ? amount : choice === "none" ? 0 : choice) };
  });
}

export interface Simulation {
  saving: Decimal; // imposto a menos neste ano
  over: Decimal; // o que passa do limite e não reduz nada
  percent: number | null; // tabela regressiva
  regressive: Decimal | null; // null = anos até o resgate não informados
  progressive: Decimal; // resgatando com a renda de hoje
}
export interface TaxView {
  rules: TaxRules;
  income: Decimal;
  social: Decimal;
  withheld: Decimal;
  result: TaxResult | null; // null = nenhuma fonte pagadora
  simulation: Simulation | null;
  missing: string[]; // não informado não é zero: a tela diz o que ficou fora
}
// null = o app não tem a regra desse ano.
export function taxView(typed: TaxReturn, data: BudgetResponse, txns: readonly Txn[]): TaxView | null {
  const rules = taxRules(data.year);
  if (!rules) return null;
  const sum = (values: (Decimal | string | null)[]) => values.reduce<Decimal>((s, v) => s.plus(v ?? 0), new Decimal(0));
  const { payers } = typed;
  const items = deductionItems(data, txns).filter((i) => !typed.excluded.includes(i.key));
  const total = (use: DeductionItem["use"]) => sum(items.filter((i) => i.use === use).map((i) => i.amount));
  const others = otherIncome(data, typed.others);
  const input: TaxInput = {
    income: sum(payers.map((p) => p.income)).minus(sum(payers.map((p) => p.repaid))).plus(sum(others.map((o) => o.taxable))),
    social: sum(payers.map((p) => p.social)), withheld: sum(payers.map((p) => p.withheld)),
    fund: sum([typed.fund]), sponsor: sum([typed.sponsor]), pgbl: sum([typed.pgbl]),
    dependents: typed.dependents ?? 0, students: typed.students ?? 0,
    health: total("health").plus(sum(payers.map((p) => p.health))).minus(sum(payers.map((p) => p.healthBack))), education: total("education"),
  };
  const result = payers.length === 0 ? null : taxReturnResult(input, rules);
  const review = others.filter((o) => o.taxable === null).length;
  const missing = [
    typed.dependents === null && "dependentes", typed.students === null && total("education").gt(0) && "estudantes",
    review > 0 && (review === 1 ? "1 receita para revisar" : `${review} receitas para revisar`),
  ].filter((m) => m !== false);
  let simulation: Simulation | null = null;
  if (result && typed.extra !== null) {
    const extra = new Decimal(typed.extra);
    const now = lowestTax(result);
    const percent = typed.years === null ? null : redemptionRate(typed.years);
    simulation = {
      saving: now.minus(lowestTax(taxReturnResult({ ...input, pgbl: input.pgbl.plus(extra) }, rules))),
      over: Decimal.max(0, extra.minus(result.room)), percent, regressive: percent === null ? null : extra.times(percent).div(100),
      progressive: lowestTax(taxReturnResult({ ...input, income: input.income.plus(extra) }, rules)).minus(now),
    };
  }
  return { rules, income: input.income, social: input.social, withheld: input.withheld, result, simulation, missing };
}
