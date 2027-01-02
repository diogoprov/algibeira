import { type CategoryKind, money, sum } from "@finapp/core";
import { Decimal } from "decimal.js";
import type { BudgetResponse } from "./grid";

// Resumos do Início e do Relatório a partir da resposta de GET /budget/:ano. Somas pela `sum` do core, que
// recusa misturar moedas (BRL + USD sem câmbio é erro, nunca soma silenciosa). Os valores saem
// como texto decimal; só o desenho do gráfico converte texto em número (posição de pixel).

type Cell = BudgetResponse["cells"][number];

function sumCells(cells: readonly Cell[]): Decimal {
  return sum(
    cells.map((c) => money(c.amount, c.currency)),
    "BRL",
  ).amount;
}

// Total de um tipo num mês. null = nenhuma célula no mês (NA), diferente de "0".
export interface MonthTotal {
  amount: string | null;
  projected: boolean; // alguma célula do total é projetada
  projectedAmount: string; // parte projetada do total ("0" se nenhuma)
}

const NA: MonthTotal = { amount: null, projected: false, projectedAmount: "0" };

// Todo o total é projeção (nada realizado).
export function allProjected(t: MonthTotal): boolean {
  return t.amount !== null && t.projected && new Decimal(t.projectedAmount).eq(t.amount);
}

// Parte realizada do total; null se não houver nada realizado.
export function realizedPart(t: MonthTotal): Decimal | null {
  if (t.amount === null || allProjected(t)) return null;
  return new Decimal(t.amount).minus(t.projectedAmount);
}

export interface MonthSummary {
  month: number; // 1–12
  income: MonthTotal;
  expense: MonthTotal;
  // Saldo investido no fim do mês: só quando TODAS as contas com saldo no ano têm célula no mês.
  // Faltando uma, o total cairia sem o dinheiro ter saído; então fica NA e `balanceMissing` diz qual.
  balance: MonthTotal;
  balanceMissing: string[];
  net: MonthTotal; // receita − despesa; NA se faltar uma das duas
}

// Quanto já aconteceu: o realizado e, no mês aberto, o que já foi comprado ou apareceu no extrato.
export const doneTotal = (cells: readonly Cell[]): Decimal =>
  sumCells(cells.flatMap((c) => (c.status === "realized" ? [c] : c.done === undefined ? [] : [{ ...c, amount: c.done }])));
export function doneInMonth(data: BudgetResponse, month: number, kind: "income" | "expense"): string {
  const ids = new Set(data.categories.filter((c) => c.kind === kind).map((c) => c.id));
  return doneTotal(data.cells.filter((c) => c.month === month && ids.has(c.categoryId))).toString();
}

export interface Part {
  name: string;
  amount: string;
}

function total(cells: readonly Cell[]): MonthTotal {
  if (cells.length === 0) return NA;
  const projected = cells.filter((c) => c.status === "projected");
  return {
    amount: sumCells(cells).toString(),
    projected: projected.length > 0,
    projectedAmount: sumCells(projected).toString(),
  };
}

export function monthSummaries(data: BudgetResponse): MonthSummary[] {
  const cat = new Map(data.categories.map((c) => [c.id, c]));
  const ofKind = (kind: CategoryKind) => data.cells.filter((c) => cat.get(c.categoryId)?.kind === kind);
  const accounts = [...new Set(ofKind("investBalance").map((c) => c.categoryId))];

  return Array.from({ length: 12 }, (_, i) => {
    const month = i + 1;
    const inMonth = (kind: CategoryKind) => ofKind(kind).filter((c) => c.month === month);
    const income = total(inMonth("income"));
    const expense = total(inMonth("expense"));
    const balanceCells = inMonth("investBalance");
    const missing = balanceCells.length === 0 ? [] : accounts.filter((a) => !balanceCells.some((c) => c.categoryId === a));
    const net: MonthTotal =
      income.amount === null || expense.amount === null
        ? NA
        : {
            amount: new Decimal(income.amount).minus(expense.amount).toString(),
            projected: income.projected || expense.projected,
            projectedAmount: new Decimal(income.projectedAmount).minus(expense.projectedAmount).toString(),
          };
    return {
      month,
      income,
      expense,
      balance: missing.length > 0 ? NA : total(balanceCells),
      balanceMissing: missing.map((id) => cat.get(id)?.name ?? id),
      net,
    };
  });
}

