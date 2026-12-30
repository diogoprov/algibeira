import { Decimal } from "decimal.js";
import { monthRate } from "./retirement.js";

// Ciclo financeiro de vida: renda, despesa e patrimônio mês a mês, de hoje até uma idade. Tudo em dinheiro de hoje, como em retirement.ts:
// rendimento acima da inflação e já sem imposto, e o dinheiro de cada mês entra ou sai no fim dele.
// A comparação é a hipótese do ciclo de vida, de Franco Modigliani, na forma mais simples: a despesa é igual todo mês e gasta exatamente
// tudo o que a pessoa tem e vai receber. https://www.nobelprize.org/prizes/economic-sciences/1985/press-release/

// O que muda a partir de um mês. expense e work: somam (ou tiram, se negativo) por mês; other: renda que não depende do trabalho; once: uma vez só.
export const CHANGE_KINDS = ["expense", "work", "other", "once"] as const;
export interface LifeChange {
  name: string;
  from: string; // AAAA-MM
  kind: (typeof CHANGE_KINDS)[number];
  amount: string; // em reais de hoje, com sinal
}

export interface LifeInput {
  balance: Decimal;
  spending: Decimal; // despesa por mês, hoje
  work: Decimal; // renda do trabalho por mês, até parar
  stop: number; // meses até parar
  until: number; // meses até a idade final
  pension: Decimal; // aposentadoria por mês
  pensionFrom: number; // meses até ela começar
  changes: readonly { at: number; kind: LifeChange["kind"]; amount: Decimal }[]; // `at` = meses até a mudança; a que já passou não conta
}
export interface LifeFlows { income: Decimal[]; expense: Decimal[]; once: Decimal[] } // um valor por mês, até `until`
export function lifeFlows({ spending, work, stop, until, pension, pensionFrom, changes }: Omit<LifeInput, "balance">): LifeFlows {
  const ahead = changes.filter((c) => c.at >= 0); // a despesa de hoje já inclui o que mudou antes
  const total = (kind: LifeChange["kind"], t: number) => ahead.reduce((s, c) => (c.kind === kind && c.at <= t ? s.plus(c.amount) : s), new Decimal(0));
  const months = Array.from({ length: until }, (_, t) => t);
  return {
    income: months.map((t) => (t < stop ? work.plus(total("work", t)) : new Decimal(0)).plus(t >= pensionFrom ? pension : 0).plus(total("other", t))),
    expense: months.map((t) => spending.plus(total("expense", t))),
    once: months.map((t) => ahead.reduce((s, c) => (c.kind === "once" && c.at === t ? s.plus(c.amount) : s), new Decimal(0))),
  };
}

export interface LifeCycle {
  wealth: Decimal[]; // no começo de cada mês, e o último no fim; nunca abaixo de zero
  out: number | null; // primeiro mês em que o dinheiro não paga a despesa toda; null = paga até o fim
  theory: { expense: Decimal; wealth: Decimal[] }; // aqui abaixo de zero = dívida: a teoria supõe crédito ao mesmo juro
}
export function lifeCycle(balance: Decimal, percent: Decimal, { income, expense, once }: LifeFlows): LifeCycle {
  const growth = monthRate(percent).plus(1);
  const wealth = [balance];
  let out: number | null = null;
  // Valor de hoje do que entra e de 1 real por mês.
  let [factor, resources, unit] = [new Decimal(1), balance, new Decimal(0)];
  income.forEach((earned, t) => {
    const next = wealth[t]!.times(growth).plus(earned).plus(once[t]!).minus(expense[t]!);
    if (next.lt(0)) out ??= t;
    wealth.push(Decimal.max(0, next));
    factor = factor.div(growth);
    resources = resources.plus(earned.plus(once[t]!).times(factor));
    unit = unit.plus(factor);
  });
  const constant = resources.div(unit);
  const theory = [balance];
  income.forEach((earned, t) => theory.push(theory[t]!.times(growth).plus(earned).plus(once[t]!).minus(constant)));
  return { wealth, out, theory: { expense: constant, wealth: theory } };
}
