import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dedupeKeys, findCategory, type Invoice, type InvoiceLine, money, sum, type Transaction } from "@finapp/core";
import { describe, expect, it } from "vitest";
import { importInvoice, parseInvoiceFile } from "../src/invoice.js";
import { openStore } from "../src/schema.js";
import { loadTransactions, setTransactionCategory, setTransactionParts } from "../src/transactions.js";
import { putTransactions } from "./helpers.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const academia = findCategory("expense", "Academia").id;
const outros = findCategory("expense", "Outros").id;
const CARD = "Cartão XP";
const t = (amount: string, over: Partial<Transaction> = {}): Transaction => ({
  account: CARD, date: "2099-01-05", cashDate: "2099-01-10", amount: money(amount, "BRL"), description: "Loja", categoryId: academia, installment: null, ...over,
});
const line = (amount: string, description: string, original: string | null = null): InvoiceLine => ({
  date: "2099-01-05", description, amount: money(amount, "BRL"), original: original ? money(original, "USD") : null, installment: null,
});
const invoice = (lines: InvoiceLine[], dueDate = "2099-01-10"): Invoice => ({ account: CARD, dueDate, lines, ignoredPayments: 0 });
const total = (db: ReturnType<typeof openStore>, due = "2099-01-10") =>
  sum(loadTransactions(db).filter((x) => x.cashDate === due).map((x) => x.amount), "BRL").amount.toString();

describe("importInvoice", () => {
  const seeded = () => {
    const db = openStore(":memory:");
    putTransactions(db, [
      t("10"), t("99", { description: "Só no app" }),
      t("5", { account: "A identificar", cashDate: null, amount: money("5", "USD"), description: "Recibo" }),
    ]);
    return db;
  };
  const inv = invoice([line("10", "LOJA*1"), line("29", "REVISTA", "5"), line("3", "LOJA*1"), line("4", "NOVA")]);

  it("prévia não grava; gravar mantém o casado, resolve o recibo, acrescenta e tira a sobra", () => {
    const db = seeded();
    setTransactionCategory(db, [1], outros); // escolha do usuário tem de sobreviver
    const before = loadTransactions(db);
    expect(importInvoice(db, { fileHash: "b1", invoice: inv }, false)).toMatchObject({ status: "preview" });
    expect(loadTransactions(db)).toEqual(before);

    const r = importInvoice(db, { fileHash: "b1", invoice: inv }, true);
    if (r.status === "duplicate") throw new Error("inesperado");
    expect([r.matched, r.resolved.length, r.added.length, r.removed.length]).toEqual([1, 1, 2, 1]);
    const rows = loadTransactions(db);
    expect(rows.find((x) => x.id === 1)).toMatchObject({ description: "Loja", categoryId: outros, reviewed: true });
    expect(rows.find((x) => x.description === "Recibo")).toMatchObject({ account: CARD, cashDate: "2099-01-10", amount: money("29", "BRL"), categoryId: academia });
    expect(rows.some((x) => x.description === "Só no app")).toBe(false);
    expect(total(db)).toBe("46");
    expect(importInvoice(db, { fileHash: "b1", invoice: inv }, true).status).toBe("duplicate");
    // Mesma fatura baixada de novo (outro arquivo): tudo casa, nada muda.
    expect(importInvoice(db, { fileHash: "b2", invoice: inv }, true)).toMatchObject({ matched: 4, added: [], removed: [] });
    expect(total(db)).toBe("46");
  });

  it("importar a mesma fatura de novo mantém a divisão da compra", () => {
    const db = seeded();
    setTransactionParts(db, 1, [{ categoryId: outros, amount: "4" }]);
    importInvoice(db, { fileHash: "b1", invoice: inv }, true);
    expect(loadTransactions(db).find((x) => x.id === 1)!.parts).toEqual([{ categoryId: outros, amount: money("4", "BRL") }]);
    expect(total(db)).toBe("46");
  });

  it("aprende a categoria do estabelecimento com a fatura casada", () => {
    const db = seeded();
    importInvoice(db, { fileHash: "b1", invoice: inv }, true);
    const r = importInvoice(db, { fileHash: "b3", invoice: invoice([line("8", "loja*1"), line("9", "NUNCA VISTA")], "2099-02-10") }, false);
    expect(r).toMatchObject({ added: [{ categoryId: academia }, { categoryId: outros }] });
  });
});

