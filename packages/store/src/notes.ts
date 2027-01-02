import { createHash } from "node:crypto";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { access, mkdir, readdir } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { samePurchase } from "@finapp/core";
import { copyBackup } from "./backup.js";
import { loadTransactions, TransactionError } from "./transactions.js";

// Nota e anexos de uma compra ou de uma linha do extrato. O texto fica no banco; os arquivos, na pasta anexos/ ao lado dele,
// para a cópia diária do banco não crescer. Uma nota serve a todas as parcelas da compra.

// Outro banco na mesma pasta, como um de teste, não mexe nos anexos do principal.
export function attachmentsDir(dbPath: string): string {
  const name = basename(dbPath, ".db");
  return join(dirname(dbPath), name === "finapp" ? "anexos" : `anexos-${name}`);
}

export interface Attachment {
  readonly id: number;
  readonly name: string; // como o usuário o chamava
  readonly size: number;
}
export interface Note {
  readonly id: number;
  readonly text: string;
  readonly origin: string | null; // a compra que uma fatura tirou do app; só importa na nota solta
  readonly files: readonly Attachment[];
  readonly txns: readonly number[]; // sem txns nem lines, a nota está solta
  readonly lines: readonly number[];
}
export type NoteTarget = { readonly txnId: number } | { readonly lineId: number };

const MAX_TEXT = 2000;
export const MAX_ATTACHMENT = 10 * 1024 * 1024;

export function loadNotes(db: DatabaseSync): Note[] {
  const ids = (table: "txn" | "statement_line", note: number) => (db.prepare(`SELECT id FROM ${table} WHERE note_id = ? ORDER BY id`).all(note) as { id: number }[]).map((r) => r.id);
  return (db.prepare("SELECT id, text, origin FROM note ORDER BY id").all() as { id: number; text: string; origin: string | null }[]).map((n) => ({
    ...n,
    files: (db.prepare("SELECT id, name, size FROM attachment WHERE note_id = ? ORDER BY id").all(n.id) as unknown as Attachment[]).map((f) => ({ ...f })),
    txns: ids("txn", n.id), lines: ids("statement_line", n.id),
  }));
}

