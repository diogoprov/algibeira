import type { DatabaseSync } from "node:sqlite";
import { loadCategories } from "./categories.js";

// Meta de gasto por mês: de um grupo de despesa ou, com `target` vazio, de todos os custos fixos juntos.
export interface SpendingGoal {
  target: string;
  amount: string;
}
export class GoalError extends Error {}

export function loadGoals(db: DatabaseSync): SpendingGoal[] {
  return db.prepare("SELECT target, amount FROM spending_goal ORDER BY target").all().map((r) => ({ ...r })) as unknown as SpendingGoal[];
}

// A tela manda a lista inteira: quem não vier deixa de ter meta.
export function saveGoals(db: DatabaseSync, goals: readonly SpendingGoal[]): void {
  const groups = new Set(["", ...loadCategories(db).filter((c) => c.kind === "expense").map((c) => c.group)]);
  const valid = goals.every((g) => groups.has(g.target) && /^\d{1,9}\.\d{2}$/.test(g.amount) && !/^0+\.00$/.test(g.amount));
  if (!valid || new Set(goals.map((g) => g.target)).size !== goals.length) throw new GoalError("Confira as metas: use valores maiores que zero, como 1.234,00.");
  db.exec("BEGIN");
  try {
    db.exec("DELETE FROM spending_goal");
    const insert = db.prepare("INSERT INTO spending_goal (target, amount) VALUES (?, ?)");
    for (const g of goals) insert.run(g.target, g.amount);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
