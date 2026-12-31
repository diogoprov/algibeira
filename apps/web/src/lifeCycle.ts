import { type LifeCycle, lifeCycle, lifeFlows, type RetirementPlan } from "@finapp/core";
import { Decimal } from "decimal.js";
import type { MonthlySpending } from "./reserve";
import { monthsOf, type RetirementView, type Scenario } from "./retirement";

// O ciclo financeiro de vida em cada cenário da calculadora de retirada, e os pontos do gráfico: hoje, cada aniversário e a idade final.
export interface LifePoint { months: number; income: Decimal; expense: Decimal; wealth: Decimal; theory: Decimal } // `months` = idade em meses
export interface LifeScenario extends Pick<Scenario, "name" | "percent"> { out: number | null; left: Decimal; expense: Decimal; debt: boolean; points: LifePoint[] } // `out` = idade em meses; `expense` = a da teoria
export type LifeView = { status: "problem"; message: string } | { status: "ok"; work: Decimal; scenarios: LifeScenario[] };

export function lifeView(plan: RetirementPlan, view: Extract<RetirementView, { status: "ok" }>, spending: MonthlySpending, on: string): LifeView {
  const { age, balance, monthly } = view;
  const until = plan.untilAge! * 12 - age;
  // A renda do trabalho paga o mês típico e a aplicação: assim o patrimônio ao parar é o mesmo da calculadora de retirada.
  const work = spending.total.plus(monthly);
  const flows = lifeFlows({
    spending: spending.total, work, stop: view.start - age, until, pension: new Decimal(plan.pension ?? 0), pensionFrom: (plan.pensionAge ?? 0) * 12 - age,
    changes: [
      ...plan.changes.map((c) => ({ at: monthsOf(c.from) - monthsOf(on), kind: c.kind, amount: new Decimal(c.amount) })),
      ...plan.objectives.map((o) => ({ at: monthsOf(o.by) - monthsOf(on), kind: "once" as const, amount: new Decimal(o.cost).neg() })), // o já separado está no patrimônio
    ],
  });
  if (flows.expense.some((v) => v.lt(0))) return { status: "problem", message: "As mudanças deixam a despesa abaixo de zero. Confira os valores." };
  if (flows.income.some((v) => v.lt(0))) return { status: "problem", message: "As mudanças deixam a renda abaixo de zero. Confira os valores." };
  const marks = Array.from({ length: until + 1 }, (_, t) => t).filter((t) => t === 0 || (age + t) % 12 === 0);
  const scenarios = view.scenarios.map(({ name, percent }) => {
    const l: LifeCycle = lifeCycle(balance, percent, flows);
    return {
      name, percent, out: l.out === null ? null : age + l.out, left: l.wealth.at(-1)!, expense: l.theory.expense, debt: l.theory.wealth.some((w) => w.lt("-0.005")),
      // No fim não há mês seguinte: renda e despesa são as do último mês.
      points: marks.map((t) => ({ months: age + t, income: flows.income[Math.min(t, until - 1)]!, expense: flows.expense[Math.min(t, until - 1)]!, wealth: l.wealth[t]!, theory: l.theory.wealth[t]! })),
    };
  });
  return { status: "ok", work, scenarios };
}
