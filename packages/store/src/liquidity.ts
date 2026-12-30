import type { DatabaseSync } from "node:sqlite";

// Em quanto tempo o usuário disse que cada investimento vira dinheiro. O que não está aqui usa o padrão da classe.
export interface LiquidityTerm {
  account: string;
  asset: string;
  term: string; // "31c" = dias corridos, "2u" = dias úteis, "maturity" = só no vencimento, "locked" = sem resgate agora
}
export class LiquidityError extends Error {}

export function loadLiquidity(db: DatabaseSync): LiquidityTerm[] {
  const row = db.prepare("SELECT value FROM setting WHERE name = 'liquidity'").get() as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as LiquidityTerm[]) : [];
}

// A tela manda tudo: o que não vier volta ao padrão.
export function saveLiquidity(db: DatabaseSync, terms: LiquidityTerm[]): void {
  if (!terms.every((t) => t.account !== "" && t.asset !== "" && /^(\d{1,4}[cu]|maturity|locked)$/.test(t.term))) throw new LiquidityError("Confira os prazos: use dias inteiros, de 0 a 9999.");
  if (new Set(terms.map((t) => JSON.stringify([t.account, t.asset]))).size !== terms.length) throw new LiquidityError("O mesmo ativo veio com dois prazos.");
  db.prepare("INSERT INTO setting (name, value) VALUES ('liquidity', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").run(JSON.stringify(terms));
}
