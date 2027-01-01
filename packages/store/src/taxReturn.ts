import type { DatabaseSync } from "node:sqlite";
import { NO_TAX_RETURN, type TaxReturn, taxReturnProblem } from "@finapp/core";

// O que foi digitado em Simplificada ou completa, um conjunto por ano.
export class TaxReturnError extends Error {}

const key = (year: number) => `taxReturn/${year}`;

export function loadTaxReturn(db: DatabaseSync, year: number): TaxReturn {
  const row = db.prepare("SELECT value FROM setting WHERE name = ?").get(key(year)) as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as TaxReturn) : NO_TAX_RETURN;
}

// A tela manda tudo. O que não dá para usar é recusado; o que falta preencher, não.
export function saveTaxReturn(db: DatabaseSync, year: number, typed: TaxReturn): void {
  const problem = taxReturnProblem(typed);
  if (problem !== null) throw new TaxReturnError(problem);
  db.prepare("INSERT INTO setting (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").run(key(year), JSON.stringify(typed));
}
