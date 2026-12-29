import type { DatabaseSync } from "node:sqlite";

// Meses (AAAA-MM) que o usuário conferiu: o Relatório para de avisar que podem estar incompletos.
const PREFIX = "checked-month/";

export function checkedMonths(db: DatabaseSync): string[] {
  const rows = db.prepare("SELECT name FROM setting WHERE name LIKE ? ORDER BY name").all(`${PREFIX}%`) as { name: string }[];
  return rows.map((r) => r.name.slice(PREFIX.length));
}

export function setMonthChecked(db: DatabaseSync, month: string, checked: boolean): void {
  if (checked) db.prepare("INSERT OR IGNORE INTO setting (name, value) VALUES (?, '1')").run(PREFIX + month);
  else db.prepare("DELETE FROM setting WHERE name = ?").run(PREFIX + month);
}
