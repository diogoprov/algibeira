import { type BudgetCell, type Category, kindOf, type Spread, spreadIn, spreadShares, today, yearlyPerMonth } from "@finapp/core";
import { Decimal } from "decimal.js";
import { isFixed } from "./freedom";
import type { BudgetResponse } from "./grid";
import { evened } from "./spreads";
import { doneTotal } from "./summary";

// Metas de custos fixos. "Fixo" é o mesmo da Liberdade financeira: a regra de cada categoria, em Ajustes. Resposta de GET /goals; `target` vazio = todos os custos fixos.
export interface SpendingGoal {
  target: string;
  amount: string;
}
export const goalLabel = (target: string) => target || "Todos os custos fixos";
const inTarget = (target: string) => (c: Category) => isFixed(c) && (target === "" || c.group === target);
export const fixedGroups = (categories: readonly Category[]) => [...new Set(categories.filter(isFixed).map((c) => c.group))];

export interface GoalStatus {
  target: string;
  goal: string;
  done: string; // o que já aconteceu
  spent: string | null; // com as previsões; null = nada lançado no mês
  percent: number | null; // da meta, inteiro, com as previsões
  realizedPercent: number | null; // só o que já aconteceu
  over: "passou" | "deve passar" | null; // "deve passar": só com o que ainda é previsão
  excess: string; // quanto passa da meta; "0" se não passa
  yearly?: string; // parte do gasto que vem de um gasto anual diluído
  left: string; // quanto ainda cabe na meta, com as previsões; "0" se passa
}

// Gasto anual conta em 12 partes: inteiro, estouraria a meta num mês e sumiria nos outros. O de só desta vez conta inteiro.
export function goalStatus(original: BudgetResponse, goals: readonly SpendingGoal[], month: number, current = today().slice(0, 7)): GoalStatus[] {
  const yearlySpreads = (original.spreads ?? []).filter((s) => s.kind === "yearly");
  const data = evened(original, current, yearlySpreads);
  const shares = yearlySpreads.flatMap(spreadShares).filter((s) => s.month === `${data.year}-${String(month).padStart(2, "0")}`);
  return goals.flatMap(({ target, amount }): GoalStatus[] => {
    const ids = new Set(data.categories.filter(inTarget(target)).map((c) => c.id));
    if (ids.size === 0) return []; // o grupo deixou de existir
    const cells = data.cells.filter((c) => c.month === month && ids.has(c.categoryId));
    if (cells.length === 0) return [{ target, goal: amount, done: "0", spent: null, percent: null, realizedPercent: null, over: null, excess: "0", left: amount }];
    const add = (list: typeof cells) => list.reduce((s, c) => s.plus(c.amount), new Decimal(0));
    const [spent, realized] = [add(cells), doneTotal(cells)];
    const over = realized.gt(amount) ? "passou" : spent.gt(amount) ? "deve passar" : null;
    const yearly = shares.filter((s) => ids.has(s.categoryId)).reduce((s, x) => s.plus(x.amount), new Decimal(0));
    const percent = (v: Decimal) => v.div(amount).times(100).toDecimalPlaces(0, Decimal.ROUND_DOWN).toNumber();
    return [{
      target, goal: amount, done: realized.toString(), spent: spent.toString(), over,
      percent: percent(spent), realizedPercent: percent(realized),
      excess: over === null ? "0" : (over === "passou" ? realized : spent).minus(amount).toString(),
      ...(yearly.isZero() ? {} : { yearly: yearly.toString() }),
      left: over === null ? new Decimal(amount).minus(spent).toString() : "0",
    }];
  });
}

// Cor do velocímetro, pela posição do ponteiro (com as previsões): amarelo de 80% da meta até ela, vermelho depois.
export const NEAR_GOAL = 80;
export function gaugeTone(g: Pick<GoalStatus, "over" | "percent">): "is-over" | "is-near" | "" {
  return g.over ? "is-over" : (g.percent ?? 0) >= NEAR_GOAL ? "is-near" : "";
}

// Velocímetro: meia-volta de 0 a 150% da meta. Ponto a `r` do centro, com y para baixo, como no SVG.
const GAUGE_MAX = 150;
export function gaugePoint(percent: number, r: number): [number, number] {
  const angle = Math.PI * (Math.max(0, Math.min(GAUGE_MAX, percent)) / GAUGE_MAX);
  return [-r * Math.cos(angle), -r * Math.sin(angle)];
}

// Mês típico: mediana dos até 12 meses fechados mais recentes. Serve de referência ao escolher a meta; um mês
// muito caro não a puxa. Gasto diluído conta como na reserva de emergência. Mês sem nenhum lançamento do grupo conta como zero.
export function typicalMonth(cells: readonly BudgetCell[], categories: readonly Category[], target: string, current: string, spreads: readonly Spread[] = []): string | null {
  const key = (c: BudgetCell) => `${c.year}-${String(c.month).padStart(2, "0")}`;
  const closed = cells.filter((c) => c.status === "realized" && kindOf(c.categoryId) === "expense" && key(c) < current);
  const months = [...new Set(closed.map(key))].sort().slice(-12);
  if (months.length === 0) return null;
  const ids = new Set(categories.filter(inTarget(target)).map((c) => c.id));
  const inIds = (id: string) => ids.has(id);
  const usual = median(months.map((m) => closed.filter((c) => key(c) === m && ids.has(c.categoryId)).reduce((s, c) => s.plus(c.amount.amount), new Decimal(0)).minus(spreadIn(spreads, m, inIds))));
  return new Decimal(usual).plus(yearlyPerMonth(spreads, current, inIds)).toFixed(2);
}

export function median(values: readonly Decimal[]): string {
  const sorted = [...values].sort((a, b) => a.comparedTo(b));
  const mid = Math.floor(sorted.length / 2);
  return (sorted.length % 2 ? sorted[mid]! : sorted[mid - 1]!.plus(sorted[mid]!).div(2)).toFixed(2);
}
