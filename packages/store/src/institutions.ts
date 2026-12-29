import type { DatabaseSync } from "node:sqlite";

// Protótipo do M0 (escolha da persistência); a tabela fica no schema comum.
export interface Institution {
  id: number;
  name: string;
  kind: string;
}

export function listInstitutions(db: DatabaseSync): Institution[] {
  return db
    .prepare("SELECT id, name, kind FROM institution ORDER BY name")
    .all() as unknown as Institution[];
}

export function addInstitution(db: DatabaseSync, name: string, kind: string): Institution {
  const row = db
    .prepare("INSERT INTO institution (name, kind) VALUES (?, ?) RETURNING id, name, kind")
    .get(name, kind);
  return row as unknown as Institution;
}
