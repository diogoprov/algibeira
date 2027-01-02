import { addMonths, type BudgetCell, inForce, money, type Spread, spreadShares } from "@finapp/core";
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
  paid: boolean; // o dinheiro já saiu
  returned: { txnId: number | null; categoryId: string; month: string; name: string; amount: string } | null;
}
export type SpreadChoice = Spread["kind"] | "none" | null;
export type SpreadTarget = { txnId: number } | { categoryId: string; month: string };
export const targetOf = (s: { txnId: number | null; categoryId: string; month: string }): SpreadTarget => (s.txnId === null ? { categoryId: s.categoryId, month: s.month } : { txnId: s.txnId });
export const spreadName = (s: { name: string; categoryId: string }) => s.name || (categoryById(s.categoryId)?.name ?? s.categoryId);
export const SPREAD_LABEL = { yearly: "em 12 partes", once: "fora da média" } as const;

// O ano com cada gasto anual em 12 partes e sem os que foram só desta vez. `current` (AAAA-MM): a parte de um mês já chegado conta como paga.
export function evened(data: BudgetResponse, current: string, spreads: readonly (Spread & { paid: boolean })[] = data.spreads ?? []): BudgetResponse {
  const cells = new Map(data.cells.map((c) => [`${c.month}|${c.categoryId}`, c]));
  const expenses = new Set(data.categories.filter((c) => c.kind === "expense").map((c) => c.id));
  const spent = data.cells.filter((c) => expenses.has(c.categoryId));
  const filled = new Set(spent.map((c) => c.month)); // mês sem dado continua sem dado
  const real = new Set(spent.filter((c) => c.status === "realized").map((c) => c.month)); // e mês só com previsão, só com previsão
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
        return { ...c, amount: rest.toString(), ...(c.done !== undefined && s.paid && { done: new Decimal(c.done).minus(p.amount).toString() }) };
      });
    }
    for (const { month, categoryId, amount } of shares) {
      const happened = month <= current && s.paid;
      change(monthOf(month), categoryId, (c) => {
        const at = monthOf(month)!;
        const cell: GridCell = c ?? { month: at, categoryId, currency: "BRL", provenance: "rule", status: month < current && real.has(at) ? "realized" : "projected", amount: "0" };
        const total = { ...cell, amount: amount.plus(cell.amount).toString() };
        return cell.status === "realized" || !happened ? total : { ...total, done: amount.plus(cell.done ?? 0).toString() };
      });
    }
  }
  return { ...data, cells: [...cells.values()] };
}

// As células para as médias de vários meses: sem o que foi diluído e com 1/12 de cada gasto anual em vigor em todo mês fechado.
// Somar só os meses desde o pagamento faria a média de um gasto recente parecer menor do que ele pesa.
export function leveledCells(cells: readonly BudgetCell[], spreads: readonly Spread[], current: string): BudgetCell[] {
  const keyOf = (c: { year: number; month: number }) => `${c.year}-${String(c.month).padStart(2, "0")}`;
  const expenses = cells.filter((c) => c.categoryId.startsWith("expense/") && c.status === "realized" && keyOf(c) < current);
  const closed = [...new Map(expenses.map((c) => [keyOf(c), c])).values()];
  const cell = (at: { year: number; month: number }, categoryId: string, amount: Decimal): BudgetCell => ({ year: at.year, month: at.month, categoryId, amount: { ...money("0", "BRL"), amount }, provenance: "rule", status: "realized" });
  return [
    ...cells,
    ...spreads.flatMap((s) => s.parts.flatMap((p) => cells.filter((c) => keyOf(c) === s.from && c.categoryId === p.categoryId).map((c) => ({ ...cell(c, p.categoryId, new Decimal(p.amount).negated()), status: c.status })))),
    ...spreads.filter((s) => inForce(s, current)).flatMap((s) => s.parts.flatMap((p) => closed.map((c) => cell(c, p.categoryId, new Decimal(p.amount).div(12))))),
  ];
}

// As compras que entram na análise dos meses: as diluídas saem, e o gasto anual aparece como valor sem compra.
export const undilutedPurchases = (txns: readonly SplitTransaction[], spreads: readonly Spread[]): SplitTransaction[] =>
  txns.filter((t) => !spreads.some((s) => s.txnId !== null && s.txnId === t.id));

// Aviso do que ficou fora das médias de um período, ou vazio.
export function leftOut(spreads: readonly StoredSpread[], from: string, to: string): string {
  const once = spreads.filter((s) => s.kind === "once" && s.from >= from && s.from <= to && s.parts.length > 0);
  return once.length === 0 ? "" : `Fora da média, por escolha sua: ${list(once.map((s) => `${spreadName(s)} (${brl(s.amount)})`))}.`;
}
// O mesmo para o mês típico, mais o peso dos gastos anuais.
export const typicalNote = ({ yearly, months }: { yearly: Decimal; months: string[] }, spreads: readonly StoredSpread[]): string =>
  [yearly.gt(0) ? `Inclui ${brl(yearly.toFixed(2))} por mês de gastos anuais diluídos.` : "", months.length === 0 ? "" : leftOut(spreads, months[0]!, months.at(-1)!)].filter(Boolean).join(" ");
export const yearSpan = (year: number): [string, string] => [`${year}-01`, addMonths(`${year}-01`, 11)];