// Mês padrão do Início: o último com receita ou despesa realizada; senão, o primeiro com algum dado
// (no começo do ano só há projeção: abre em janeiro, não em dezembro).
export function defaultMonth(summaries: MonthSummary[]): number | null {
  const realized = summaries.filter((s) => realizedPart(s.income) !== null || realizedPart(s.expense) !== null);
  const any = summaries.filter((s) => s.income.amount ?? s.expense.amount ?? s.balance.amount);
  return (realized.at(-1) ?? any[0])?.month ?? null;
}

// Frase de abertura do Início: quanto sobrou ou faltou, contra o mês anterior e em relação à renda.
export interface MonthResult {
  title: string;
  amount: string | null; // sem sinal: o título diz se sobrou ou faltou
  change: string | null; // diferença para o mês anterior; null se um dos dois tem projeção ou falta dado
  spent: number | null; // gasto em % da renda, inteiro; null sem renda ou com gasto negativo
}

export function monthResult(s: MonthSummary, prior: MonthSummary | undefined): MonthResult {
  const { income, expense, net } = s;
  if (net.amount === null || income.amount === null || expense.amount === null) return { title: "Sobra do mês", amount: null, change: null, spent: null };
  const value = new Decimal(net.amount);
  const short = value.isNeg() && !value.isZero();
  const comparable = prior !== undefined && prior.net.amount !== null && !prior.net.projected && !net.projected;
  return {
    title: net.projected ? (short ? "Deve faltar no mês" : "Deve sobrar no mês") : short ? "Faltou no mês" : "Sobrou no mês",
    amount: value.abs().toString(),
    change: comparable ? value.minus(prior.net.amount!).toString() : null,
    spent: new Decimal(income.amount).lte(0) || new Decimal(expense.amount).isNeg() ? null : new Decimal(expense.amount).div(income.amount).times(100).toDecimalPlaces(0).toNumber(),
  };
}

// Soma por grupo ou por nome, maior primeiro; num mês ou (sem `month`) no ano todo. Partes sem
// célula ficam de fora; zero entra (é valor).
export function parts(data: BudgetResponse, kind: CategoryKind, by: "group" | "name", month?: number): Part[] {
  const cat = new Map(data.categories.map((c) => [c.id, c]));
  const byKey = new Map<string, Cell[]>();
  for (const c of data.cells) {
    const category = cat.get(c.categoryId);
    if (category?.kind !== kind || (month !== undefined && c.month !== month)) continue;
    byKey.set(category[by], [...(byKey.get(category[by]) ?? []), c]);
  }
  return [...byKey]
    .map(([name, cells]) => ({ name, total: sumCells(cells) }))
    .sort((a, b) => b.total.comparedTo(a.total))
    .map(({ name, total }) => ({ name, amount: total.toString() }));
}

// Último mês, até `month`, com saldo investido completo (o saldo não é lançado todo mês).
export function lastBalanceMonth(summaries: MonthSummary[], month: number): MonthSummary | null {
  return summaries.filter((s) => s.month <= month && s.balance.amount !== null).at(-1) ?? null;
}

// Saldo de cada conta no último mês completo dos anos dados. Em janeiro, ainda é o do ano anterior.
export function latestInvested(years: readonly BudgetResponse[]): Part[] {
  for (const data of [...years].sort((a, b) => b.year - a.year)) {
    const latest = lastBalanceMonth(monthSummaries(data), 12);
    if (latest) return parts(data, "investBalance", "name", latest.month);
  }
  return [];
}

// ── Resumo do ano ───────────────────────────────────────────────────────
// Só valores realizados, e só meses com receita E despesa realizadas: um mês com só um dos
// lados (ex.: despesa sem receita lançada) distorceria a taxa de poupança. Pelo mesmo motivo, mês
// com alguma parte ainda projetada fica fora até completar.
export interface YearSummary {
  months: number[]; // meses usados
  income: string;
  expense: string;
  net: string;
  savingsRate: string | null; // % com 1 casa; null se receita = 0 ou nenhum mês
}

export function yearSummary(summaries: MonthSummary[]): YearSummary {
  const complete = (t: MonthTotal) => realizedPart(t) !== null && !t.projected;
  const used = summaries.filter((s) => complete(s.income) && complete(s.expense));
  const income = used.reduce((acc, s) => acc.plus(realizedPart(s.income)!), new Decimal(0));
  const expense = used.reduce((acc, s) => acc.plus(realizedPart(s.expense)!), new Decimal(0));
  const net = income.minus(expense);
  return {
    months: used.map((s) => s.month),
    income: income.toString(),
    expense: expense.toString(),
    net: net.toString(),
    savingsRate: income.isZero() ? null : net.div(income).times(100).toFixed(1),
  };
}

