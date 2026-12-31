import { contribution, type Objective, type RetirementPlan, retirementProblem } from "@finapp/core";
import { Decimal } from "decimal.js";
import { sameSource, type Reserve, type ReserveOption } from "./reserve";
import { type Measured, monthsOf, NO_PLAN, type Scenario, usedRates } from "./retirement";

// Objetivos com valor e prazo: quanto falta e quanto guardar por mês até a data. Tudo em dinheiro de hoje.
export interface ObjectiveRow {
  objective: Objective;
  past: boolean; // a data já passou: não entra em nenhuma soma
  missing: Decimal; // custo menos o separado, hoje
  perMonth: (Decimal | null)[]; // um por cenário; null = é para este mês e falta dinheiro
}
export interface ObjectivesView {
  names: Scenario["name"][];
  rows: ObjectiveRow[];
  total: Decimal[]; // por cenário, enquanto todos os objetivos correm
  saved: Decimal;
}
export function objectivesView(plan: RetirementPlan, known: Measured, on: string): ObjectivesView {
  const readable = retirementProblem({ ...NO_PLAN, rates: plan.rates }) === null; // rendimento escrito errado: o outro cartão explica, e aqui vale o medido
  const rates = usedRates(readable ? plan : { ...plan, rates: NO_PLAN.rates }, known);
  const rows = plan.objectives.map((objective) => {
    const months = monthsOf(objective.by) - monthsOf(on);
    const [cost, saved] = [new Decimal(objective.cost), new Decimal(objective.saved)];
    return { objective, past: months < 0, missing: Decimal.max(0, cost.minus(saved)), perMonth: months < 0 ? [] : rates.map(({ percent }) => contribution({ goal: cost, balance: saved, percent, months })) };
  });
  const active = rows.filter((r) => !r.past);
  return {
    names: rates.map((r) => r.name), rows,
    // O centavo de cada um vai para cima, como na tela: a soma bate com as parcelas.
    total: rates.map((_, i) => active.reduce((s, r) => s.plus((r.perMonth[i] ?? new Decimal(0)).toDecimalPlaces(2, Decimal.ROUND_UP)), new Decimal(0))),
    saved: active.reduce((s, r) => s.plus(r.objective.saved), new Decimal(0)),
  };
}

// O dinheiro que pode estar separado para objetivos: tudo o que há nas contas e nos investimentos, menos a reserva de emergência.
export const outsideReserve = (options: readonly ReserveOption[], reserve: Reserve) =>
  options.filter((o) => !reserve.sources.some((s) => sameSource(s, o))).reduce((s, o) => s.plus(o.value), new Decimal(0));
