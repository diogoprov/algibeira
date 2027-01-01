import { type ImportedPayer, type LineStatus, lowestTax, redemptionRate, type TaxInput, type TaxResult, type TaxReturn, taxReturnResult, type TaxRules, taxRules } from "@finapp/core";
import { Decimal } from "decimal.js";
import { annualReport } from "./annualReport";
import type { BudgetResponse } from "./grid";
import type { Txn } from "./transactionList";

// Junta o que o usuário digitou com o que o app já tem: saúde, escola e as receitas sem informe de salário.

// Um pagamento com nome: compra do cartão ou linha do extrato lançada em uma categoria.
export interface Payment {
  key: string;
  date: string; // quando sai da conta
  categoryId: string;
  label: string;
  amount: Decimal; // despesa positiva
}
export interface AccountLine {
  id: number;
  date: string;
  description: string;
  amount: string; // entrada positiva, saída negativa
  status: LineStatus;
  categoryId: string | null;
}
// A chave leva data, valor e categoria: se um deles mudar, o pagamento volta à lista para ser conferido.
export function payments(txns: readonly Txn[], lines: readonly AccountLine[]): Payment[] {
  const payment = (id: string, date: string, categoryId: string, label: string, amount: Decimal): Payment => ({ key: [id, date, amount.toString(), categoryId].join("|"), date, categoryId, label, amount });
  return [
    ...txns.flatMap((t) => {
      if (t.cashDate === null) return [];
      const own = t.parts.reduce((left, p) => left.minus(p.amount), new Decimal(t.amount));
      return [{ categoryId: t.categoryId, amount: own }, ...t.parts].map((p) => payment(`t${t.id}`, t.cashDate!, p.categoryId, t.description, new Decimal(p.amount)));
    }),
    // As outras linhas já estão na célula digitada ou na fatura.
    ...lines.filter((l) => l.status === "entry" && l.categoryId !== null).map((l) => payment(`e${l.id}`, l.date, l.categoryId!, l.description, new Decimal(l.amount).negated())),
  ];
}

export interface DeductionItem {
  key: string; // o que a tela guarda quando o usuário desmarca
  use: "health" | "education";
  month: number;
  label: string;
  amount: Decimal; // negativo = reembolso
  projected: boolean;
}
// Um item por pagamento. O resto da célula, digitado ou previsto, não tem nome e vira um item do mês.
export function deductionItems(data: BudgetResponse, paid: readonly Payment[]): DeductionItem[] {
  return [...data.cells].sort((a, b) => a.month - b.month).flatMap((cell) => {
    const category = data.categories.find((c) => c.id === cell.categoryId);
    const use = category?.tax;
    if (!category || (use !== "health" && use !== "education")) return [];
    const cash = `${data.year}-${String(cell.month).padStart(2, "0")}`;
    const shared = { use, month: cell.month, projected: cell.status === "projected" } as const;
    const items = paid.filter((p) => p.categoryId === category.id && p.date.startsWith(cash)).map((p): DeductionItem => ({ ...shared, key: p.key, label: `${category.name}: ${p.label}`, amount: p.amount }));
    const rest = items.reduce((left, i) => left.minus(i.amount), new Decimal(cell.amount));
    return rest.isZero() ? items : [...items, { ...shared, key: [cash, rest.toString(), category.id].join("|"), label: category.name, amount: rest }];
  });
}

export interface OtherIncome {
  id: string;
  name: string;
  amount: string;
  taxable: Decimal | null; // null = falta revisar
  projected: boolean; // parte do valor ainda é previsão
}
// Receita sem uso no imposto escolhido em Ajustes. Salário, 13º, rendimento, restituição e empréstimo têm lugar próprio.
export function otherIncome(data: BudgetResponse, others: TaxReturn["others"]): OtherIncome[] {
  const untagged = new Set(data.categories.filter((c) => c.tax === null).map((c) => c.id));
  return annualReport(data).incomeRows.filter((r) => untagged.has(r.id)).map(({ id, name, amount }) => {
    const choice = others[id];
    const projected = data.cells.some((c) => c.categoryId === id && c.status === "projected");
    return { id, name, amount, projected, taxable: choice === undefined ? null : new Decimal(choice === "all" ? amount : choice === "none" ? 0 : choice) };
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
  gross: Decimal; // antes do que foi devolvido
  income: Decimal;
  social: Decimal;
  withheld: Decimal;
  result: TaxResult | null; // null = nenhuma fonte pagadora
  simulation: Simulation | null;
  missing: string[]; // não informado não é zero: a tela diz o que ficou fora
}
// O que foi digitado vale no lugar do documento da mesma fonte pagadora.
export const usedPayers = (typed: TaxReturn, imported: readonly ImportedPayer[]): ImportedPayer[] => imported.filter((i) => !typed.payers.some((p) => p.name === i.name));
// null = o app não tem a regra desse ano.
export function taxView(typed: TaxReturn, data: BudgetResponse, paid: readonly Payment[], imported: readonly ImportedPayer[] = []): TaxView | null {
  const rules = taxRules(data.year);
  if (!rules) return null;
  const sum = (values: (Decimal | string | null)[]) => values.reduce<Decimal>((s, v) => s.plus(v ?? 0), new Decimal(0));
  const payers = [...typed.payers, ...usedPayers(typed, imported)];
  // O fundo é digitado uma vez só, para todas as fontes: vale o digitado ou a soma dos documentos.
  const funds = imported.filter((i) => !new Decimal(i.fund).isZero());
  const fund = typed.fund ?? (funds.length > 0 ? sum(funds.map((i) => i.fund)).toFixed(2) : null);
  const sponsor = typed.sponsor ?? (typed.fund === null && funds.length > 0 && funds.every((i) => i.sponsor !== null) ? sum(funds.map((i) => i.sponsor)).toFixed(2) : null);
  const items = deductionItems(data, paid).filter((i) => !typed.excluded.includes(i.key));
  const total = (use: DeductionItem["use"]) => sum(items.filter((i) => i.use === use).map((i) => i.amount));
  const others = otherIncome(data, typed.others);
  const gross = sum([...payers.map((p) => p.income), ...others.map((o) => o.taxable)]);
  const input: TaxInput = {
    income: gross.minus(sum(payers.map((p) => p.repaid))),
    social: sum(payers.map((p) => p.social)), withheld: sum(payers.map((p) => p.withheld)),
    fund: sum([fund]), sponsor: sum([sponsor]), pgbl: sum([typed.pgbl]),
    dependents: typed.dependents ?? 0, students: typed.students ?? 0,
    health: total("health").plus(sum(payers.map((p) => p.health))).minus(sum(payers.map((p) => p.healthBack))), education: total("education"),
  };
  const result = payers.length === 0 ? null : taxReturnResult(input, rules);
  const review = others.filter((o) => o.taxable === null).length;
  const without = (key: "social" | "withheld", label: string) => payers.filter((p) => p[key] === null).map((p) => `${label} de ${p.name}`);
  const missing = [
    ...without("social", "previdência oficial"), ...without("withheld", "imposto retido"),
    fund !== null && sponsor === null && "parte do governo no fundo do servidor",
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
  return { rules, gross, income: input.income, social: input.social, withheld: input.withheld, result, simulation, missing };
}
