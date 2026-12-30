import { addMonths, independence, money, requiredSavings, type RetirementPlan, retirementProblem, sum, withdrawal } from "@finapp/core";
import { Decimal } from "decimal.js";
import { yearlyPortfolios } from "./Debts";
import type { BudgetResponse } from "./grid";
import type { AccountReturn, MonthRates } from "./netWorth";
import type { MonthlySpending } from "./reserve";
import type { Part } from "./summary";

// O que o app já sabe e a calculadora usa quando o campo fica vazio.
export interface Measured {
  monthly: { amount: Decimal; months: number } | null; // média do que entrou menos o que saiu dos investimentos
  rate: { percent: Decimal; months: number; accounts: string[] } | null; // acima da inflação e já sem o Imposto de Renda, % ao ano
}
const TAX = "0.15"; // alíquota da renda fixa acima de dois anos

export function measured(years: readonly BudgetResponse[], returns: readonly AccountReturn[], rates: readonly MonthRates[], invested: readonly Part[], excluded: readonly string[], on: string): Measured {
  // Até 12 meses fechados com alguma despesa ou renda realizada; mês sem aplicação lançada conta como mês em que nada foi aplicado.
  const months = years
    .flatMap((data) => {
      const cat = new Map(data.categories.map((c) => [c.id, c]));
      return Array.from({ length: 12 }, (_, i) => {
        const cells = data.cells.filter((c) => c.month === i + 1 && c.status === "realized");
        const contributions = cells.filter((c) => cat.get(c.categoryId)?.kind === "investContribution" && !excluded.includes(cat.get(c.categoryId)!.name));
        return { key: `${data.year}-${String(i + 1).padStart(2, "0")}`, used: cells.length > 0, total: sum(contributions.map((c) => money(c.amount, c.currency)), "BRL").amount };
      });
    })
    .filter((m) => m.used && m.key < on.slice(0, 7) && m.key >= addMonths(on.slice(0, 7), -12));
  const contributed = months.reduce((s, m) => s.plus(m.total), new Decimal(0));
  // Conta que ainda não dá para resgatar entra: a retirada é lá na frente. Cada conta pesa pelo saldo.
  const yields = yearlyPortfolios(returns.map((r) => ({ ...r, locked: false })), rates, on).flatMap((y) => {
    const balance = invested.find((p) => p.name === y.account && !excluded.includes(p.name));
    if (!balance || y.real === null || new Decimal(balance.amount).lte(0)) return [];
    const [gross, real] = [new Decimal(y.percent).div(100), new Decimal(y.real).div(100)];
    const prices = gross.plus(1).div(real.plus(1));
    const net = gross.minus(Decimal.max(0, gross).times(TAX)).plus(1).div(prices).minus(1).times(100);
    return [{ account: y.account, months: y.months, weight: new Decimal(balance.amount), net }];
  });
  const weight = yields.reduce((s, y) => s.plus(y.weight), new Decimal(0));
  return {
    monthly: months.length === 0 ? null : { amount: contributed.div(months.length), months: months.length },
    rate: yields.length === 0 ? null : {
      percent: yields.reduce((s, y) => s.plus(y.net.times(y.weight)), new Decimal(0)).div(weight).toDecimalPlaces(2),
      months: Math.min(...yields.map((y) => y.months)), accounts: yields.map((y) => y.account),
    },
  };
}

export const SCENARIOS = ["Baixo", "Médio", "Alto"] as const;
export interface Scenario {
  name: (typeof SCENARIOS)[number];
  percent: Decimal;
  wealth: Decimal;
  keep: Decimal;
  spend: Decimal;
  ageKeep: number | null; // idade, em meses, em que dá para viver de renda; null = não até a idade final
  ageSpend: number | null;
}
export type RetirementView =
  | { status: "missing"; fields: string[] }
  | { status: "problem"; message: string }
  | { status: "ok"; balance: Decimal; age: number; start: number; monthly: Decimal; scenarios: Scenario[] }; // idades em meses

