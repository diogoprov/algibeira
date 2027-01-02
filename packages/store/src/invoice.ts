import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  dedupeKeys,
  type Invoice,
  type InvoiceLine,
  matchInvoice,
  monthTotal,
  parseInterFatura,
  parseItauFatura,
  parseXpFatura,
  splitParts,
  suggestCategory,
  kindOf,
  samePurchase,
  sum,
  type Transaction,
} from "@finapp/core";
import { lastClosedMonth } from "./closedMonth.js";
import { returningSpreads, setSpread } from "./spreads.js";
import { readPdfLines, readXlsxGrid } from "./readers.js";
import { loadGrid, loadTransactions, type StoredTransaction } from "./transactions.js";

// Fatura de cartão no arquivo do próprio banco. Tipo pelo conteúdo; o nome só dá o vencimento no
// CSV da XP, que não o traz dentro.
export interface InvoiceFile {
  fileHash: string;
  invoice: Invoice;
}

export async function parseInvoiceFile(bytes: Buffer, name: string): Promise<InvoiceFile> {
  const fileHash = createHash("sha256").update(bytes).digest("hex");
  // O PDF do Inter vem com lixo antes do "%PDF"; por isso a busca no arquivo todo.
  if (bytes.includes("%PDF-")) return { fileHash, invoice: parseInterFatura(await readPdfLines(bytes)) };
  if (bytes.subarray(0, 2).toString("latin1") === "PK") return { fileHash, invoice: parseItauFatura(await readXlsxGrid(bytes)) };
  if (!/\.csv$/i.test(name)) throw new Error("o app lê .csv, .xlsx e .pdf");
  const due = /^Fatura(\d{4}-\d{2}-\d{2})/.exec(name);
  if (!due) throw new Error("o CSV da XP não traz o vencimento: mantenha o nome original, FaturaAAAA-MM-DD.csv");
  return { fileHash, invoice: parseXpFatura(bytes.toString("utf8"), due[1]!) };
}

// A fatura do banco é a oficial (decisão de 28/12/2026): depois de gravar, as compras dessa fatura
// no banco de dados são exatamente as do arquivo. O que já estava no app e casa fica como está (com a
// categoria e a descrição dele); recibo sem fatura é resolvido; o resto entra ou sai.
// Três casos pedem confirmação (`accepted`): tirar compra que já veio do banco (arquivo parcial),
// mudar a despesa de um mês fechado (a fatura pode já estar contada em outro mês) e trazer compra
// igual a uma de outra fatura (vencimento errado no nome do arquivo, ou duas compras de verdade).
export class UnconfirmedError extends Error {}

// Como a nota solta diz de que compra era.
const originOf = (t: Transaction): string => `${t.description}, ${t.date.split("-").reverse().join("/")}, R$ ${t.amount.amount.toFixed(2).replace(".", ",")}`;

