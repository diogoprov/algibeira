import { Decimal } from "decimal.js";
import { monthRate } from "./retirement.js";

// E se a renda parar? Quanto dinheiro, hoje, cada caso exige. Tudo em dinheiro de hoje, como na calculadora de retirada: gastos,
// benefício e renda caem no fim de cada mês, e o rendimento é o que passa da inflação.

export const CASES = ["job", "disability", "death"] as const; // perda da renda, invalidez e morte
export type CaseName = (typeof CASES)[number];
export const CASE_LABEL: Record<CaseName, string> = { job: "Perda da renda", disability: "Invalidez", death: "Morte" };

export interface NeedInput {
  spending: Decimal; // por mês
  months: number;
  once: Decimal; // despesas de uma vez só, hoje
  benefit: Decimal; // INSS ou regime dos servidores, por mês
  benefitMonths: number;
  income: Decimal; // outras rendas que continuam, por mês, o período todo
  percent: Decimal; // rendimento real ao ano
}
export interface Need {
  need: Decimal; // o dinheiro que paga tudo, se nada mais entrar
  benefit: Decimal; // a parte que o benefício paga
  income: Decimal; // a parte que as outras rendas pagam
}
// O que entra num mês paga só o gasto daquele mês: a sobra não conta para os outros.
export function protectionNeed({ spending, months, once, benefit, benefitMonths, income, percent }: NeedInput): Need {
  const growth = monthRate(percent).plus(1);
  const total: Need = { need: once, benefit: new Decimal(0), income: new Decimal(0) };
  let worth = new Decimal(1); // quanto vale hoje 1 real do mês t
  for (let t = 1; t <= months; t++) {
    worth = worth.div(growth);
    const byBenefit = t <= benefitMonths ? Decimal.min(spending, benefit) : new Decimal(0);
    total.need = total.need.plus(spending.times(worth));
    total.benefit = total.benefit.plus(byBenefit.times(worth));
    total.income = total.income.plus(Decimal.min(spending.minus(byBenefit), income).times(worth));
  }
  return total;
}

// O que o usuário digitou. null = não informado: a tela usa o que o app mediu ou diz que falta.
export interface CasePlan {
  spending: string | null; // por mês
  length: number | null; // em meses na perda da renda; em anos nos outros casos
  benefit: string | null; // por mês
  benefitLength: number | null; // na mesma unidade; null = o período todo
  income: string | null; // por mês
  once: string | null;
}
export interface Policy {
  name: string;
  amount: string; // o que o seguro paga
  covers: Exclude<CaseName, "job">[];
  until: string | null; // AAAA-MM do vencimento; null = não informado
}
export interface ProtectionPlan {
  cases: Record<CaseName, CasePlan>;
  policies: Policy[];
  assets: string[]; // bens que entram no patrimônio; os outros ficam de fora
  locked: string[]; // contas travadas, como a previdência fechada, que entram
}
const EMPTY: CasePlan = { spending: null, length: null, benefit: null, benefitLength: null, income: null, once: null };
export const NO_PROTECTION: ProtectionPlan = { cases: { job: EMPTY, disability: EMPTY, death: EMPTY }, policies: [], assets: [], locked: [] };

// O que impede usar o plano, em palavras; null = nada. Campo por preencher não é erro.
export function protectionProblem({ cases, policies, assets, locked }: ProtectionPlan): string | null {
  const amount = (v: string | null) => v === null || /^\d{1,12}(\.\d{1,2})?$/.test(v);
  for (const name of CASES) {
    const { spending, length, benefit, benefitLength, income, once } = cases[name];
    const [max, unit] = name === "job" ? [120, "meses"] : [80, "anos"];
    if (![spending, benefit, income, once].every(amount)) return `${CASE_LABEL[name]}: use valores como 1.234,00.`;
    if (![length, benefitLength].every((v) => v === null || (Number.isInteger(v) && v >= 1 && v <= max))) return `${CASE_LABEL[name]}: use um número inteiro de ${unit}, de 1 a ${max}.`;
    if (benefit === null && benefitLength !== null) return `${CASE_LABEL[name]}: preencha o valor do benefício ou apague a duração dele.`;
  }
  for (const { name, amount: value, covers, until } of policies) {
    if (name.trim() === "" || name.length > 60) return "Dê um nome de até 60 letras a cada seguro.";
    if (!amount(value) || Number(value) === 0) return `${name}: use um valor como 1.234,00.`;
    if (covers.length === 0 || new Set(covers).size !== covers.length || !covers.every((c) => c === "disability" || c === "death")) return `${name}: marque se cobre morte, invalidez ou as duas.`;
    if (until !== null && !/^20\d\d-(0[1-9]|1[0-2])$/.test(until)) return `${name}: use mês e ano, como 05/2035.`;
  }
  if (![assets, locked].every((l) => l.every((a) => a !== "") && new Set(l).size === l.length)) return "Confira o que entra no patrimônio.";
  return null;
}
