import { Decimal } from "decimal.js";
import type { AccountPosition } from "./netWorth";

// Divisão da carteira por classe contra a meta do usuário. Só conta: não diz onde investir.
export interface AssetClass {
  account: string;
  asset: string;
  className: string;
}
export interface ClassGoal {
  className: string;
  percent: string;
}
export interface Allocation {
  classes: AssetClass[];
  goals: ClassGoal[];
}

// A posição da XP traz a classe no fim do nome ("VALE3 · Ações"). Em outras contas, o que vem depois do
// ponto é o nome do ativo, por isso só vale o que está nesta lista.
export const KNOWN_CLASSES = ["Ações", "Caixa", "COE", "Fundos de Investimentos", "Fundos Imobiliários", "Previdência Privada", "Renda Fixa", "Tesouro Direto"];
export function defaultClass(asset: string): string | null {
  const name = asset.split(" · ").at(-1)!;
  if (name === "Proventos a receber") return "Caixa";
  return KNOWN_CLASSES.includes(name) ? name : null;
}

export interface ClassedAsset {
  account: string;
  asset: string;
  value: Decimal; // em reais
  className: string | null; // null = falta classificar
}

// Última posição de cada conta, em reais. Conta em dólar sem a taxa do mês fica de fora e é avisada.
export function classedAssets(positions: readonly AccountPosition[], classes: readonly AssetClass[]): { assets: ClassedAsset[]; noRate: string[] } {
  const assets = positions.flatMap((p) => {
    if (p.brl === null || new Decimal(p.total).isZero()) return [];
    const rate = new Decimal(p.brl).div(p.total);
    return p.assets.map((a) => ({
      account: p.account, asset: a.name, value: rate.times(a.value),
      className: classes.find((c) => c.account === p.account && c.asset === a.name)?.className ?? defaultClass(a.name),
    }));
  });
  return { assets, noRate: positions.filter((p) => p.brl === null).map((p) => p.account) };
}

export interface ClassRow {
  className: string | null;
  value: string;
  percent: string;
  goal: string | null; // null = não há metas
  gap: string | null; // reais até a meta: positivo = falta; negativo = passa
}

// Com metas, classe sem meta vale 0%, porque as metas somam 100%. Da maior para a menor; sem classe, no fim.
export function allocationRows(assets: readonly ClassedAsset[], goals: readonly ClassGoal[]): ClassRow[] {
  const total = assets.reduce((s, a) => s.plus(a.value), new Decimal(0));
  if (total.lte(0)) return [];
  const names = [...new Set([...assets.map((a) => a.className), ...goals.map((g) => g.className)])];
  return names
    .map((className) => ({ className, value: assets.filter((a) => a.className === className).reduce((s, a) => s.plus(a.value), new Decimal(0)) }))
    .sort((a, b) => Number(a.className === null) - Number(b.className === null) || b.value.comparedTo(a.value))
    .map(({ className, value }) => {
      const goal = goals.length === 0 || className === null ? null : (goals.find((g) => g.className === className)?.percent ?? "0");
      return {
        className, value: value.toFixed(2), percent: value.div(total).times(100).toFixed(1), goal,
        gap: goal === null ? null : total.times(goal).div(100).minus(value).toFixed(2),
      };
    });
}

// Classe com a maior distância, em reais, abaixo da meta. null = nenhuma abaixo.
export function furthestBelow(rows: readonly ClassRow[]): ClassRow | null {
  const below = rows.filter((r) => r.gap !== null && new Decimal(r.gap).gt(0));
  return below.length === 0 ? null : below.reduce((a, b) => (new Decimal(b.gap!).gt(a.gap!) ? b : a));
}

// Cor de cada classe com valor (1 a 8, da paleta). As conhecidas têm cor fixa; as do usuário ocupam, em ordem
// alfabética, as cores de conhecidas que não estão na carteira. Sem classe ou sem cor livre: null (cinza).
export function classSlots(rows: readonly ClassRow[]): Map<string | null, number | null> {
  const held = rows.filter((r) => new Decimal(r.value).gt(0)).map((r) => r.className);
  const free = KNOWN_CLASSES.flatMap((c, i) => (held.includes(c) ? [] : [i + 1]));
  const own = held.filter((c) => c !== null && !KNOWN_CLASSES.includes(c)).sort((a, b) => a!.localeCompare(b!, "pt-BR"));
  return new Map(held.map((c) => {
    if (c === null) return [c, null];
    const known = KNOWN_CLASSES.indexOf(c);
    return [c, known >= 0 ? known + 1 : (free[own.indexOf(c)] ?? null)];
  }));
}
