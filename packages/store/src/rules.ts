import type { DatabaseSync } from "node:sqlite";
import { isRule, type RecurringRule, today } from "@finapp/core";
import { loadCategories } from "./categories.js";

export type StoredRule = RecurringRule & { id: number; priceBase: string };
export class RuleError extends Error {}

// Troca todas as regras: o arquivo é a fonte. `current` (AAAA-MM): os valores estão em preços deste mês, se o arquivo não disser outro.
export function saveRules(db: DatabaseSync, rules: readonly RecurringRule[], current = today().slice(0, 7)): void {
  db.exec("BEGIN");
  try {
    db.exec("DELETE FROM recurring_rule");
    const insert = db.prepare("INSERT INTO recurring_rule (category_id, from_month, to_month, amount, variable, adjusts, price_base) VALUES (?, ?, ?, ?, ?, ?, ?)");
    for (const r of rules) insert.run(r.categoryId, r.from, r.to, r.amount, r.variable ? 1 : 0, r.adjusts ? 1 : 0, r.priceBase ?? current);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

// Um valor digitado na tela, em preços do mês corrente. Se só o período mudou, o mês dos preços fica o mesmo.
// Cria (id null) ou troca. Dois da mesma categoria no mesmo mês somariam em silêncio.
export function saveRule(db: DatabaseSync, id: number | null, rule: RecurringRule, current = today().slice(0, 7)): void {
  const categories = loadCategories(db);
  if (!isRule(rule, (c) => categories.some((x) => x.id === c))) throw new RuleError("Confira a categoria, o valor e o período: o fim não pode vir antes do começo.");
  const rules = loadRules(db);
  const old = rules.find((r) => r.id === id);
  if (id !== null && !old) throw new RuleError("Este valor não existe mais. Abra a tela de novo.");
  if (rules.some((r) => r.id !== id && r.categoryId === rule.categoryId && r.from <= rule.to && rule.from <= r.to)) {
    throw new RuleError("Esta categoria já tem um valor em parte desse período. Edite o que existe ou escolha outros meses.");
  }
  const same = old && old.amount === rule.amount && old.adjusts === rule.adjusts && old.categoryId === rule.categoryId;
  const values = [rule.categoryId, rule.from, rule.to, rule.amount, rule.variable ? 1 : 0, rule.adjusts ? 1 : 0, same ? old.priceBase : current];
  if (id === null) db.prepare("INSERT INTO recurring_rule (category_id, from_month, to_month, amount, variable, adjusts, price_base) VALUES (?, ?, ?, ?, ?, ?, ?)").run(...values);
  else db.prepare("UPDATE recurring_rule SET category_id = ?, from_month = ?, to_month = ?, amount = ?, variable = ?, adjusts = ?, price_base = ? WHERE id = ?").run(...values, id);
}

export function deleteRule(db: DatabaseSync, id: number): void {
  db.prepare("DELETE FROM recurring_rule WHERE id = ?").run(id);
}

export function loadRules(db: DatabaseSync): StoredRule[] {
  const rows = db.prepare("SELECT id, category_id, from_month, to_month, amount, variable, adjusts, price_base FROM recurring_rule ORDER BY id").all() as {
    id: number; category_id: string; from_month: string; to_month: string; amount: string; variable: number; adjusts: number; price_base: string;
  }[];
  return rows.map((r) => ({ id: r.id, categoryId: r.category_id, from: r.from_month, to: r.to_month, amount: r.amount, variable: r.variable === 1, adjusts: r.adjusts === 1, priceBase: r.price_base }));
}
