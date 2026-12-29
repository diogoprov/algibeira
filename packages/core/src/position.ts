import type { Decimal } from "decimal.js";
import type { Money } from "./money.js";

// Posição de um investimento no fim de um mês.
export interface Holding {
  readonly month: string; // AAAA-MM a que o saldo se refere
  readonly asOf: string; // dia do preço usado
  readonly name: string;
  readonly quantity: Decimal | null; // null = o arquivo não informa (fundos, previdência)
  readonly price: Decimal | null;
  readonly value: Money;
}
export interface Position {
  readonly account: string;
  readonly holdings: Holding[];
}
