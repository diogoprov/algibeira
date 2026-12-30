import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { ACCOUNT_GROUP, type Category, categoryFromId, type CategoryRules, defaultRules, FILE_ACCOUNTS, findCategory, TAX_LABEL } from "@finapp/core";

// Categorias do usuário. O id nunca muda: renomear ou trocar de grupo não mexe em nenhum valor.

interface Row {
  id: string;
  kind: Category["kind"];
  group_name: string;
  name: string;
  hidden: number;
  origin: Category["origin"];
  fixed: number;
  cuttable: number;
  tax: Category["tax"];
  locked: number;
}

const MAX_LENGTH = 60;
// O app precisa destas duas: compra sem sugestão vai para "Outros"; rendimento do extrato, para "Rendimentos".
const REQUIRED = [findCategory("expense", "Outros").id, findCategory("income", "Rendimentos").id];

export function insertCategories(db: DatabaseSync, list: readonly Category[]): void {
  const insert = db.prepare("INSERT INTO category (id, kind, group_name, name, hidden, origin, fixed, cuttable, tax) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  for (const c of list) insert.run(c.id, c.kind, c.group, c.name, c.hidden ? 1 : 0, c.origin, c.fixed ? 1 : 0, c.cuttable ? 1 : 0, c.tax);
}

// Migração v23: dá a cada categoria as regras que o código usava, pelo nome original e pelo grupo atual.
export function fillRules(db: DatabaseSync): void {
  const update = db.prepare("UPDATE category SET fixed = ?, cuttable = ?, tax = ? WHERE id = ?");
  for (const c of db.prepare("SELECT id, kind, group_name, name FROM category").all() as unknown as Row[]) {
    const r = defaultRules(c.kind, c.group_name, categoryFromId(c.id)?.name ?? c.name);
    update.run(r.fixed ? 1 : 0, r.cuttable ? 1 : 0, r.tax, c.id);
  }
}

// Conta de investimento = duas categorias com o mesmo fim de id: o saldo do mês e o que foi aplicado.
// O fim do id é o nome com que a conta nasceu, o mesmo que os extratos usam.
const accountIds = (name: string) => [`investBalance/${ACCOUNT_GROUP}/${name}`, `investContribution/${ACCOUNT_GROUP}/${name}`];
const accountName = (id: string) => /^invest(?:Balance|Contribution)\/[^/]+\/(.+)$/.exec(id)?.[1] ?? null;

// A lista do banco e, no fim, as que algum valor usa e o banco não tem: sem elas, o valor
// sumiria dos totais. O id delas diz o tipo, o grupo e o nome.
export function loadCategories(db: DatabaseSync): Category[] {
  const rows = db.prepare("SELECT id, kind, group_name, name, hidden, origin, fixed, cuttable, tax, locked FROM category ORDER BY position").all() as unknown as Row[];
  const goals = db.prepare("SELECT category_id AS id, year, rate FROM account_goal ORDER BY year").all() as { id: string; year: string; rate: string }[];
  const goalsOf = (id: string) => goals.filter((g) => g.id === id).map((g) => [g.year, g.rate] as const);
  const own = rows.map((r): Category => ({
    id: r.id, kind: r.kind, group: r.group_name, name: r.name, origin: r.origin,
    fixed: r.fixed === 1, cuttable: r.cuttable === 1, tax: r.tax, ...(r.hidden === 1 ? { hidden: true } : {}),
    ...(r.locked === 1 ? { locked: true } : {}), ...(goalsOf(r.id).length > 0 ? { goals: Object.fromEntries(goalsOf(r.id)) } : {}),
  }));
  const have = new Set(own.map((c) => c.id));
  const used = new Set(
    (db.prepare(
      `SELECT category_id AS id FROM budget_cell UNION SELECT category_id FROM plan_cell UNION SELECT category_id FROM txn UNION SELECT category_id FROM txn_part
       UNION SELECT category_id FROM statement_line WHERE category_id IS NOT NULL UNION SELECT category_id FROM recurring_rule
       UNION SELECT 'investBalance/${ACCOUNT_GROUP}/' || account FROM holding`,
    ).all() as { id: string }[]).flatMap((r) => (FILE_ACCOUNTS.includes(accountName(r.id) ?? "") ? accountIds(accountName(r.id)!) : r.id)), // conta de extrato vem inteira
  );
  return [...own, ...[...used].filter((id) => !have.has(id)).flatMap((id) => categoryFromId(id) ?? [])];
}

export class CategoryError extends Error {}

function clean(text: string, label: string): string {
  const value = text.trim().replace(/\s+/g, " ");
  if (value === "") throw new CategoryError(`Informe o ${label}.`);
  if (value.length > MAX_LENGTH) throw new CategoryError(`Use até ${MAX_LENGTH} letras no ${label}.`);
  return value;
}

// Nome igual no mesmo tipo confundiria as listas e o comando `fin definir`.
function checkName(list: readonly Category[], kind: string, name: string, except?: string): void {
  const same = list.find((c) => c.kind === kind && c.id !== except && c.name.toLowerCase() === name.toLowerCase());
  if (same) throw new CategoryError(`Já existe "${same.name}" em ${same.group}${same.hidden ? ", escondida" : ""}.`);
}

// Receita não tem custo fixo nem corte, e cada tipo só aceita os seus usos no IR.
function cleanRules(kind: "income" | "expense", r: CategoryRules): CategoryRules {
  if (r.tax !== null && !Object.hasOwn(TAX_LABEL[kind], r.tax)) throw new CategoryError("Escolha um uso no IR da lista.");
  return { fixed: kind === "expense" && r.fixed, cuttable: kind === "expense" && r.cuttable, tax: r.tax };
}

export function addCategory(db: DatabaseSync, input: { kind: string; group: string; name: string; rules?: CategoryRules }): Category {
  if (input.kind !== "income" && input.kind !== "expense") throw new CategoryError("Escolha receita ou despesa.");
  const [group, name] = [clean(input.group, "grupo"), clean(input.name, "nome")];
  checkName(loadCategories(db), input.kind, name);
  const category: Category = { id: `${input.kind}/custom/${randomUUID()}`, kind: input.kind, group, name, origin: "user", ...cleanRules(input.kind, input.rules ?? defaultRules(input.kind, group, name)) };
  insertCategories(db, [category]);
  return category;
}

export function updateCategory(db: DatabaseSync, id: string, input: { group: string; name: string; hidden: boolean; rules?: CategoryRules }): void {
  const list = loadCategories(db);
  const current = list.find((c) => c.id === id);
  if (!current || (current.kind !== "income" && current.kind !== "expense")) throw new CategoryError("Esta categoria não pode ser editada.");
  const [group, name] = [clean(input.group, "grupo"), clean(input.name, "nome")];
  if (input.hidden && REQUIRED.includes(id)) throw new CategoryError(`O app precisa de "${current.name}": dá para renomear, mas não esconder.`);
  checkName(list, current.kind, name, id);
  saveCategory(db, { ...current, group, name, hidden: input.hidden, ...cleanRules(current.kind, input.rules ?? current) });
}

function saveCategory(db: DatabaseSync, c: Category): void {
  db.prepare(
    `INSERT INTO category (id, kind, group_name, name, hidden, origin, fixed, cuttable, tax) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET group_name = excluded.group_name, name = excluded.name, hidden = excluded.hidden,
       fixed = excluded.fixed, cuttable = excluded.cuttable, tax = excluded.tax`,
  ).run(c.id, c.kind, c.group, c.name, c.hidden ? 1 : 0, c.origin, c.fixed ? 1 : 0, c.cuttable ? 1 : 0, c.tax);
}

// Regras de uma conta de investimento, como a tela manda. Meta em branco = sem meta naquele ano.
export interface AccountRules {
  locked: boolean;
  goals: Record<string, string>; // ano → "4,50"
}
function saveAccountRules(db: DatabaseSync, id: string, { locked, goals }: AccountRules): void {
  const typed = Object.entries(goals).map(([year, rate]) => [year, rate.trim()] as const).filter(([, rate]) => rate !== "");
  for (const [year, rate] of typed) {
    if (!/^\d{4}$/.test(year) || !/^\d{1,2}(,\d{1,2})?$/.test(rate)) throw new CategoryError("Use uma meta como 4,50.");
  }
  db.prepare("UPDATE category SET locked = ? WHERE id = ?").run(locked ? 1 : 0, id);
  db.prepare("DELETE FROM account_goal WHERE category_id = ?").run(id);
  const insert = db.prepare("INSERT INTO account_goal (category_id, year, rate) VALUES (?, ?, ?)");
  for (const [year, rate] of typed) insert.run(id, year, rate.replace(",", "."));
}

// Nome igual ao de um extrato que o app lê vira a mesma conta, para a importação cair nela.
export function addAccount(db: DatabaseSync, input: string, rules?: AccountRules): void {
  const typed = clean(input, "nome");
  const name = FILE_ACCOUNTS.find((n) => n.toLowerCase() === typed.toLowerCase()) ?? typed;
  const list = loadCategories(db);
  checkName(list, "investBalance", name);
  const [balance, contribution] = accountIds(name) as [string, string];
  const born = list.find((c) => c.id === balance);
  if (born) throw new CategoryError(`Já existe uma conta que nasceu com esse nome: "${born.name}".`);
  const base = { group: ACCOUNT_GROUP, name, origin: "user" as const, fixed: false, cuttable: false, tax: null };
  db.exec("BEGIN");
  try {
    insertCategories(db, [{ id: balance, kind: "investBalance", ...base }]);
    if (!list.some((c) => c.id === contribution)) insertCategories(db, [{ id: contribution, kind: "investContribution", ...base }]);
    if (rules) saveAccountRules(db, balance, rules);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export function updateAccount(db: DatabaseSync, id: string, input: { name: string; hidden: boolean; rules?: AccountRules }): void {
  const list = loadCategories(db);
  const current = list.find((c) => c.id === id);
  const born = accountName(id);
  if (!current || born === null) throw new CategoryError("Esta conta não existe.");
  const name = clean(input.name, "nome");
  if (name !== current.name && FILE_ACCOUNTS.includes(born)) throw new CategoryError(`"${current.name}" é o nome que vem no extrato: dá para esconder, mas não renomear.`);
  const ids = accountIds(born);
  for (const c of list.filter((x) => ids.includes(x.id))) checkName(list, c.kind, name, c.id);
  db.exec("BEGIN");
  try {
    for (const c of list.filter((x) => ids.includes(x.id))) saveCategory(db, { ...c, name, hidden: input.hidden });
    if (input.rules) saveAccountRules(db, ids[0]!, input.rules);
    db.prepare("UPDATE account_return SET account = ? WHERE account = ?").run(name, current.name); // gravada pelo nome
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
