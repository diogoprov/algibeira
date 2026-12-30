import type { DatabaseSync } from "node:sqlite";
import { type RetirementPlan, retirementProblem } from "@finapp/core";

// O que foi digitado na calculadora de retirada.
export class RetirementError extends Error {}

export function loadRetirement(db: DatabaseSync): RetirementPlan {
  const row = db.prepare("SELECT value FROM setting WHERE name = 'retirement'").get() as { value: string } | undefined;
  const empty: RetirementPlan = { birth: null, state: null, stopAge: null, untilAge: null, monthly: null, spending: null, income: null, pension: null, pensionAge: null, rates: [null, null, null], excluded: [], changes: [], objectives: [] };
  return row ? { ...empty, ...(JSON.parse(row.value) as Partial<RetirementPlan>) } : empty; // o que foi gravado antes de um campo existir não o traz
}

// A tela manda tudo. O que não dá para usar é recusado; o que falta preencher, não.
export function saveRetirement(db: DatabaseSync, plan: RetirementPlan): void {
  const problem = retirementProblem(plan);
  if (problem !== null) throw new RetirementError(problem);
  db.prepare("INSERT INTO setting (name, value) VALUES ('retirement', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value")
    .run(JSON.stringify(plan));
}