describe("importInvoice: proteção contra perda e contagem dupla", () => {
  const full = invoice([line("10", "LOJA A"), line("20", "LOJA B"), line("30", "LOJA C")]);
  const partial = invoice([line("20", "LOJA B")]);
  const saved = () => {
    const db = openStore(":memory:");
    importInvoice(db, { fileHash: "completa", invoice: full }, true);
    return db;
  };

  it("fatura que tira compra vinda do banco só grava com confirmação", () => {
    const db = saved();
    const file = { fileHash: "parcial", invoice: partial };
    expect(importInvoice(db, file, false)).toMatchObject({ status: "preview", warnings: { removesBank: true, closedMonth: false } });
    expect(() => importInvoice(db, file, true)).toThrow("confirmação");
    expect(total(db)).toBe("60");
    expect(importInvoice(db, file, true, { accepted: true }).status).toBe("imported");
    expect(total(db)).toBe("20");
  });

  it("a fatura completa já importada volta depois de uma parcial", () => {
    const db = saved();
    importInvoice(db, { fileHash: "parcial", invoice: partial }, true, { accepted: true });
    const again = { fileHash: "completa", invoice: full };
    expect(importInvoice(db, again, false)).toMatchObject({ status: "preview", matched: 1, added: [{ description: "LOJA A" }, { description: "LOJA C" }] });
    expect(importInvoice(db, again, true).status).toBe("imported");
    expect(total(db)).toBe("60");
    expect(importInvoice(db, again, true).status).toBe("duplicate");
    expect(importInvoice(db, { fileHash: "parcial", invoice: partial }, false).status).toBe("duplicate"); // arquivo antigo só tiraria compras
  });

  it("mesma compra em fatura de outro vencimento: avisa na prévia e grava só com confirmação", () => {
    const db = saved();
    const file = { fileHash: "fev", invoice: invoice([line("10", "LOJA A"), line("7", "LOJA D")], "2099-02-10") };
    expect(importInvoice(db, file, false)).toMatchObject({ status: "preview", repeated: [{ description: "LOJA A", otherDueDate: "2099-01-10" }] });
    expect(() => importInvoice(db, file, true)).toThrow("confirmação");
    expect(importInvoice(db, file, true, { accepted: true }).status).toBe("imported");
    expect([total(db), total(db, "2099-02-10")]).toEqual(["60", "17"]);
  });

  it("duas compras iguais: devolver a que falta não repete a chave da que ficou", () => {
    const db = openStore(":memory:");
    const twice = invoice([line("10", "LOJA A"), line("10", "LOJA A")]);
    importInvoice(db, { fileHash: "a", invoice: twice }, true);
    db.exec("DELETE FROM txn WHERE id = 1"); // sobra a segunda ocorrência
    expect(importInvoice(db, { fileHash: "b", invoice: twice }, true)).toMatchObject({ status: "imported", repeated: [] });
    expect(total(db)).toBe("20");
  });

  it("mês fechado: mostra o efeito na despesa do mês e só grava com confirmação", () => {
    const db = openStore(":memory:");
    putTransactions(db, [t("7", { account: "Cartão Itaú" })]);
    const file = { fileHash: "f", invoice: full };
    const now = new Date("2099-02-15T12:00:00");
    const r = importInvoice(db, file, false, { now });
    if (r.status === "duplicate") throw new Error("inesperado");
    expect(r.warnings).toEqual({ removesBank: false, closedMonth: true });
    expect([r.month.before.toString(), r.month.after.toString()]).toEqual(["7", "67"]);
    expect(() => importInvoice(db, file, true, { now })).toThrow("confirmação");
    expect(total(db)).toBe("7");
    expect(importInvoice(db, file, true, { now, accepted: true }).status).toBe("imported");
    expect(total(db)).toBe("67");
    // Mês ainda aberto, ou fatura que não muda o total: sem aviso.
    expect(importInvoice(db, { fileHash: "g", invoice: full }, false, { now })).toMatchObject({ warnings: { closedMonth: false } });
    expect(importInvoice(openStore(":memory:"), file, false, { now: new Date("2099-01-31T12:00:00") })).toMatchObject({ warnings: { closedMonth: false } });
  });
});

it("banco v6: o cartão das faturas em CSV passa a se chamar Cartão XP, também na chave de dedupe", () => {
  const path = join(mkdtempSync(join(tmpdir(), "finapp-")), "v6.db");
  const old = openStore(path);
  putTransactions(old, [t("10", { account: "Cartão das faturas em CSV" })]);
  old.exec("DROP TABLE invoice; ALTER TABLE txn DROP COLUMN bank_description; PRAGMA user_version = 6");
  old.close();
  const db = openStore(path);
  expect(loadTransactions(db)).toMatchObject([{ account: "Cartão XP" }]);
  expect(db.prepare("SELECT dedupe_key AS key FROM txn").get()).toEqual({ key: dedupeKeys([t("10")])[0] });
  db.close();
});

it("arquivo sem vencimento no nome ou de outro banco: erro claro", async () => {
  await expect(parseInvoiceFile(Buffer.from("Data;Estabelecimento;Portador;Valor;Parcela\n"), "x.csv")).rejects.toThrow("FaturaAAAA-MM-DD.csv");
  await expect(parseInvoiceFile(Buffer.from("{}"), "x.json")).rejects.toThrow("o app lê .csv, .xlsx e .pdf");
});

// Golden (dado real, fora do git): FINAPP_AMOSTRAS = pasta com as faturas e, em esperado.json, o que cada uma deve dar.
const samples = process.env.FINAPP_AMOSTRAS;
describe.skipIf(!samples)("faturas reais", () => {
  const expected = samples
    ? (JSON.parse(readFileSync(join(samples, "esperado.json"), "utf8")) as {
        invoices: [string, string, string, string][];
        foreign: { file: string; dueDate: string; ignoredPayments: number; count: number; originals: string[] };
      })
    : null;
  const read = (name: string) => parseInvoiceFile(readFileSync(join(samples!, name)), name);
  // Total de cada fatura = pagamento visto no extrato da conta.
  it.each(expected?.invoices ?? [])("%s %s: total certo", async (account, dueDate, name, total) => {
    const { invoice } = await read(name);
    expect(invoice).toMatchObject({ account, dueDate });
    expect(sum(invoice.lines.map((l) => l.amount), "BRL").amount.toString()).toBe(total);
  });
  it("compras em dólar: quantidade e valor original", async () => {
    const { file, count, originals, ...rest } = expected!.foreign;
    const { invoice } = await read(file);
    expect(invoice).toMatchObject(rest);
    expect(invoice.lines).toHaveLength(count);
    expect(invoice.lines.filter((l) => l.original).map((l) => l.original!.amount.toString())).toEqual(originals);
  });
});
