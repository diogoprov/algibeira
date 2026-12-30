import { Decimal } from "decimal.js";

// Moedas que o app precisa suportar hoje. Adicionar só quando houver dado real.
export type Currency = "BRL" | "USD";

// Valor monetário imutável: Decimal + moeda explícita. Nunca `number`.
export interface Money {
  readonly amount: Decimal;
  readonly currency: Currency;
}

// Aceita string para não passar por ponto flutuante ("1234.56", não 1234.56).
export function money(amount: string | Decimal, currency: Currency): Money {
  const value = new Decimal(amount);
  if (!value.isFinite()) {
    throw new Error("Valor monetário inválido");
  }
  return { amount: value, currency };
}

export function add(a: Money, b: Money): Money {
  if (a.currency !== b.currency) {
    // Somar moedas diferentes exige FXRate explícito; nunca converter em silêncio.
    throw new Error(`Moedas diferentes: ${a.currency} e ${b.currency}`);
  }
  return { amount: a.amount.plus(b.amount), currency: a.currency };
}

export function sum(items: readonly Money[], currency: Currency): Money {
  return items.reduce((acc, m) => add(acc, m), money("0", currency));
}

// Aceita 1234, 1234,00 e 1.234,00. "1.234" é recusado: tanto pode ser 1234 quanto 1,234.
export const isTypedAmount = (text: string) => /^-?(\d+([.,]\d{1,2})?|\d{1,3}(\.\d{3})+,\d{2})$/.test(text);
// "1.234,56" → "1234.56". Só para texto que passou por isTypedAmount.
export const typedDecimal = (text: string) => (text.includes(",") ? text.replaceAll(".", "").replace(",", ".") : text);

// Texto pt-BR com 2 casas, sem passar por float: "-1234.567" → "-1.234,57" (meio arredonda para cima).
export function formatBRL(amount: string | Decimal): string {
  const fixed = new Decimal(amount).toFixed(2, Decimal.ROUND_HALF_UP);
  const negative = fixed.startsWith("-") && fixed !== "-0.00";
  const [int, frac] = fixed.replace("-", "").split(".") as [string, string];
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${negative ? "-" : ""}${grouped},${frac}`;
}
