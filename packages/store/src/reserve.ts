import type { DatabaseSync } from "node:sqlite";

// Reserva de emergência: quantos meses de despesa o usuário quer guardar e o que conta como reserva.
export interface ReserveSource {
  account: string;
  asset: string | null; // null = a conta inteira
}
export interface Reserve {
  months: number | null; // null = sem meta
  sources: ReserveSource[];
}
export class ReserveError extends Error {}

export function loadReserve(db: DatabaseSync): Reserve {
  const row = db.prepare("SELECT value FROM setting WHERE name = 'reserve'").get() as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as Reserve) : { months: null, sources: [] };
}

// A tela manda tudo: o que não vier deixa de contar.
export function saveReserve(db: DatabaseSync, { months, sources }: Reserve): void {
  if (months !== null && !(Number.isInteger(months) && months >= 1 && months <= 120)) throw new ReserveError("Use um número inteiro de meses, de 1 a 120, ou deixe vazio.");
  if (!sources.every((s) => s.account !== "" && s.asset !== "")) throw new ReserveError("Confira o que conta como reserva.");
  if (new Set(sources.map((s) => JSON.stringify([s.account, s.asset]))).size !== sources.length) throw new ReserveError("O mesmo item veio duas vezes.");
  db.prepare("INSERT INTO setting (name, value) VALUES ('reserve', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").run(JSON.stringify({ months, sources }));
}
