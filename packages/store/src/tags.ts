import type { DatabaseSync } from "node:sqlite";
import { type Currency, samePurchase, type TagItem, type TagTotal, tagTotals } from "@finapp/core";
import { loadReconciliation } from "./statement.js";
import { loadTransactions, splitStored, TransactionError } from "./transactions.js";

// Marcadores do usuário. Cada compra ou linha de extrato tem no máximo um, então os totais podem ser somados.

export interface TagEntry {
  readonly source: "txn" | "line";
  readonly id: number;
  readonly date: string;
  readonly account: string;
  readonly description: string;
  readonly amount: string; // gasto positivo, devolução negativa
  readonly currency: Currency;
}
export interface Tag {
  readonly id: number;
  readonly name: string;
  readonly from: string | null;
  readonly to: string | null;
  readonly totals: readonly TagTotal[];
  readonly entries: readonly TagEntry[]; // do mais novo para o mais velho
}
export interface Mark {
  readonly id: number;
  readonly tagId: number | null; // null tira o marcador
}

export const lineTags = (db: DatabaseSync): Map<number, number> =>
  new Map((db.prepare("SELECT id, tag_id FROM statement_line WHERE tag_id IS NOT NULL").all() as { id: number; tag_id: number }[]).map((r) => [r.id, r.tag_id]));

// As compras da fatura já entram pelo cartão, e dinheiro entre contas do usuário não é gasto.
const NOT_SPENDING = ["invoice", "transfer"];

export function loadTags(db: DatabaseSync): Tag[] {
  const tags = db.prepare("SELECT id, name FROM tag").all() as { id: number; name: string }[];
  const found: (TagItem & { tagId: number; entry: TagEntry })[] = loadTransactions(db).filter((t) => t.tagId !== null).map((t) => ({
    tagId: t.tagId!, amount: t.amount, shares: splitStored(t),
    entry: { source: "txn", id: t.id, date: t.date, account: t.account, description: t.description, amount: t.amount.amount.toString(), currency: t.amount.currency },
  }));
  const marked = lineTags(db);
  if (marked.size > 0) {
    for (const l of loadReconciliation(db).lines) {
      const tagId = marked.get(l.id);
      if (tagId === undefined || NOT_SPENDING.includes(l.status)) continue;
      const amount = { ...l.amount, amount: l.amount.amount.negated() }; // no extrato, a saída é negativa
      found.push({
        tagId, amount, shares: [{ categoryId: l.matchedCategoryId, amount }],
        entry: { source: "line", id: l.id, date: l.date, account: l.account, description: l.description, amount: amount.amount.toString(), currency: "BRL" },
      });
    }
  }
  return tags
    .map((tag): Tag => {
      const own = found.filter((f) => f.tagId === tag.id);
      const entries = own.map((f) => f.entry).sort((a, b) => b.date.localeCompare(a.date));
      return { ...tag, from: entries.at(-1)?.date ?? null, to: entries[0]?.date ?? null, totals: tagTotals(own), entries };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

// Cria (id null) ou muda o nome.
export function saveTag(db: DatabaseSync, id: number | null, typed: string): { id: number; name: string } {
  const name = typed.trim().replace(/\s+/g, " ");
  if (name === "" || name.length > 60) throw new TransactionError("Dê um nome de até 60 letras ao marcador.");
  const others = db.prepare("SELECT id, name FROM tag").all() as { id: number; name: string }[];
  if (others.some((t) => t.id !== id && plain(t.name) === plain(name))) throw new TransactionError(`Já existe o marcador ${name}.`);
  if (id === null) return { ...(db.prepare("INSERT INTO tag (name) VALUES (?) RETURNING id, name").get(name) as { id: number; name: string }) };
  if (db.prepare("UPDATE tag SET name = ? WHERE id = ?").run(name, id).changes !== 1) throw new TransactionError("marcador inexistente");
  return { id, name };
}

// Só o marcador sai: as compras ficam, sem ele (ON DELETE SET NULL).
export function deleteTag(db: DatabaseSync, id: number): void {
  if (db.prepare("DELETE FROM tag WHERE id = ?").run(id).changes !== 1) throw new TransactionError("marcador inexistente");
}

// Todos ou nenhum.
function write(db: DatabaseSync, table: "txn" | "statement_line", marks: readonly Mark[]): void {
  const exists = db.prepare("SELECT 1 FROM tag WHERE id = ?");
  if (marks.some((m) => m.tagId !== null && !exists.get(m.tagId))) throw new TransactionError("marcador inexistente");
  const update = db.prepare(`UPDATE ${table} SET tag_id = ? WHERE id = ?`);
  db.exec("BEGIN");
  try {
    for (const m of marks) if (update.run(m.tagId, m.id).changes !== 1) throw new TransactionError("lançamento inexistente");
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

// Devolve as outras parcelas das mesmas compras que ainda estão sem marcador, para a tela perguntar.
export function setTransactionTags(db: DatabaseSync, marks: readonly Mark[]): Mark[] {
  write(db, "txn", marks);
  const txns = loadTransactions(db);
  const asked = new Set(marks.map((m) => m.id));
  const marked = txns.filter((t) => asked.has(t.id) && t.tagId !== null);
  return txns.filter((t) => t.tagId === null && !asked.has(t.id)).flatMap((t) => {
    const other = marked.find((m) => samePurchase(m, t));
    return other ? [{ id: t.id, tagId: other.tagId }] : [];
  });
}

export function setLineTag(db: DatabaseSync, mark: Mark): void {
  if (mark.tagId !== null) {
    const line = loadReconciliation(db).lines.find((l) => l.id === mark.id);
    if (line?.status === "invoice") throw new TransactionError("Este é o pagamento da fatura. Marque as compras dela em Lançamentos, para não contar duas vezes.");
    if (line?.status === "transfer") throw new TransactionError("Dinheiro entre contas suas não é gasto, e não recebe marcador.");
    // Pix que também está gravado como lançamento dessa conta.
    const twice = line && loadTransactions(db).some(
      (t) => t.account === line.account && t.amount.amount.equals(line.amount.amount.negated()) && Math.abs(Date.parse(t.cashDate ?? t.date) - Date.parse(line.date)) <= 5 * 86_400_000,
    );
    if (twice) throw new TransactionError("Este gasto também está em Lançamentos. Marque lá, para não contar duas vezes.");
  }
  write(db, "statement_line", [mark]);
}
