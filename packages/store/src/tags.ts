import type { DatabaseSync } from "node:sqlite";
import { type Currency, isInvoicePayment, purchaseDate, type ReconciledLine, samePurchase, splitParts, type TagItem, type TagTotal, tagTotals } from "@finapp/core";
import { loadReconciliation } from "./statement.js";
import { loadTransactions, TransactionError } from "./transactions.js";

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
  readonly from: string | null; // dia da compra, e não o das parcelas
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
// O pagamento da fatura fica de fora mesmo que o usuário tenha dado outra situação a ele.
const isSpending = (l: ReconciledLine) => !["invoice", "transfer", "yield"].includes(l.status) && !isInvoicePayment(l.description);

export function loadTags(db: DatabaseSync): Tag[] {
  const tags = db.prepare("SELECT id, name FROM tag").all() as { id: number; name: string }[];
  const found: (TagItem & { tagId: number; day: string; entry: TagEntry })[] = loadTransactions(db).filter((t) => t.tagId !== null).map((t) => ({
    tagId: t.tagId!, day: purchaseDate(t), amount: t.amount, shares: splitParts(t),
    entry: { source: "txn", id: t.id, date: t.date, account: t.account, description: t.description, amount: t.amount.amount.toString(), currency: t.amount.currency },
  }));
  const marked = lineTags(db);
  if (marked.size > 0) {
    for (const l of loadReconciliation(db).lines) {
      const tagId = marked.get(l.id);
      if (tagId === undefined || !isSpending(l)) continue;
      const amount = { ...l.amount, amount: l.amount.amount.negated() }; // no extrato, a saída é negativa
      found.push({
        tagId, day: l.date, amount, shares: [{ categoryId: l.matchedCategoryId, amount }],
        entry: { source: "line", id: l.id, date: l.date, account: l.account, description: l.description, amount: amount.amount.toString(), currency: "BRL" },
      });
    }
  }
  return tags
    .map((tag): Tag => {
      const own = found.filter((f) => f.tagId === tag.id);
      const entries = own.map((f) => f.entry).sort((a, b) => b.date.localeCompare(a.date));
      const days = own.map((f) => f.day).sort();
      return { ...tag, from: days[0] ?? null, to: days.at(-1) ?? null, totals: tagTotals(own), entries };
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

// Devolve as outras parcelas das mesmas compras que ficaram diferentes, para a tela perguntar.
export function setTransactionTags(db: DatabaseSync, marks: readonly Mark[]): number[] {
  write(db, "txn", marks);
  const txns = loadTransactions(db);
  const asked = new Set(marks.map((m) => m.id));
  const marked = txns.filter((t) => asked.has(t.id));
  return txns.filter((t) => !asked.has(t.id) && marked.some((m) => m.tagId !== t.tagId && samePurchase(m, t))).map((t) => t.id);
}

export function setLineTag(db: DatabaseSync, mark: Mark): void {
  if (mark.tagId !== null) {
    const { lines } = loadReconciliation(db);
    const line = lines.find((l) => l.id === mark.id);
    if (line && isInvoicePayment(line.description)) throw new TransactionError("Este é o pagamento da fatura. Marque as compras dela em Lançamentos, para não contar duas vezes.");
    if (line && !isSpending(line)) throw new TransactionError("Dinheiro entre contas suas e rendimento não recebem marcador.");
    // Pix que também está gravado como lançamento dessa conta. Com dois Pix iguais, é o do dia mais próximo.
    const twice = line && loadTransactions(db).some((t) => {
      const apart = (l: ReconciledLine) => Math.abs(Date.parse(t.cashDate ?? t.date) - Date.parse(l.date));
      const same = lines.filter((l) => l.account === t.account && l.amount.amount.negated().equals(t.amount.amount) && apart(l) <= 5 * 86_400_000);
      return same.sort((a, b) => apart(a) - apart(b))[0]?.id === line.id;
    });
    if (twice) throw new TransactionError("Este gasto também está em Lançamentos. Marque lá, para não contar duas vezes.");
  }
  write(db, "statement_line", [mark]);
}
