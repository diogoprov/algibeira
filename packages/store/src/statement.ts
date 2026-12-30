import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  addTransactions,
  type Decision,
  happened,
  isInterExtrato,
  isInvoicePayment,
  isItauExtrato,
  isOfx,
  isXpExtrato,
  type Money,
  money,
  parseInterExtrato,
  parseItauExtrato,
  parseOfx,
  parseXpExtrato,
  reconcile,
  type Statement,
  type StatementLine,
  type StoredLine,
  sum,
  today,
} from "@finapp/core";
import { loadCategories } from "./categories.js";
import { loadCells } from "./budget.js";
import { lastClosedMonth } from "./closedMonth.js";
import { readPdfLines } from "./readers.js";
import { loadEntries, loadTransactions } from "./transactions.js";

export interface StatementFile {
  fileHash: string;
  statement: Statement;
}

// OFX pode vir em Windows-1252, mesmo quando o cabeçalho diz outra coisa.
function decode(bytes: Buffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

// Tipo pelo conteúdo, não pelo nome (o Itaú baixa como "document.pdf"). null = não é extrato.
export async function parseStatementFile(bytes: Buffer): Promise<StatementFile | null> {
  const fileHash = createHash("sha256").update(bytes).digest("hex");
  if (bytes.includes("%PDF-")) {
    const rows = await readPdfLines(bytes);
    if (isXpExtrato(rows)) return { fileHash, statement: parseXpExtrato(rows) };
    if (isItauExtrato(rows)) return { fileHash, statement: parseItauExtrato(rows) };
    return null;
  }
  const text = decode(bytes);
  if (isOfx(text)) return { fileHash, statement: parseOfx(text) };
  return isInterExtrato(text) ? { fileHash, statement: parseInterExtrato(text) } : null;
}

// Conta, data, valor, descrição e ordem de ocorrência: dois lançamentos iguais no dia são dois.
function lineKeys(account: string, lines: readonly StatementLine[]): string[] {
  const seen = new Map<string, number>();
  return lines.map((l) => {
    const base = [account, l.date, l.amount.amount.toString(), l.description.toLowerCase()].join("|");
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return `${base}|${n}`;
  });
}

// Extratos podem se sobrepor: entra só o que falta. Se algo já gravado não está no arquivo novo, no
// período que ele cobre, a leitura ou o banco mudou, e gravar contaria em dobro: recusa. O último
// dia do arquivo fica de fora dessa conferência, porque pode ter sido emitido no meio do dia.
// O OFX pode descrever o mesmo lançamento com outras palavras que o PDF ou o CSV do banco: entre um
// e outro, vale a data com o valor.
const OFX = " (OFX)";
export function importStatement(db: DatabaseSync, file: StatementFile, commit: boolean) {
  if (db.prepare("SELECT 1 FROM import_batch WHERE file_hash = ?").get(file.fileHash)) return { status: "duplicate" as const };
  const { account, holder, from, to, opening, lines, ofx } = file.statement;
  const keys = lineKeys(account, lines);
  const stored = db.prepare("SELECT l.date, l.amount, l.dedupe_key, b.source FROM statement_line l JOIN import_batch b ON b.id = l.import_batch_id WHERE l.account = ?")
    .all(account) as { date: string; amount: string; dedupe_key: string; source: string }[];
  const known = new Set(stored.map((r) => r.dedupe_key));
  const inFile = new Set(keys);
  const unseen = stored.filter((r) => !inFile.has(r.dedupe_key));
  const fresh = lines.map((l, i) => ({ l, key: keys[i]! })).filter(({ l, key }) => {
    if (known.has(key)) return false;
    const same = unseen.findIndex((r) => (ofx || r.source.endsWith(OFX)) && r.date === l.date && l.amount.amount.equals(r.amount));
    if (same === -1) return true;
    unseen.splice(same, 1);
    return false;
  });
  const missing = unseen.filter((r) => r.date >= from && r.date < to).length;
  const result = { account, from, to, ofx: ofx === true, inserted: fresh.length, unchanged: lines.length - fresh.length, missing };
  if (missing > 0) return { status: "blocked" as const, ...result };
  if (!commit) return { status: "preview" as const, ...result };

  db.exec("BEGIN");
  try {
    const { id } = db
      .prepare(
        `INSERT INTO import_batch (source, file_hash, imported_at, parsed_count, inserted_count, conflict_count)
         VALUES (?, ?, ?, ?, ?, 0) RETURNING id`,
      )
      .get(`extrato ${account}${ofx ? OFX : ""}`, file.fileHash, new Date().toISOString(), lines.length, fresh.length) as { id: number };
    db.prepare("INSERT INTO statement (account, holder, from_date, to_date, opening_balance, import_batch_id) VALUES (?, ?, ?, ?, ?, ?)")
      .run(account, holder, from, to, opening?.amount.toString() ?? null, id);
    const insert = db.prepare("INSERT INTO statement_line (account, date, amount, description, dedupe_key, import_batch_id) VALUES (?, ?, ?, ?, ?, ?)");
    for (const { l, key } of fresh) insert.run(account, l.date, l.amount.amount.toString(), l.description, key, id);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return { status: "imported" as const, ...result };
}

export function loadStatementLines(db: DatabaseSync): StoredLine[] {
  const rows = db.prepare("SELECT * FROM statement_line ORDER BY date DESC, id").all() as unknown as {
    id: number; account: string; date: string; amount: string; description: string; decision: Decision | null; category_id: string | null;
  }[];
  return rows.map((r) => ({
    id: r.id, account: r.account, date: r.date, description: r.description, amount: money(r.amount, "BRL"), decision: r.decision, categoryId: r.category_id,
  }));
}

// Só as linhas de um mês em diante, se `from` (AAAA-MM) vier: a conferência é mês a mês.
export function loadReconciliation(db: DatabaseSync, from = "") {
  const holders = db.prepare("SELECT DISTINCT holder FROM statement WHERE holder IS NOT NULL").all() as { holder: string }[];
  const lines = loadStatementLines(db).filter((l) => l.date >= from);
  // Há Pix e débitos dessas contas gravados como lançamentos, e não na grade.
  // Compra de cartão fica de fora: ela não passa pela conta.
  const accounts = new Set(lines.map((l) => l.account));
  const direct = loadEntries(db, { whole: true }).filter((t) => accounts.has(t.account));
  const cells = addTransactions(loadCells(db).values(), direct, lastClosedMonth(new Date()));
  const result = reconcile(lines, cells, holders.map((h) => h.holder));
  // Extrato que começa no fim de um mês não serve para dizer o que faltou naquele mês.
  const { since } = db.prepare("SELECT MIN(from_date) AS since FROM statement").get() as { since: string | null };
  const covered = (o: { year: number; month: number }) => since !== null && `${o.year}-${String(o.month).padStart(2, "0")}-01` >= since;
  return { ...result, open: result.open.filter(covered) };
}

// O que já aconteceu em cada célula dos meses abertos, pela chave da célula.
export function loadHappened(db: DatabaseSync, now = new Date()) {
  const on = today(now);
  return happened(loadEntries(db), loadReconciliation(db, on.slice(0, 7)).lines, on);
}

export interface AccountBalance {
  account: string;
  month: string; // AAAA-MM
  asOf: string; // fim do mês, ou o último dia do extrato mais novo
  amount: Money;
}

// Saldo de cada conta no fim do mês: saldo inicial de um extrato que cobre a data + lançamentos até
// ela. Mês que nenhum extrato cobre até o fim fica de fora (sem dado), salvo o último do mais novo.
export function accountBalances(db: DatabaseSync): AccountBalance[] {
  const statements = db
    .prepare("SELECT account, from_date AS start, to_date AS end, opening_balance AS opening FROM statement WHERE opening_balance IS NOT NULL ORDER BY account, from_date")
    .all() as { account: string; start: string; end: string; opening: string }[];
  const lines = loadStatementLines(db);
  return [...new Set(statements.map((s) => s.account))].flatMap((account) => {
    const own = statements.filter((s) => s.account === account);
    const last = own.map((s) => s.end).sort().at(-1)!;
    const result: AccountBalance[] = [];
    let [year, month] = own[0]!.start.split("-").map(Number) as [number, number];
    for (;;) {
      const key = `${year}-${String(month).padStart(2, "0")}`;
      if (key > last.slice(0, 7)) return result;
      const monthEnd = `${key}-${new Date(Date.UTC(year, month, 0)).getUTCDate()}`;
      const asOf = monthEnd < last ? monthEnd : last;
      const s = own.find((x) => x.start <= asOf && asOf <= x.end);
      if (s) {
        const moved = lines.filter((l) => l.account === account && l.date >= s.start && l.date <= asOf).map((l) => l.amount);
        result.push({ account, month: key, asOf, amount: sum([money(s.opening, "BRL"), ...moved], "BRL") });
      }
      [year, month] = month === 12 ? [year + 1, 1] : [year, month + 1];
    }
  });
}

export interface OpenInvoice {
  account: string;
  dueDate: string;
  amount: Money;
}

// Faturas de cartão que ainda se devia em `on`: as que vencem dali em diante e não tinham sido pagas,
// com as compras feitas até a data. A parcela 2 em diante é compra antiga, já devida, mesmo com data à frente.
// Paga = débito do valor exato na conta do mesmo banco, até 31 dias antes do vencimento. Vencida conta
// como paga: nem todo extrato antigo está no app.
export function openInvoices(db: DatabaseSync, on: string): OpenInvoice[] {
  const card = loadTransactions(db).filter((t) => t.account.startsWith("Cartão ") && t.cashDate !== null && t.cashDate >= on);
  const payments = loadStatementLines(db).filter((l) => l.date <= on && isInvoicePayment(l.description));
  return [...new Set(card.map((t) => `${t.cashDate}|${t.account}`))].sort().flatMap((key) => {
    const [dueDate, account] = key.split("|") as [string, string];
    const lines = card.filter((t) => t.account === account && t.cashDate === dueDate);
    const total = sum(lines.map((t) => t.amount), "BRL").amount;
    const earliest = new Date(Date.parse(dueDate) - 31 * 86_400_000).toISOString().slice(0, 10);
    if (payments.some((l) => l.account === account.replace("Cartão", "Conta") && l.date >= earliest && l.amount.amount.negated().equals(total))) return [];
    const owed = sum(lines.filter((t) => t.date <= on || (t.installment?.n ?? 1) > 1).map((t) => t.amount), "BRL");
    return owed.amount.isZero() ? [] : [{ account, dueDate, amount: owed }];
  });
}

// Escolha do usuário; null desfaz e volta à conferência automática.
export function setLineDecision(db: DatabaseSync, id: number, decision: Decision | null, categoryId: string | null): void {
  const needsCategory = decision === "budgeted" || decision === "entry";
  if (needsCategory && !["income", "expense", "investContribution"].includes(loadCategories(db).find((c) => c.id === categoryId)?.kind ?? "")) {
    throw new Error("categoria de receita, despesa ou aplicação inexistente");
  }
  const { changes } = db.prepare("UPDATE statement_line SET decision = ?, category_id = ? WHERE id = ?").run(decision, needsCategory ? categoryId : null, id);
  if (changes !== 1) throw new Error("lançamento inexistente");
}
