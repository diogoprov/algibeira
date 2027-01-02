import { addMonths, type Spread, spreadShares } from "@finapp/core";
import { Decimal } from "decimal.js";
import { categoryById } from "./categoryList";
import { brl, list } from "./format";
import type { BudgetResponse, GridCell } from "./grid";
import type { SplitTransaction } from "./projection";

// Gastos diluídos na tela. O ano "nivelado" serve só às médias, aos alertas e às metas; o que mostra dinheiro saindo usa o original.

// Um item de GET /spreads, que também vem em GET /budget/:ano.
export interface StoredSpread extends Spread {
  id: number;
  categoryId: string;
  name: string; // vazio = valor da Planilha
  amount: string;
  returned: { txnId: number | null; categoryId: string; month: string; name: string; amount: string } | null;
}
export type SpreadChoice = Spread["kind"] | "none" | null;
export type SpreadTarget = { txnId: number } | { categoryId: string; month: string };
export const targetOf = (s: { txnId: number | null; categoryId: string; month: string }): SpreadTarget => (s.txnId === null ? { categoryId: s.categoryId, month: s.month } : { txnId: s.txnId });
export const spreadName = (s: { name: string; categoryId: string }) => s.name || (categoryById(s.categoryId)?.name ?? s.categoryId);
export const SPREAD_LABEL = { yearly: "em 12 partes", once: "fora da média" } as const;

// O ano com cada gasto anual em 12 partes e sem os que foram só desta vez. `current` (AAAA-MM): a parte de um mês já chegado conta como paga.
export function evened(data: BudgetResponse, current: string, spreads: readonly Spread[] = data.spreads ?? []): BudgetResponse {
  const cells = new Map(data.cells.map((c) => [`${c.month}|${c.categoryId}`, c]));
  const expenses = new Set(data.categories.filter((c) => c.kind === "expense").map((c) => c.id));
  const filled = new Set(data.cells.filter((c) => expenses.has(c.categoryId)).map((c) => c.month)); // mês sem dado continua sem dado
  const monthOf = (key: string) => (key.startsWith(`${data.year}-`) ? Number(key.slice(5)) : null);
  const change = (month: number | null, categoryId: string, next: (cell: GridCell | undefined) => GridCell | null) => {
    if (month === null || !filled.has(month)) return;
    const key = `${month}|${categoryId}`;
    const cell = next(cells.get(key));
    if (cell === null) cells.delete(key);
    else cells.set(key, cell);
  };
  for (const s of spreads) {
    const shares = spreadShares(s);
    for (const p of s.parts) {
      change(monthOf(s.from), p.categoryId, (c) => {
        if (!c) return null;
        const rest = new Decimal(c.amount).minus(p.amount);
        if (rest.isZero()) return null;
        // No mês aberto, só sai do que já aconteceu se ele mesmo já aconteceu.
        const done = c.done !== undefined && new Decimal(c.done).gte(p.amount) ? new Decimal(c.done).minus(p.amount).toString() : c.done;
        return { ...c, amount: rest.toString(), ...(done === undefined ? {} : { done }) };
      });
    }
    // O dinheiro já saiu? No mês do próprio pagamento, só se não sobrou previsão dele.
    const paid = (categoryId: string) => s.from < current || data.cells.some((c) => c.month === monthOf(s.from) && c.categoryId === categoryId && (c.status === "realized" || new Decimal(c.done ?? 0).gte(s.parts.find((p) => p.categoryId === categoryId)!.amount)));
    for (const { month, categoryId, amount } of shares) {
      const happened = month <= current && paid(categoryId);
      change(monthOf(month), categoryId, (c) => {
        const total = amount.plus(c?.amount ?? 0).toString();
        if (c?.status === "realized" || (!c && month < current)) return { ...(c ?? { month: monthOf(month)!, categoryId, currency: "BRL", provenance: "rule" }), status: "realized", amount: total };
        const done = new Decimal(c?.done ?? 0).plus(happened ? amount : 0);
        return { ...(c ?? { month: monthOf(month)!, categoryId, currency: "BRL", provenance: "rule" }), status: "projected", amount: total, ...(done.isZero() ? {} : { done: done.toString() }) };
      });
    }
  }
  return { ...data, cells: [...cells.values()] };
}

// As compras como contam nas médias: a anual vira uma parte em cada mês; a de só desta vez sai.
export const evenedTransactions = (txns: readonly SplitTransaction[], spreads: readonly Spread[]): SplitTransaction[] =>
  txns.flatMap((t) => {
    const s = spreads.find((x) => x.txnId !== null && x.txnId === t.id);
    if (!s) return [t];
    return spreadShares(s).map(({ month, categoryId, amount }) => ({ ...t, parts: [], categoryId, cashDate: `${month}-01`, amount: { ...t.amount, amount }, description: `${t.description}, parte de 12` }));
  });

// Aviso do que ficou fora das médias de um período, ou vazio.
export function leftOut(spreads: readonly StoredSpread[], from: string, to: string): string {
  const once = spreads.filter((s) => s.kind === "once" && s.from >= from && s.from <= to && s.parts.length > 0);
  return once.length === 0 ? "" : `Fora da média, por escolha sua: ${list(once.map((s) => `${spreadName(s)} (${brl(s.amount)})`))}.`;
}
// O mesmo para o mês típico, mais o peso dos gastos anuais.
export const typicalNote = ({ yearly, months }: { yearly: Decimal; months: string[] }, spreads: readonly StoredSpread[]): string =>
  [yearly.gt(0) ? `Inclui ${brl(yearly.toFixed(2))} por mês de gastos anuais diluídos.` : "", months.length === 0 ? "" : leftOut(spreads, months[0]!, months.at(-1)!)].filter(Boolean).join(" ");
export const yearSpan = (year: number): [string, string] => [`${year}-01`, addMonths(`${year}-01`, 11)];
