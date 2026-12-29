import type { DatabaseSync } from "node:sqlite";
import { Decimal } from "decimal.js";

// Divisão da carteira: a classe que o usuário deu a cada ativo e a porcentagem que ele quer em cada classe.
export interface AssetClass {
  account: string;
  asset: string;
  className: string;
}
export interface ClassGoal {
  className: string;
  percent: string;
}
export interface Allocation {
  classes: AssetClass[];
  goals: ClassGoal[];
}
export class AllocationError extends Error {}

export function loadAllocation(db: DatabaseSync): Allocation {
  const all = <T>(sql: string) => db.prepare(sql).all().map((r) => ({ ...r })) as T[];
  return {
    classes: all<AssetClass>("SELECT account, asset, class_name AS className FROM asset_class ORDER BY account, asset"),
    goals: all<ClassGoal>("SELECT class_name AS className, percent FROM class_goal ORDER BY class_name"),
  };
}

// A tela manda tudo: o que não vier deixa de valer. Metas somam 100% ou não há nenhuma.
export function saveAllocation(db: DatabaseSync, { classes, goals }: Allocation): void {
  const named = (s: string) => s.trim() === s && s.length > 0 && s.length <= 60;
  if (!classes.every((c) => named(c.className) && c.account !== "" && c.asset !== "")) throw new AllocationError("Confira as classes: o nome vai até 60 letras.");
  if (new Set(classes.map((c) => JSON.stringify([c.account, c.asset]))).size !== classes.length) throw new AllocationError("O mesmo ativo veio com duas classes.");
  if (!goals.every((g) => named(g.className) && /^\d{1,3}(\.\d{1,2})?$/.test(g.percent) && new Decimal(g.percent).gt(0)) || new Set(goals.map((g) => g.className)).size !== goals.length) {
    throw new AllocationError("Confira as metas: use porcentagens maiores que zero, como 12,5.");
  }
  if (goals.length > 0 && !goals.reduce((s, g) => s.plus(g.percent), new Decimal(0)).eq(100)) throw new AllocationError("As metas precisam somar 100%.");
  db.exec("BEGIN");
  try {
    db.exec("DELETE FROM asset_class; DELETE FROM class_goal");
    const addClass = db.prepare("INSERT INTO asset_class (account, asset, class_name) VALUES (?, ?, ?)");
    for (const c of classes) addClass.run(c.account, c.asset, c.className);
    const addGoal = db.prepare("INSERT INTO class_goal (class_name, percent) VALUES (?, ?)");
    for (const g of goals) addGoal.run(g.className, g.percent);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
