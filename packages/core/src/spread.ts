import { Decimal } from "decimal.js";
import { addMonths } from "./projection.js";
import { samePlace } from "./tag.js";

// Gasto grande fora das médias: o que volta todo ano conta em 12 partes, e o que foi só desta vez não conta.
// Muda médias, alertas e mês típico. O dinheiro continua saindo no mês em que saiu: Planilha, totais e projeção não mudam.

export type SpreadKind = "yearly" | "once";
export interface SpreadPart {
  readonly categoryId: string;
  readonly amount: string;
}
// Um valor que pode ser diluído: uma compra, ou o que a conta pagou numa categoria em um mês.
export interface SpreadValue {
  readonly txnId: number | null; // null = valor da Planilha
  readonly categoryId: string;
  readonly name: string; // como o banco escreve, para reconhecer o lugar; na Planilha, vazio
  readonly month: string; // AAAA-MM em que o dinheiro saiu
  readonly parts: readonly SpreadPart[]; // a compra dividida tem uma por categoria
}
export interface Spread {
  readonly txnId: number | null;
  readonly kind: SpreadKind;
  readonly from: string; // AAAA-MM
  readonly to: string; // último mês que conta
  readonly parts: readonly SpreadPart[];
}

const MONTHS = 12;
// Escolhas de projeto para dizer que um gasto anual voltou: de 10 a 14 meses depois, com valor até 30% diferente.
const [SOONEST, LATEST] = [10, 14];
const TOLERANCE = "0.3";

export const spreadTotal = (v: { readonly parts: readonly SpreadPart[] }): Decimal => v.parts.reduce((s, p) => s.plus(p.amount), new Decimal(0));

export const renewalMonths = (month: string): string[] => Array.from({ length: LATEST - SOONEST + 1 }, (_, i) => addMonths(month, SOONEST + i));

// `next` parece ser o gasto anual `v` pago de novo?
export function cameBack(v: SpreadValue, next: SpreadValue): boolean {
  if ((v.txnId === null) !== (next.txnId === null)) return false;
  const [before, after] = [spreadTotal(v), spreadTotal(next)];
  return (
    next.month >= addMonths(v.month, SOONEST) && next.month <= addMonths(v.month, LATEST) && before.gt(0) &&
    after.minus(before).abs().lte(before.times(TOLERANCE)) &&
    (v.txnId === null ? v.categoryId === next.categoryId : samePlace(v.name, next.name))
  );
}

// Quem renovou quem: cada pagamento renova só um gasto, o de valor mais próximo. Assim, duas apólices no mesmo lugar não se confundem.
export function renewals<A extends SpreadValue, B extends SpreadValue>(list: readonly A[], payments: readonly B[]): Map<A, B> {
  const gap = (a: A, b: B) => spreadTotal(b).minus(spreadTotal(a)).abs();
  const pairs = list.flatMap((a) => payments.filter((b) => cameBack(a, b)).map((b) => ({ a, b })));
  const found = new Map<A, B>();
  const used = new Set<B>();
  for (const { a, b } of pairs.sort((x, y) => gap(x.a, x.b).comparedTo(gap(y.a, y.b)) || x.b.month.localeCompare(y.b.month))) {
    if (found.has(a) || used.has(b)) continue;
    found.set(a, b);
    used.add(b);
  }
  return found;
}

// Até quando cada um conta. Pago de novo antes de completar 12 meses, o novo substitui o antigo, conte ele em partes ou inteiro
// (`answered`: todos os que o usuário já respondeu).
export function spreadPeriods<T extends SpreadValue & { readonly kind: SpreadKind }>(list: readonly T[], answered: readonly SpreadValue[] = list): (T & { from: string; to: string })[] {
  const next = renewals(list.filter((s) => s.kind === "yearly"), answered);
  return list.map((s) => {
    if (s.kind === "once") return { ...s, from: s.month, to: s.month };
    const renewed = next.get(s);
    const last = addMonths(s.month, MONTHS - 1);
    const until = renewed === undefined ? last : addMonths(renewed.month, -1);
    return { ...s, from: s.month, to: until < last ? until : last };
  });
}

// As 12 partes, em centavos, somam o valor exato.
const share = (amount: string, i: number): Decimal => {
  const upTo = (n: number) => new Decimal(amount).times(n).div(MONTHS).toDecimalPlaces(2);
  return upTo(i + 1).minus(upTo(i));
};
export interface SpreadShare {
  readonly month: string;
  readonly categoryId: string;
  readonly amount: Decimal;
}
export function spreadShares(s: Spread): SpreadShare[] {
  if (s.kind === "once") return [];
  return Array.from({ length: MONTHS }, (_, i) => ({ month: addMonths(s.from, i), i }))
    .filter((m) => m.month <= s.to)
    .flatMap(({ month, i }) => s.parts.map((p) => ({ month, categoryId: p.categoryId, amount: share(p.amount, i) })));
}

// Quanto os gastos anuais em vigor pesam por mês. Em vigor: já pago, num mês fechado, e ainda dentro dos 12 meses. O mês
// corrente não conta, para o gasto não sumir enquanto o novo pagamento não fecha.
export const inForce = (s: Spread, current: string): boolean => s.kind === "yearly" && s.from < current && s.to >= addMonths(current, -1);
export function yearlyPerMonth(spreads: readonly Spread[], current: string, includes: (categoryId: string) => boolean = () => true): Decimal {
  return spreads
    .filter((s) => inForce(s, current))
    .flatMap((s) => s.parts)
    .filter((p) => includes(p.categoryId))
    .reduce((sum, p) => sum.plus(p.amount), new Decimal(0))
    .div(MONTHS);
}
// O que tirar de um mês antes de procurar o típico.
export const spreadIn = (spreads: readonly Spread[], month: string, includes: (categoryId: string) => boolean = () => true): Decimal =>
  spreads.filter((s) => s.from === month).flatMap((s) => s.parts).filter((p) => includes(p.categoryId)).reduce((sum, p) => sum.plus(p.amount), new Decimal(0));
