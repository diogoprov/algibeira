import type { DatabaseSync } from "node:sqlite";
import type { BudgetCell } from "@finapp/core";
import { loadCells } from "./budget.js";

// Orçado congelado (decisão de 20/12/2026). Hoje o realizado substitui o projetado na grade, e o
// plano se perderia. Congelar copia a projeção de um ano para plan_cell UMA vez; depois disso o
// orçado do ano não muda, e cada realizado é comparado com ele. Só células projetadas entram:
// realizado não é plano.

export type FreezeOutcome =
  | { status: "exists"; frozenAt: string; n: number }
  | { status: "preview" | "frozen"; cells: BudgetCell[] };

export function freezePlan(db: DatabaseSync, year: number, commit: boolean, now = new Date()): FreezeOutcome {
  const existing = db
    .prepare("SELECT min(frozen_at) AS frozenAt, count(*) AS n FROM plan_cell WHERE year = ?")
    .get(year) as { frozenAt: string | null; n: number };
  if (existing.frozenAt !== null) return { status: "exists", frozenAt: existing.frozenAt, n: existing.n };

  const cells = [...loadCells(db).values()].filter((c) => c.year === year && c.status === "projected");
  if (!commit || cells.length === 0) return { status: "preview", cells };

  const insert = db.prepare(
    "INSERT INTO plan_cell (year, month, category_id, amount, currency, frozen_at) VALUES (?, ?, ?, ?, ?, ?)",
  );
  db.exec("BEGIN");
  try {
    for (const c of cells) {
      insert.run(c.year, c.month, c.categoryId, c.amount.amount.toString(), c.amount.currency, now.toISOString());
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return { status: "frozen", cells };
}

export interface PlanRow {
  month: number;
  categoryId: string;
  amount: string;
  currency: string;
}

export function loadPlan(db: DatabaseSync, year: number): PlanRow[] {
  return db
    .prepare(
      `SELECT month, category_id AS categoryId, amount, currency FROM plan_cell
       WHERE year = ? ORDER BY month, category_id`,
    )
    .all(year) as unknown as PlanRow[];
}
