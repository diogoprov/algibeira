import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { Decimal } from "decimal.js";
import { type ImportedPayer, importedPayers, parsePayFile, type PayRecord } from "@finapp/core";
import { readPdfLines } from "./readers.js";

// Holerites e informes de rendimentos. Guarda só quem pagou, quando e quanto: nem CPF, nem matrícula, nem conta.
export interface PayFile {
  fileHash: string;
  record: PayRecord;
}

// null = não é holerite nem informe.
export async function parsePaySlip(bytes: Buffer): Promise<PayFile | null> {
  if (!bytes.includes("%PDF-")) return null;
  const record = parsePayFile(await readPdfLines(bytes));
  return record && { fileHash: createHash("sha256").update(bytes).digest("hex"), record };
}

const text = (v: Decimal | null) => v?.toFixed(2) ?? null;

// Não muda o orçamento: o salário já entra pelo extrato do banco.
export function importPay(db: DatabaseSync, { fileHash, record: r }: PayFile, commit: boolean) {
  if (db.prepare("SELECT 1 FROM import_batch WHERE file_hash = ?").get(fileHash)) return { status: "duplicate" as const };
  const stored = (period: string) => db.prepare("SELECT 1 FROM pay_record WHERE payer = ? AND period = ?").get(r.payer, period) !== undefined;
  const result = {
    payer: r.payer, period: r.period, income: r.income.toFixed(2), repaid: text(r.repaid), social: r.social.toFixed(2), withheld: r.withheld.toFixed(2), fund: r.fund.toFixed(2),
    sponsor: text(r.sponsor), healthBack: text(r.healthBack), outside: r.outside.toFixed(2),
    replaces: stored(r.period), // já há um deste mês ou ano, que será trocado
    yearly: r.period.length === 7 && stored(r.period.slice(0, 4)), // o informe do ano já está no app e vale no lugar deste
  };
  if (!commit) return { status: "preview" as const, ...result };
  db.exec("BEGIN");
  try {
    const { id } = db.prepare("INSERT INTO import_batch (source, file_hash, imported_at, parsed_count, inserted_count, conflict_count) VALUES (?, ?, ?, 1, 1, 0) RETURNING id")
      .get(r.period.length === 4 ? "informe de rendimentos" : "holerite", fileHash, new Date().toISOString()) as { id: number };
    db.prepare(
      `INSERT OR REPLACE INTO pay_record (payer, period, income, repaid, social, withheld, fund, sponsor, health_back, once_income, once_repaid, import_batch_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(r.payer, r.period, result.income, result.repaid, result.social, result.withheld, result.fund, result.sponsor, result.healthBack, r.onceIncome.toFixed(2), r.onceRepaid.toFixed(2), id);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return { status: "imported" as const, ...result };
}

export function loadImportedPayers(db: DatabaseSync, year: number): ImportedPayer[] {
  const rows = db.prepare("SELECT * FROM pay_record").all() as Record<string, string | null>[];
  const sponsors = db.prepare("SELECT month, amount FROM sponsor_part").all() as { month: string; amount: string }[];
  const value = (v: string | null | undefined) => (v === null || v === undefined ? null : new Decimal(v));
  return importedPayers(rows.map((r): PayRecord => ({
    payer: r.payer!, period: r.period!, income: value(r.income)!, repaid: value(r.repaid), social: value(r.social)!, withheld: value(r.withheld)!, fund: value(r.fund)!,
    sponsor: value(r.sponsor), healthBack: value(r.health_back), onceIncome: value(r.once_income)!, onceRepaid: value(r.once_repaid)!, outside: new Decimal(0),
  })), sponsors.map((s) => ({ month: s.month, amount: new Decimal(s.amount) })), year);
}
