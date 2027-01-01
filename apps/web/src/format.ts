import type { Decimal } from "decimal.js";
import { formatBRL as plain, MONTH_ABBR } from "@finapp/core";

// Texto para mostrar na tela. O sinal de menos é sempre "−", antes do símbolo da moeda: "−R$ 1.234,50".
const minus = (text: string) => text.replace("-", "−");
export const formatBRL = (v: string | Decimal): string => minus(plain(v));
// Para preencher um campo de digitar: com o hífen do teclado, que as contas sabem ler.
export const typedBRL = plain;
// Símbolo antes de um número já escrito, como "-36 mil" → "−R$ 36 mil".
export const withSymbol = (symbol: string, text: string): string => (/^[-−]/.test(text) ? `−${symbol} ${text.slice(1)}` : `${symbol} ${text}`);
export const inCurrency = (symbol: string, v: string | Decimal): string => withSymbol(symbol, formatBRL(v));
export const brl = (v: string | Decimal | null): string => (v === null ? "—" : inCurrency("R$", v));
// "12.5" → "12,5".
export const comma = (v: string): string => minus(v.replace(".", ","));
// "A", "A e B", "A, B e C".
export const list = (items: readonly string[]): string => new Intl.ListFormat("pt-BR").format(items);
// Meses em poucas palavras: [1, 3, 4, 5] = "jan e mar a mai".
export const monthSpans = (months: readonly number[]): string =>
  list(months.reduce<number[][]>((spans, m) => (spans.at(-1)?.at(-1) === m - 1 ? [...spans.slice(0, -1), [...spans.at(-1)!, m]] : [...spans, [m]]), [])
    .map((s) => (s.length === 1 ? MONTH_ABBR[s[0]! - 1]! : `${MONTH_ABBR[s[0]! - 1]!}${s.length === 2 ? " e " : " a "}${MONTH_ABBR[s.at(-1)! - 1]!}`).toLowerCase()));
