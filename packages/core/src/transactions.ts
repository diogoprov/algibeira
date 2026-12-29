import { type BudgetCell, cellKey } from "./budget.js";
import { add, type Money } from "./money.js";

// Lançamento individual. Datas em AAAA-MM-DD, sem fuso.
export interface Transaction {
  readonly account: string; // cartão ou conta de onde saiu
  readonly date: string; // data do lançamento na fonte (na parcela k, a data dessa parcela)
  readonly cashDate: string | null; // quando sai da conta (vencimento da fatura); null = não se sabe
  readonly amount: Money; // despesa positiva; estorno negativo
  readonly description: string;
  readonly categoryId: string;
  readonly installment: { readonly n: number; readonly of: number } | null;
}

// Chaves de dedupe: conta, data, valor, descrição normalizada, parcela e ordem de
// ocorrência, porque duas compras iguais no mesmo dia são duas compras.
export function dedupeKeys(txns: readonly Transaction[]): string[] {
  const seen = new Map<string, number>();
  return txns.map((t) => {
    const base = [
      t.account,
      t.date,
      t.amount.amount.toString(),
      t.amount.currency,
      t.description.trim().toLowerCase().replace(/\s+/g, " "),
      t.installment ? `${t.installment.n}/${t.installment.of}` : "",
    ].join("|");
    const occurrence = (seen.get(base) ?? 0) + 1;
    seen.set(base, occurrence);
    return `${base}|${occurrence}`;
  });
}

// Visão caixa: cada lançamento soma na célula do mês em que o dinheiro sai. A grade
// guarda só o que saiu da conta; o cartão é somado aqui, na leitura, e nunca gravado na célula.
// Sem data de caixa, o lançamento fica de fora (pendente). Mês ainda aberto = projetado.
export function addTransactions(
  cells: Iterable<BudgetCell>,
  txns: readonly Transaction[],
  closed: { year: number; month: number },
): BudgetCell[] {
  const grid = new Map([...cells].map((c) => [cellKey(c), c]));
  for (const t of txns) {
    if (t.cashDate === null) continue;
    const [year, month] = t.cashDate.split("-").map(Number) as [number, number];
    const isClosed = year < closed.year || (year === closed.year && month <= closed.month);
    const cell: BudgetCell = {
      year,
      month,
      categoryId: t.categoryId,
      amount: t.amount,
      provenance: "import",
      status: isClosed ? "realized" : "projected",
    };
    const current = grid.get(cellKey(cell));
    grid.set(
      cellKey(cell),
      current === undefined
        ? cell
        : {
            ...current,
            amount: add(current.amount, t.amount),
            status: current.status === "projected" ? "projected" : cell.status,
          },
    );
  }
  return [...grid.values()];
}
