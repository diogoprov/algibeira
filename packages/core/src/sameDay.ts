import { Decimal } from "decimal.js";
import { addMonths } from "./projection.js";
import { median } from "./spending.js";
import { splitParts, type Transaction, type TransactionPart } from "./transactions.js";

// Compras no cartão no mês, ao lado das feitas até o mesmo dia dos meses anteriores. Vale a data da compra, não o mês da
// fatura: quase toda a fatura de um mês já foi comprada antes de ele começar, e a comparação por ela não diria nada.

export interface SameDay {
  until: string; // última compra do mês já no app, AAAA-MM-DD; os outros meses vão até esse dia
  total: string;
  before: string | null; // mês anterior; null = sem um mês inteiro para comparar
  usual: string | null; // mediana dos meses anteriores; null = menos de três
  usualMonths: number; // quantos meses havia para a mediana
  rose: { categoryId: string; now: string; before: string }[]; // as que mais subiram do mês anterior
  spread: string; // gastos diluídos, fora da conta, neste mês e no anterior
  spreadBefore: string | null; // null quando `before` é null
  cards: { account: string; last: string | null }[]; // última compra de cada cartão no mês; null = nenhuma
  newCards: string[]; // sem compra antes do mês anterior: parte da diferença pode vir só disso
}

// Escolhas de projeto.
const USUAL_MONTHS = 6;
const USUAL_MIN = 3;
const ROSE = 3;

type Purchase = Transaction & { readonly id?: number; readonly parts: readonly TransactionPart[] };
const total = (list: readonly Transaction[]) => list.reduce((s, t) => s.plus(t.amount.amount), new Decimal(0));

// `spreadIds`: compras diluídas pelo usuário. null = nenhuma compra do mês no app.
export function sameDay(txns: readonly Purchase[], spreadIds: ReadonlySet<number>, on: string): SameDay | null {
  const month = on.slice(0, 7);
  // Parcela 2 em diante é decisão de outro mês. Só reais, como nas outras análises de gasto.
  const bought = txns.filter((t) => t.account.startsWith("Cartão ") && t.date <= on && t.amount.currency === "BRL" && (t.installment === null || t.installment.n === 1));
  // Estorno abate do total, mas não é compra: não diz até quando o mês está no app.
  const purchases = bought.filter((t) => t.amount.amount.gt(0) && t.categoryId.startsWith("expense/"));
  const last = (list: readonly Purchase[]) => list.map((t) => t.date).filter((d) => d.startsWith(month)).sort().at(-1);
  const until = last(purchases);
  if (until === undefined) return null;

  const upTo = (m: string) => bought.filter((t) => t.date.startsWith(m) && t.date.slice(8) <= until.slice(8));
  const isSpread = (t: Purchase) => t.id !== undefined && spreadIds.has(t.id);
  const expenses = (list: readonly Purchase[]) => list.flatMap(splitParts).filter((t) => t.categoryId.startsWith("expense/"));
  const counted = (m: string) => expenses(upTo(m).filter((t) => !isSpread(t)));
  const leftOut = (m: string) => total(expenses(upTo(m).filter(isSpread))).toFixed(2);

  // O primeiro mês do histórico costuma começar no meio, e mês sem compra é mês não importado: nenhum dos dois serve.
  const months = new Set(purchases.map((t) => t.date.slice(0, 7)));
  const first = [...months].sort()[0]!;
  const usable = Array.from({ length: USUAL_MONTHS }, (_, i) => addMonths(month, -1 - i)).filter((m) => m > first && months.has(m));
  const previous = addMonths(month, -1);
  const now = counted(month);
  const before = usable.includes(previous) ? counted(previous) : null;

  const inCategory = (list: readonly Transaction[], id: string) => total(list.filter((t) => t.categoryId === id));
  const rose = before === null ? [] : [...new Set(now.map((t) => t.categoryId))]
    .map((categoryId) => ({ categoryId, now: inCategory(now, categoryId), before: inCategory(before, categoryId) }))
    .filter((c) => c.now.gt(c.before))
    .sort((a, b) => b.now.minus(b.before).comparedTo(a.now.minus(a.before)))
    .slice(0, ROSE)
    .map((c) => ({ ...c, now: c.now.toFixed(2), before: c.before.toFixed(2) }));

  const accounts = [...new Set(purchases.filter((t) => t.date >= previous).map((t) => t.account))].sort();
  const cards = accounts.map((account) => ({ account, last: last(purchases.filter((t) => t.account === account)) ?? null }));
  const newCards = before === null ? [] : accounts.filter((a) => !purchases.some((t) => t.account === a && t.date < previous));
  return {
    until, total: total(now).toFixed(2), before: before && total(before).toFixed(2),
    usual: usable.length < USUAL_MIN ? null : median(usable.map((m) => total(counted(m)))).toFixed(2), usualMonths: usable.length,
    rose, spread: leftOut(month), spreadBefore: before && leftOut(previous), cards, newCards,
  };
}
