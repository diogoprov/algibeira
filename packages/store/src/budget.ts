import type { DatabaseSync } from "node:sqlite";
import {
  type BudgetCell,
  cellKey,
  type CellStatus,
  type Currency,
  money,
  type Provenance,
} from "@finapp/core";

interface CellRow {
  year: number;
  month: number;
  category_id: string;
  amount: string;
  currency: string;
  provenance: string;
  status: string;
}

export function loadCells(db: DatabaseSync): Map<string, BudgetCell> {
  const rows = db
    .prepare("SELECT year, month, category_id, amount, currency, provenance, status FROM budget_cell")
    .all() as unknown as CellRow[];
  return new Map(
    rows.map((r) => {
      const cell: BudgetCell = {
        year: r.year,
        month: r.month,
        categoryId: r.category_id,
        amount: money(r.amount, r.currency as Currency),
        provenance: r.provenance as Provenance,
        status: r.status as CellStatus,
      };
      return [cellKey(cell), cell];
    }),
  );
}
