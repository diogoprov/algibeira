import { kindOf, type CategoryKind, KINDS } from "./categories.js";
import { add, money, type Money } from "./money.js";

export type Provenance = "manual" | "import" | "rule";

// Projetado = plano ou previsão (ex.: parcela contratual, salário estimado).
// Realizado = o que de fato entrou ou saiu. Realizado substitui projetado (decisão de 20/12/2026).
export type CellStatus = "projected" | "realized";

// Uma célula da grade categoria × mês. Célula vazia NÃO existe como linha: ausência é NA,
// diferente de zero (um zero gravado é um zero real).
export interface BudgetCell {
  readonly year: number;
  readonly month: number; // 1–12
  readonly categoryId: string;
  readonly amount: Money;
  readonly provenance: Provenance;
  readonly status: CellStatus;
}

export function cellKey(c: Pick<BudgetCell, "year" | "month" | "categoryId">): string {
  return `${c.year}-${c.month}-${c.categoryId}`;
}

// Contagem e soma por tipo (prévia do orçado), na ordem de exibição; tipos sem célula ficam
// de fora. Soma em BRL: célula em outra moeda é erro (somar moedas exige câmbio explícito).
export function totalsByKind(cells: readonly BudgetCell[]): { kind: CategoryKind; n: number; sum: Money }[] {
  return KINDS.map((kind) => {
    const ofKind = cells.filter((c) => kindOf(c.categoryId) === kind);
    return { kind, n: ofKind.length, sum: ofKind.reduce((acc, c) => add(acc, c.amount), money("0", "BRL")) };
  }).filter((k) => k.n > 0);
}

// Soma das células de um tipo em um mês. Devolve também n, porque soma vazia (0) não é medida.
export function monthTotal(
  cells: Iterable<BudgetCell>,
  year: number,
  month: number,
  kind: CategoryKind,
): { total: Money; n: number } {
  let total = money("0", "BRL");
  let n = 0;
  for (const c of cells) {
    if (c.year !== year || c.month !== month) continue;
    if (kindOf(c.categoryId) !== kind) continue;
    total = add(total, c.amount);
    n += 1;
  }
  return { total, n };
}