export const NO_PLAN: RetirementPlan = { birth: null, state: null, stopAge: null, untilAge: null, monthly: null, spending: null, income: null, pension: null, pensionAge: null, rates: [null, null, null], excluded: [], changes: [], objectives: [] };
// "5/2035" → "2035-05". O que não dá para ler segue como está: a regra do plano explica o erro.
export const typedMonth = (text: string) => text.trim().replace(/^(\d)\//, "0$1/").split("/").reverse().join("-");
// Vazio: baixo = só acompanha a inflação; médio = o que o app mediu; alto = não aparece.
export const usedRates = (plan: RetirementPlan, known: Measured) =>
  [plan.rates[0] ?? "0", plan.rates[1] ?? (known.rate?.percent.gt(0) ? known.rate.percent : null), plan.rates[2] ?? null].flatMap((r, i) => (r === null ? [] : [{ name: SCENARIOS[i]!, percent: new Decimal(r) }]));

export const monthsOf = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));

export function retirementView(plan: RetirementPlan, known: Measured, invested: readonly Part[], spending: MonthlySpending | null, on: string): RetirementView {
  const message = retirementProblem(plan);
  if (message !== null) return { status: "problem", message };
  const { birth, stopAge, untilAge } = plan;
  const used = usedRates(plan, known);
  const noMedium = !used.some((r) => r.name === "Médio");
  const monthly = plan.monthly ?? (known.monthly?.amount.gte(0) ? known.monthly.amount : null);
  const fields = [birth === null && "o nascimento", stopAge === null && "a idade de parar", untilAge === null && "até que idade o dinheiro precisa durar", monthly === null && "a aplicação por mês", noMedium && "o rendimento médio"].filter((f) => f !== false);
  if (birth === null || stopAge === null || untilAge === null || monthly === null || noMedium) return { status: "missing", fields };
  if (used.some((r, i) => i > 0 && r.percent.lte(used[i - 1]!.percent))) return { status: "problem", message: "Ponha os rendimentos do menor para o maior." };
  const age = monthsOf(on) - monthsOf(birth);
  const [stop, until] = [Math.max(0, stopAge * 12 - age), untilAge * 12 - age];
  if (age < 0 || until <= stop) return { status: "problem", message: "O dinheiro precisa durar até uma idade maior que a de hoje." };
  const balance = invested.filter((p) => !plan.excluded.includes(p.name)).reduce((s, p) => s.plus(p.amount), new Decimal(0));
  const scenarios = used.map(({ name, percent }) => {
    const input = { balance, monthly: new Decimal(monthly), percent, until };
    const free = spending?.total.gt(0) ? independence({ ...input, spending: spending.total, pension: new Decimal(plan.pension ?? 0), pensionFrom: (plan.pensionAge ?? 0) * 12 - age }) : { keep: null, spend: null };
    const at = (t: number | null) => (t === null ? null : age + t);
    return { name, percent, ...withdrawal({ ...input, stop }), ageKeep: at(free.keep), ageSpend: at(free.spend) };
  });
  return { status: "ok", balance, age, start: age + stop, monthly: new Decimal(monthly), scenarios };
}

export interface SavingsNeeded { name: Scenario["name"]; until: Decimal | null; forever: Decimal | null }
// Quanto aplicar por mês para a renda que se quer ao parar. Não depende da aplicação de hoje. null = falta algum campo.
export function savingsNeeded(plan: RetirementPlan, known: Measured, invested: readonly Part[], spending: MonthlySpending | null, on: string): { income: Decimal; start: number; scenarios: SavingsNeeded[] } | null {
  const view = retirementView({ ...plan, monthly: "0" }, known, invested, spending, on);
  const income = plan.income ?? spending?.total;
  if (view.status !== "ok" || income === undefined || retirementProblem(plan) !== null) return null;
  const { age, start, balance } = view;
  const input = { balance, stop: start - age, until: plan.untilAge! * 12 - age, income: new Decimal(income), pension: new Decimal(plan.pension ?? 0), pensionFrom: (plan.pensionAge ?? 0) * 12 - age };
  return { income: input.income, start, scenarios: view.scenarios.map(({ name, percent }) => ({ name, ...requiredSavings({ ...input, percent }) })) };
}

export const ageText = (months: number) => {
  const [y, m] = [Math.floor(months / 12), months % 12];
  return `${y} anos${m === 0 ? "" : ` e ${m} ${m === 1 ? "mês" : "meses"}`}`;
};
