import type { Decimal } from "decimal.js";
import { formatBRL as plain } from "@finapp/core";

// Texto para mostrar na tela. O sinal de menos é sempre "−", antes do símbolo da moeda: "−R$ 1.234,50".
const minus = (text: string) => text.replace("-", "−");
export const formatBRL = (v: string | Decimal): string => minus(plain(v));
// Para preencher um campo de digitar: com o hífen do teclado, que as contas sabem ler.
export const typedBRL = plain;
export function inCurrency(symbol: string, v: string | Decimal): string {
  const text = formatBRL(v);
  return text.startsWith("−") ? `−${symbol} ${text.slice(1)}` : `${symbol} ${text}`;
}
export const brl = (v: string | Decimal | null): string => (v === null ? "—" : inCurrency("R$", v));
// "12.5" → "12,5".
export const comma = (v: string): string => minus(v.replace(".", ","));
// "A", "A e B", "A, B e C".
export const list = (items: readonly string[]): string => new Intl.ListFormat("pt-BR").format(items);
