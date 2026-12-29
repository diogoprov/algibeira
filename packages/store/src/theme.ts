import type { DatabaseSync } from "node:sqlite";

// Aparência das telas; "auto" segue o sistema. Fica no banco porque a janela do Mac não guarda nada do navegador.
export const THEMES = ["auto", "light", "dark"] as const;
export type Theme = (typeof THEMES)[number];

export function loadTheme(db: DatabaseSync): Theme {
  const row = db.prepare("SELECT value FROM setting WHERE name = 'theme'").get() as { value: Theme } | undefined;
  return row?.value ?? "auto";
}

export function saveTheme(db: DatabaseSync, theme: Theme): void {
  db.prepare("INSERT INTO setting (name, value) VALUES ('theme', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").run(theme);
}