function inTransaction<T>(db: DatabaseSync, action: () => T): T {
  db.exec("BEGIN");
  try {
    const result = action();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

// As outras parcelas da mesma compra. Com duas compras iguais não dá para saber de qual é cada parcela: nenhuma.
function otherParts(db: DatabaseSync, id: number): number[] {
  const txns = loadTransactions(db);
  const t = txns.find((x) => x.id === id)!;
  const others = txns.filter((x) => samePurchase(t, x));
  const twins = others.some((x) => others.some((y) => y !== x && y.installment!.n === x.installment!.n) || txns.some((y) => y !== t && y.installment?.n === t.installment!.n && samePurchase(x, y)));
  return twins ? [] : others.map((x) => x.id);
}

// A nota do alvo; cria se ainda não há. Parcela que ainda não tem nota passa a usar a mesma.
function noteOf(db: DatabaseSync, target: NoteTarget): number {
  const [table, id] = "txnId" in target ? (["txn", target.txnId] as const) : (["statement_line", target.lineId] as const);
  const row = db.prepare(`SELECT note_id FROM ${table} WHERE id = ?`).get(id) as { note_id: number | null } | undefined;
  if (!row) throw new TransactionError("lançamento inexistente");
  const note = row.note_id ?? (db.prepare("INSERT INTO note (text) VALUES ('') RETURNING id").get() as { id: number }).id;
  const link = db.prepare(`UPDATE ${table} SET note_id = ? WHERE id = ? AND note_id IS NULL`);
  for (const i of [id, ...("txnId" in target ? otherParts(db, id) : [])]) link.run(note, i);
  return note;
}

const dropEmpty = (db: DatabaseSync, note: number) =>
  void db.prepare("DELETE FROM note WHERE id = ? AND text = '' AND NOT EXISTS (SELECT 1 FROM attachment WHERE note_id = note.id)").run(note);

// Texto vazio e nenhum anexo: a nota some.
export function setNoteText(db: DatabaseSync, target: NoteTarget, typed: string): void {
  const text = typed.trim();
  if (text.length > MAX_TEXT) throw new TransactionError("A nota pode ter até 2.000 letras.");
  inTransaction(db, () => {
    const note = noteOf(db, target);
    db.prepare("UPDATE note SET text = ? WHERE id = ?").run(text, note);
    dropEmpty(db, note);
  });
}

// O tipo vem do conteúdo, e não do nome: o app abre o arquivo depois, e um programa não pode passar por nota fiscal.
function typeOf(bytes: Buffer): "pdf" | "jpg" | "png" | "heic" | null {
  if (bytes.subarray(0, 1024).includes("%PDF-")) return "pdf";
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "jpg";
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  return /^ftyp(hei[cx]|hev[cx]|mif1|msf1)$/.test(bytes.toString("latin1", 4, 12)) ? "heic" : null;
}

// Guarda uma cópia; o original não muda. O nome traz parte do hash: o mesmo nome é sempre o mesmo conteúdo, e a cópia na
// nuvem nunca precisa ser refeita.
export function addAttachment(db: DatabaseSync, dir: string, target: NoteTarget, name: string, bytes: Buffer): void {
  if (bytes.length > MAX_ATTACHMENT) throw new TransactionError("O anexo pode ter até 10 MB.");
  const type = typeOf(bytes);
  if (type === null) throw new TransactionError("Anexe um PDF, JPG, PNG ou HEIC.");
  const base = name.normalize("NFC").replace(/^.*[/\\]/, "").replace(/\.[^.]*$/, "").replace(/[^\p{L}\p{N} _-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 60).trim().toLowerCase() || "anexo"; // minúsculas: no Mac e no Windows, Nota.pdf e nota.pdf são o mesmo arquivo
  const file = `${base}-${createHash("sha256").update(bytes).digest("hex").slice(0, 12)}.${type}`;
  inTransaction(db, () => {
    const note = noteOf(db, target);
    if (!db.prepare("SELECT 1 FROM attachment WHERE note_id = ? AND file = ?").get(note, file)) {
      db.prepare("INSERT INTO attachment (note_id, name, file, size) VALUES (?, ?, ?, ?)").run(note, name.slice(0, 200), file, bytes.length);
    }
    // Se não der para gravar o arquivo, o banco volta atrás.
    mkdirSync(dir, { recursive: true });
    if (existsSync(join(dir, file))) return;
    writeFileSync(join(dir, `${file}.parcial`), bytes);
    renameSync(join(dir, `${file}.parcial`), join(dir, file));
  });
}

// null = o anexo não existe ou o arquivo não está mais na pasta.
export function attachmentPath(db: DatabaseSync, dir: string, id: number): string | null {
  const row = db.prepare("SELECT file FROM attachment WHERE id = ?").get(id) as { file: string } | undefined;
  return row && existsSync(join(dir, row.file)) ? join(dir, row.file) : null;
}

// Nada é apagado: o arquivo que nenhuma nota usa mais vai para anexos/removidos. Só depois de o banco gravar: se não der para
// mover, ele fica onde está, sem uso, e nenhuma nota aponta para um arquivo que saiu.
function retire(db: DatabaseSync, dir: string, files: readonly string[]): void {
  for (const file of files) {
    if (db.prepare("SELECT 1 FROM attachment WHERE file = ?").get(file) || !existsSync(join(dir, file))) continue;
    try {
      mkdirSync(join(dir, "removidos"), { recursive: true });
      renameSync(join(dir, file), join(dir, "removidos", file));
    } catch {
      // fica em anexos/
    }
  }
}

export function removeAttachment(db: DatabaseSync, dir: string, id: number): void {
  const file = inTransaction(db, () => {
    const row = db.prepare("DELETE FROM attachment WHERE id = ? RETURNING note_id, file").get(id) as { note_id: number; file: string } | undefined;
    if (!row) throw new TransactionError("anexo inexistente");
    dropEmpty(db, row.note_id);
    return row.file;
  });
  retire(db, dir, [file]);
}

// Nota que ficou sem compra, com os anexos dela.
export function removeLooseNote(db: DatabaseSync, dir: string, id: number): void {
  const note = loadNotes(db).find((n) => n.id === id);
  if (!note) throw new TransactionError("nota inexistente");
  if (note.txns.length + note.lines.length > 0) throw new TransactionError("Esta nota ainda é de uma compra.");
  const files = (db.prepare("SELECT file FROM attachment WHERE note_id = ?").all(id) as { file: string }[]).map((r) => r.file);
  db.prepare("DELETE FROM note WHERE id = ?").run(id); // os anexos saem junto (ON DELETE CASCADE)
  retire(db, dir, files);
}

// Leva para a pasta da nuvem os anexos que ainda não estão lá. O que foi removido aqui continua lá.
export async function copyAttachments(dir: string, folder: string): Promise<void> {
  if (!existsSync(dir)) return; // nenhum anexo ainda
  // Como em copyBackup: nuvem desligada não é erro, e o macOS pode parar aqui para pedir permissão.
  try {
    await access(dirname(folder));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
    throw e;
  }
  await mkdir(folder, { recursive: true });
  const errors: unknown[] = []; // um arquivo com problema não impede os outros
  for (const f of await readdir(dir, { withFileTypes: true })) {
    if (f.isFile() && /-[0-9a-f]{12}\.(pdf|jpg|png|heic)$/.test(f.name)) await copyBackup(join(dir, f.name), join(folder, "anexos")).catch((e: unknown) => errors.push(e));
  }
  if (errors.length > 0) throw errors[0];
}
