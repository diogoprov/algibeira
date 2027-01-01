import type { DatabaseSync } from "node:sqlite";
import { NO_PROTECTION, type ProtectionPlan, protectionProblem } from "@finapp/core";

// O que foi digitado em Riscos e proteção.
export class ProtectionError extends Error {}

export function loadProtection(db: DatabaseSync): ProtectionPlan {
  const row = db.prepare("SELECT value FROM setting WHERE name = 'protection'").get() as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as ProtectionPlan) : NO_PROTECTION;
}

// A tela manda tudo. O que não dá para usar é recusado; o que falta preencher, não.
export function saveProtection(db: DatabaseSync, plan: ProtectionPlan): void {
  const problem = protectionProblem(plan);
  if (problem !== null) throw new ProtectionError(problem);
  db.prepare("INSERT INTO setting (name, value) VALUES ('protection', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").run(JSON.stringify(plan));
}