export function importInvoice(
  db: DatabaseSync, file: InvoiceFile, commit: boolean, { accepted = false, spread = false, now = new Date() }: { accepted?: boolean; spread?: boolean; now?: Date } = {},
) {
  const known = db.prepare("SELECT id FROM import_batch WHERE file_hash = ?").get(file.fileHash) as { id: number } | undefined;
  const { account, dueDate, lines, ignoredPayments } = file.invoice;
  const stored = loadTransactions(db);
  const m = matchInvoice<StoredTransaction>(
    lines,
    stored.filter((t) => t.account === account && t.cashDate === dueDate),
    stored.filter((t) => t.cashDate === null),
  );
  // Arquivo repetido só volta a valer se trouxer de volta compras que outra fatura tirou.
  if (known && m.fresh.length + m.resolved.length === 0) return { status: "duplicate" as const };
  const history = stored.flatMap((t) => (t.bankDescription === null ? [] : [{ bankDescription: t.bankDescription, categoryId: t.categoryId }]));
  // Aprende também com os pares desta própria fatura.
  history.push(...[...m.matched, ...m.resolved].map(({ line, row }) => ({ bankDescription: line.description, categoryId: row.categoryId })));
  const toTxn = (l: InvoiceLine): Transaction => ({
    account, date: l.date, cashDate: dueDate, amount: l.amount, description: l.description,
    categoryId: suggestCategory(l.description, history), installment: l.installment,
  });
  // Parcela nova herda o marcador e a nota da compra. Se as que já estão no app divergem, o usuário decide.
  const tagNames = new Map((db.prepare("SELECT id, name FROM tag").all() as { id: number; name: string }[]).map((t) => [t.id, t.name]));
  const inherited = (t: Transaction, key: "tagId" | "noteId"): number | null => {
    const ids = new Set(stored.filter((s) => samePurchase(s, t)).map((s) => s[key]));
    return ids.size === 1 ? [...ids][0]! : null;
  };
  // Duas parcelas iguais na mesma fatura: não dá para saber de qual compra é a nota.
  const twin = (t: Transaction) => t.installment !== null && lines.filter((l) => l.installment?.n === t.installment!.n && stored.some((s) => samePurchase(s, t) && samePurchase(s, toTxn(l)))).length > 1;
  const inUse = new Set(
    (db.prepare("SELECT id, note_id FROM txn WHERE note_id IS NOT NULL").all() as { id: number; note_id: number }[])
      .filter((r) => !m.missing.some((x) => x.id === r.id)).map((r) => r.note_id),
  );
  const keys = dedupeKeys(lines.map(toTxn));
  // Chave já usada por uma linha que fica: passa para a próxima ocorrência livre.
  const leaving = new Set(m.missing.map((r) => r.id));
  const taken = new Map(
    (db.prepare("SELECT id, dedupe_key AS key, cash_date AS due FROM txn").all() as { id: number; key: string; due: string | null }[])
      .filter((r) => !leaving.has(r.id)).map((r) => [r.key, r.due]),
  );
  const repeated: (Transaction & { otherDueDate: string })[] = [];
  const added = m.fresh.map((l) => {
    const t = toTxn(l);
    let key = keys[lines.indexOf(l)]!;
    const other = taken.get(key);
    if (other && other !== dueDate) repeated.push({ ...t, otherDueDate: other });
    while (taken.has(key)) key = key.replace(/\d+$/, (n) => String(Number(n) + 1));
    taken.set(key, dueDate);
    return { t, key, tagId: inherited(t, "tagId"), noteId: twin(t) ? null : inherited(t, "noteId") };
  });
  const total = sum(lines.map((l) => l.amount), "BRL").amount;
  // Estorno posto em receita não mexe na despesa do mês.
  const isExpense = (t: StoredTransaction) => kindOf(t.categoryId) === "expense";
  // Recibo sem fatura não está na grade; ao ser resolvido, entra no mês.
  const [year, month] = dueDate.split("-").map(Number) as [number, number];
  const before = monthTotal(loadGrid(db, now), year, month, "expense").total.amount;
  const after = before
    .plus(sum([...m.fresh, ...m.resolved.filter((r) => isExpense(r.row)).map((r) => r.line)].map((l) => l.amount), "BRL").amount)
    .minus(sum(m.missing.flatMap(splitParts).filter(isExpense).map((r) => r.amount), "BRL").amount);
  const closed = lastClosedMonth(now);
  const warnings = {
    removesBank: m.missing.length > 0 && db.prepare("SELECT 1 FROM invoice WHERE account = ? AND due_date = ?").get(account, dueDate) !== undefined,
    closedMonth: !after.equals(before) && (year < closed.year || (year === closed.year && month <= closed.month)),
  };
  const yearly = returningSpreads(db, added.map((a) => a.t)); // o gasto anual que cada compra parece repetir
  const result = {
    account, dueDate, total, ignoredPayments, warnings, repeated,
    month: { before, after },
    matched: m.matched.length,
    resolved: m.resolved.map(({ row, line }) => ({ ...row, billed: line.amount.amount })),
    added: added.map(({ t, tagId }, i) => ({ ...t, tag: tagId === null ? null : tagNames.get(tagId)!, yearly: yearly[i]! })),
    removed: m.missing.map((r) => ({ ...r, loosens: r.noteId !== null && !inUse.has(r.noteId) })), // a nota fica solta
  };
  if (!commit) return { status: "preview" as const, ...result };
  if (!accepted && (warnings.removesBank || warnings.closedMonth || repeated.length > 0)) throw new UnconfirmedError("esta fatura precisa de confirmação");

  db.exec("BEGIN");
  try {
    const { id } = db
      .prepare(
        `INSERT INTO import_batch (source, file_hash, imported_at, parsed_count, inserted_count, conflict_count)
         VALUES (?, ?, ?, ?, ?, 0)
         ON CONFLICT (file_hash) DO UPDATE SET imported_at = excluded.imported_at, inserted_count = excluded.inserted_count
         RETURNING id`,
      )
      .get(`fatura ${account}`, file.fileHash, new Date().toISOString(), lines.length, added.length) as { id: number };
    db.prepare(
      `INSERT INTO invoice (account, due_date, total, import_batch_id) VALUES (?, ?, ?, ?)
       ON CONFLICT (account, due_date) DO UPDATE SET total = excluded.total, import_batch_id = excluded.import_batch_id`,
    ).run(account, dueDate, total.toString(), id);
    const remove = db.prepare("DELETE FROM txn WHERE id = ?");
    // A nota não sai com a compra: fica solta em Lançamentos, dizendo de onde veio.
    const loosen = db.prepare("UPDATE note SET origin = ? WHERE id = ?");
    for (const r of m.missing) {
      if (r.noteId !== null) loosen.run(originOf(r), r.noteId);
      remove.run(r.id);
    }
    // A data do banco também vale: o app já teve compra com o mês trocado.
    const learn = db.prepare("UPDATE txn SET bank_description = ?, date = ? WHERE id = ?");
    for (const { line, row } of [...m.matched, ...m.resolved]) learn.run(line.description, line.date, row.id);
    // A chave de dedupe do recibo não muda: ela só precisa continuar única.
    const resolve = db.prepare("UPDATE txn SET account = ?, cash_date = ?, amount = ?, currency = 'BRL' WHERE id = ?");
    for (const { line, row } of m.resolved) resolve.run(account, dueDate, line.amount.amount.toString(), row.id);
    const insert = db.prepare(
      `INSERT INTO txn (account, date, cash_date, amount, currency, description, bank_description, category_id,
                        installment_n, installment_count, dedupe_key, import_batch_id, tag_id, note_id)
       VALUES (?, ?, ?, ?, 'BRL', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    // A compra que volta igual recupera a nota que tinha ficado solta.
    const loose = db.prepare(`SELECT id FROM note WHERE origin = ? AND NOT EXISTS (SELECT 1 FROM txn WHERE note_id = note.id) AND NOT EXISTS (SELECT 1 FROM statement_line WHERE note_id = note.id)`);
    for (const [i, { t, key, tagId, noteId }] of added.entries()) {
      const { lastInsertRowid } = insert.run(
        account, t.date, dueDate, t.amount.amount.toString(), t.description, t.description, t.categoryId,
        t.installment?.n ?? null, t.installment?.of ?? null, key, id, tagId, noteId ?? (loose.get(originOf(t)) as { id: number } | undefined)?.id ?? null,
      );
      if (spread && yearly[i] !== null) setSpread(db, { txnId: Number(lastInsertRowid) }, "yearly");
    }
    // Garantia final: o que ficou gravado tem de somar o total do arquivo; senão, desfaz tudo.
    const after = loadTransactions(db).filter((t) => t.account === account && t.cashDate === dueDate);
    if (!sum(after.map((t) => t.amount), "BRL").amount.equals(total)) throw new Error("fatura não fecha depois de gravar");
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return { status: "imported" as const, ...result };
}
