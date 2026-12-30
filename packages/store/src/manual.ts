import type { DatabaseSync } from "node:sqlite";
import { type BudgetCell, cellKey, money } from "@finapp/core";
import { loadCells } from "./budget.js";
import { loadCategories } from "./categories.js";
import { lastClosedMonth } from "./closedMonth.js";

// Aceita 1234, 1234,00 e 1.234,00. "1.234" é recusado: tanto pode ser 1234 quanto 1,234.
export const isTypedAmount = (text: string) => /^-?(\d+([.,]\d{1,2})?|\d{1,3}(\.\d{3})+,\d{2})$/.test(text);

// Valor digitado pelo usuário: vence qualquer importação, passada ou futura (provenance = manual).
// Em categoria de despesa, é a parte paga pela conta; as compras de cartão continuam somando.
export function setManualCell(
  db: DatabaseSync,
  input: { category: string; month: string; amount: string },
  commit: boolean,
  now = new Date(),
): { previous: BudgetCell | null; cell: BudgetCell } {
  const hits = loadCategories(db).filter((c) => c.id === input.category || c.name === input.category);
  if (hits.length !== 1) throw new Error(`categoria ${hits.length === 0 ? "inexistente" : "ambígua (use o id)"}: ${input.category}`);
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(input.month);
  if (!m) throw new Error("mês inválido: use AAAA-MM");
  if (!isTypedAmount(input.amount)) throw new Error("valor inválido: use, por exemplo, 1.234,00");
  const decimal = input.amount.includes(",") ? input.amount.replaceAll(".", "").replace(",", ".") : input.amount;

  const [year, month] = [Number(m[1]), Number(m[2])];
  const closed = lastClosedMonth(now);
  // Saldo investido é medido no dia: vale já no mês corrente, o seguinte ao último fechado.
  const monthsAfterClosed = (year - closed.year) * 12 + month - closed.month;
  const isClosed = monthsAfterClosed <= (hits[0]!.kind === "investBalance" ? 1 : 0);
  const cell: BudgetCell = {
    year, month, categoryId: hits[0]!.id, amount: money(decimal, "BRL"),
    provenance: "manual", status: isClosed ? "realized" : "projected",
  };
  const previous = loadCells(db).get(cellKey(cell)) ?? null;
  if (commit) {
    db.prepare(
      `INSERT INTO budget_cell (year, month, category_id, amount, currency, provenance, status, import_batch_id)
       VALUES (?, ?, ?, ?, 'BRL', 'manual', ?, NULL)
       ON CONFLICT (year, month, category_id) DO UPDATE SET amount = excluded.amount, currency = 'BRL',
         provenance = 'manual', status = excluded.status, import_batch_id = NULL`,
    ).run(year, month, cell.categoryId, cell.amount.amount.toString(), cell.status);
  }
  return { previous, cell };
}

// Apaga só o valor digitado: a célula volta a ficar vazia (sem dado), não zero. O importado que ele
// substituiu não volta sozinho. false se não havia valor digitado.
export function clearManualCell(db: DatabaseSync, categoryId: string, month: string): boolean {
  return db.prepare("DELETE FROM budget_cell WHERE category_id = ? AND year = ? AND month = ? AND provenance = 'manual'")
    .run(categoryId, Number(month.slice(0, 4)), Number(month.slice(5))).changes === 1;
}