// ── Detalhe de um grupo de despesa ─────────────────────────────────────
// Valor de cada item no mês e a média dos meses com valor REALIZADO (n informado). Projeção fica
// fora da média: é plano, não histórico.
export interface ItemDetail {
  name: string;
  amount: string | null; // no mês escolhido; null = sem dado
  projected: boolean; // o valor do mês é projetado
  mean: string | null; // média dos realizados, 2 casas; null se nenhum
  n: number;
}

// `even`: o ano com os gastos diluídos, só para a média.
export function groupDetail(data: BudgetResponse, group: string, month: number, even = data): ItemDetail[] {
  const cats = data.categories.filter((c) => c.kind === "expense" && c.group === group);
  const order = (d: ItemDetail) => new Decimal(d.amount ?? "-Infinity");
  return cats
    .filter((c) => data.cells.some((x) => x.categoryId === c.id))
    .map((c): ItemDetail => {
      const cells = data.cells.filter((x) => x.categoryId === c.id);
      const realized = even.cells.filter((x) => x.categoryId === c.id && x.status === "realized");
      const current = cells.find((x) => x.month === month);
      return {
        name: c.name,
        amount: current?.amount ?? null,
        projected: current?.status === "projected",
        mean: realized.length === 0 ? null : sumCells(realized).div(realized.length).toFixed(2),
        n: realized.length,
      };
    })
    .sort((a, b) => order(b).comparedTo(order(a)));
}

// ── Alertas de mês atípico ──────────────────────────────────────────────
// Despesa REALIZADA do mês acima de ALERT_FACTOR × a mediana das despesas realizadas do ano.
// Mediana (não média) para um mês extremo não puxar a própria régua; projeção fica de fora, para
// não acusar um mês que ainda nem aconteceu. Aponta o maior item do mês.
export const ALERT_FACTOR = 1.5;

export interface Alert {
  month: number;
  expense: string;
  median: string;
  ratio: string; // 1 casa
  topItem: Part;
}

export function expenseAlerts(data: BudgetResponse, summaries: MonthSummary[]): Alert[] {
  const realized = summaries
    .map((s) => ({ month: s.month, value: realizedPart(s.expense) }))
    .filter((r): r is { month: number; value: Decimal } => r.value !== null);
  if (realized.length < 3) return []; // poucos meses: mediana não diz nada
  const sorted = realized.map((r) => r.value).sort((a, b) => a.comparedTo(b));
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid]! : sorted[mid - 1]!.plus(sorted[mid]!).div(2);
  if (median.lte(0)) return [];
  const realizedOnly: BudgetResponse = { ...data, cells: data.cells.filter((c) => c.status === "realized") };
  return realized
    .filter((r) => r.value.gt(median.times(ALERT_FACTOR)))
    .map((r) => ({
      month: r.month,
      expense: r.value.toString(),
      median: median.toFixed(2),
      ratio: r.value.div(median).toFixed(1),
      topItem: parts(realizedOnly, "expense", "name", r.month)[0]!,
    }));
}

// ── Demonstrativo do mês ────────────────────────────────────────────────
// Resultado do mês no formato de uma DRE: receitas e despesas por grupo, resultado e taxa de
// poupança, comparados com o mês anterior e com o orçado congelado. Valores sem dado são null
// (NA), nunca zero. Variação em % só quando a base existe e não é zero.
// Variação relevante: |Δ| ≥ MATERIAL_PCT % e ≥ R$ MATERIAL_BRL (as duas), para não destacar nem
// R$ 30 que dobraram nem R$ 600 num grupo de R$ 50 mil.
export const MATERIAL_PCT = 25;
export const MATERIAL_BRL = 500;

export interface StatementLine {
  label: string;
  current: string | null;
  projected: boolean; // o valor do mês tem parte projetada
  prior: string | null; // mês anterior
  priorProjected: boolean;
  delta: string | null; // current − prior
  deltaPct: string | null; // 1 casa
  plan: string | null; // orçado congelado
  planDelta: string | null; // current − plan
  material: boolean;
}

export interface Statement {
  income: StatementLine[]; // grupos
  incomeTotal: StatementLine;
  expense: StatementLine[];
  expenseTotal: StatementLine;
  net: StatementLine; // receita − despesa
  savingsRate: { current: string | null; prior: string | null }; // % com 1 casa
  hasPlan: boolean;
}

