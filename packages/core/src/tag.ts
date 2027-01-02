import { type Currency, type Money, sum } from "./money.js";
import type { Transaction } from "./transactions.js";

// Marcadores: um rótulo do usuário que cruza categorias, como uma viagem. Só somam; não mudam orçamento, média nem projeção.

// Gasto positivo, devolução negativa. As partes somam o valor do item.
export interface TagItem {
  readonly amount: Money;
  readonly shares: readonly { readonly categoryId: string | null; readonly amount: Money }[];
}
export interface TagTotal {
  readonly currency: Currency;
  readonly spent: string;
  readonly returned: string; // positivo
  readonly net: string;
  readonly categories: { readonly categoryId: string | null; readonly amount: string }[]; // líquido, do maior para o menor
}

// Um total por moeda: converter exigiria inventar o câmbio da compra.
export function tagTotals(items: readonly TagItem[]): TagTotal[] {
  return (["BRL", "USD"] as const).flatMap((currency) => {
    const own = items.filter((i) => i.amount.currency === currency);
    if (own.length === 0) return [];
    const total = (list: readonly { amount: Money }[]) => sum(list.map((i) => i.amount), currency).amount;
    const shares = own.flatMap((i) => i.shares);
    const categories = [...new Set(shares.map((s) => s.categoryId))]
      .map((categoryId) => ({ categoryId, amount: total(shares.filter((s) => s.categoryId === categoryId)) }))
      .sort((a, b) => b.amount.comparedTo(a.amount));
    return [{
      currency,
      spent: total(own.filter((i) => i.amount.amount.gt(0))).toFixed(2),
      returned: total(own.filter((i) => i.amount.amount.lt(0))).negated().toFixed(2),
      net: total(own).toFixed(2),
      categories: categories.map((c) => ({ ...c, amount: c.amount.toFixed(2) })),
    }];
  });
}

type Purchase = Pick<Transaction, "account" | "date" | "amount" | "description" | "installment"> & { readonly bankDescription?: string | null };

// A data de cada parcela anda um mês por vez; aqui ela volta para a da compra.
function purchaseDay(t: Purchase): number {
  const [y, m, d] = t.date.split("-").map(Number) as [number, number, number];
  const month = m - t.installment!.n; // 0 = janeiro
  return Date.UTC(y, month, Math.min(d, new Date(Date.UTC(y, month + 1, 0)).getUTCDate())) / 86_400_000;
}
const start = (t: Purchase) => (t.bankDescription ?? t.description).replace(/[^\p{L}\d]/gu, "").slice(0, 3).toUpperCase();

// Duas parcelas da mesma compra? O nome muda entre as faturas ("LOJA 01/03", "LOJA CIDADE"), e o valor, em centavos: por isso
// contam o começo do nome, a data da compra (até 3 dias, por causa dos meses curtos) e o valor (até 1,00).
export function samePurchase(a: Purchase, b: Purchase): boolean {
  return (
    a.installment !== null && b.installment !== null &&
    a.account === b.account && a.installment.of === b.installment.of && a.installment.n !== b.installment.n &&
    a.amount.currency === b.amount.currency && a.amount.amount.minus(b.amount.amount).abs().lte(1) &&
    Math.abs(purchaseDay(a) - purchaseDay(b)) <= 3 && start(a) === start(b)
  );
}