export function monthStatement(data: BudgetResponse, month: number): Statement {
  const cat = new Map(data.categories.map((c) => [c.id, c]));
  const planCells: Cell[] = data.plan.map((p) => ({ ...p, provenance: "plan", status: "projected" }));
  const pick = (cells: readonly Cell[], m: number, kind: CategoryKind, group?: string) =>
    cells.filter((c) => {
      const k = cat.get(c.categoryId);
      return c.month === m && k?.kind === kind && (group === undefined || k.group === group);
    });
  const value = (cells: readonly Cell[]) => (cells.length === 0 ? null : sumCells(cells));

  const line = (label: string, cur: readonly Cell[], prior: readonly Cell[], plan: readonly Cell[]): StatementLine => {
    const c = value(cur);
    const p = month > 1 ? value(prior) : null;
    const o = value(plan);
    const delta = c !== null && p !== null ? c.minus(p) : null;
    const deltaPct = delta !== null && p !== null && !p.isZero() ? delta.div(p.abs()).times(100) : null;
    return {
      label,
      current: c?.toString() ?? null,
      projected: cur.some((x) => x.status === "projected"),
      prior: p?.toString() ?? null,
      priorProjected: p !== null && prior.some((x) => x.status === "projected"),
      delta: delta?.toString() ?? null,
      deltaPct: deltaPct?.toFixed(1) ?? null,
      plan: o?.toString() ?? null,
      planDelta: c !== null && o !== null ? c.minus(o).toString() : null,
      material: delta !== null && deltaPct !== null && delta.abs().gte(MATERIAL_BRL) && deltaPct.abs().gte(MATERIAL_PCT),
    };
  };

  const section = (kind: CategoryKind) => {
    const groups = [...new Set(data.categories.filter((c) => c.kind === kind).map((c) => c.group))];
    const lines = groups
      .map((g) =>
        line(g, pick(data.cells, month, kind, g), pick(data.cells, month - 1, kind, g), pick(planCells, month, kind, g)),
      )
      .filter((l) => l.current !== null || l.prior !== null || l.plan !== null);
    const total = line("Total", pick(data.cells, month, kind), pick(data.cells, month - 1, kind), pick(planCells, month, kind));
    // Orçado parcial: comparar o total realizado com a soma de só alguns grupos orçados inventaria
    // um desvio. O total só tem orçado se todo grupo com valor no mês tiver orçado.
    const complete = lines.every((l) => l.current === null || l.plan !== null);
    return { lines, total: complete ? total : { ...total, plan: null, planDelta: null } };
  };

  const inc = section("income");
  const exp = section("expense");
  const minus = (a: string | null, b: string | null) => (a === null || b === null ? null : new Decimal(a).minus(b));
  const curNet = minus(inc.total.current, exp.total.current);
  const priorNet = minus(inc.total.prior, exp.total.prior);
  const planNet = minus(inc.total.plan, exp.total.plan);
  const netDelta = curNet !== null && priorNet !== null ? curNet.minus(priorNet) : null;
  const netPct = netDelta !== null && priorNet !== null && !priorNet.isZero() ? netDelta.div(priorNet.abs()).times(100) : null;
  const rate = (net: Decimal | null, income: string | null) =>
    net === null || income === null || new Decimal(income).isZero() ? null : net.div(income).times(100).toFixed(1);

  return {
    income: inc.lines,
    incomeTotal: { ...inc.total, label: "Receita total" },
    expense: exp.lines,
    expenseTotal: { ...exp.total, label: "Despesa total" },
    net: {
      label: "Resultado (receita − despesa)",
      current: curNet?.toString() ?? null,
      projected: inc.total.projected || exp.total.projected,
      prior: priorNet?.toString() ?? null,
      priorProjected: inc.total.priorProjected || exp.total.priorProjected,
      delta: netDelta?.toString() ?? null,
      deltaPct: netPct?.toFixed(1) ?? null,
      plan: planNet?.toString() ?? null,
      planDelta: curNet !== null && planNet !== null ? curNet.minus(planNet).toString() : null,
      material: netDelta !== null && netPct !== null && netDelta.abs().gte(MATERIAL_BRL) && netPct.abs().gte(MATERIAL_PCT),
    },
    savingsRate: { current: rate(curNet, inc.total.current), prior: rate(priorNet, inc.total.prior) },
    hasPlan: data.plan.some((p) => p.month === month),
  };
}
