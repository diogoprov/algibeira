import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findCategory, type InvoiceLine, money, type Transaction } from "@finapp/core";
import { beforeEach, describe, expect, it } from "vitest";
import { importInvoice } from "../src/invoice.js";
import { addAttachment, attachmentPath, attachmentsDir, copyAttachments, loadNotes, removeAttachment, removeLooseNote, setNoteText } from "../src/notes.js";
import { openStore } from "../src/schema.js";
import { importStatement } from "../src/statement.js";
import { loadGrid, loadTransactions } from "../src/transactions.js";
import { putTransactions } from "./helpers.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099). Os "arquivos" têm só o começo que identifica o tipo.
const CARD = "Cartão XP";
const t = (amount: string, over: Partial<Transaction> = {}): Transaction => ({
  account: CARD, date: "2099-01-05", cashDate: "2099-01-10", amount: money(amount, "BRL"), description: "Loja", categoryId: findCategory("expense", "Hospedagem").id, installment: null, ...over,
});
const part = (n: number) => t("100", { date: `2099-0${n}-05`, cashDate: `2099-0${n}-10`, description: `HOTEL 0${n}/04`, installment: { n, of: 4 } });
const open = (...txns: Transaction[]) => {
  const db = openStore(":memory:");
  putTransactions(db, txns);
  return db;
};
const pdf = (text = "um") => Buffer.from(`%PDF-1.4 ${text}`);
let dir: string;
beforeEach(() => void (dir = join(mkdtempSync(join(tmpdir(), "finapp-anexos-")), "anexos")));

it("banco da versão 30 ganha as notas sem mudar o que já tinha", () => {
  const path = join(mkdtempSync(join(tmpdir(), "finapp-")), "v30.db");
  const old = openStore(path);
  putTransactions(old, [t("10")]);
  old.exec("ALTER TABLE txn DROP COLUMN note_id; ALTER TABLE statement_line DROP COLUMN note_id; DROP TABLE attachment; DROP TABLE note; PRAGMA user_version = 30");
  old.close();
  const db = openStore(path);
  setNoteText(db, { txnId: 1 }, "garantia");
  expect(loadNotes(db)).toMatchObject([{ text: "garantia", txns: [1] }]);
  expect(loadTransactions(db)).toMatchObject([{ id: 1, description: "Loja" }]);
  db.close();
});

describe("texto da nota", () => {
  it("cria, muda e some quando fica vazia, sem mexer no orçamento", () => {
    const db = open(t("10"), t("20"));
    const grid = loadGrid(db);
    setNoteText(db, { txnId: 1 }, "  garantia até 2100 \n");
    expect(loadNotes(db)).toEqual([{ id: 1, text: "garantia até 2100", origin: null, files: [], txns: [1], lines: [] }]);
    setNoteText(db, { txnId: 1 }, "outra");
    expect(loadNotes(db)).toMatchObject([{ id: 1, text: "outra" }]);
    setNoteText(db, { txnId: 1 }, " ");
    expect(loadNotes(db)).toEqual([]);
    expect(loadGrid(db)).toEqual(grid);
    expect(() => setNoteText(db, { txnId: 9 }, "x")).toThrow("inexistente");
    expect(() => setNoteText(db, { txnId: 1 }, "x".repeat(2001))).toThrow("2.000");
    expect(loadNotes(db)).toEqual([]);
  });

  it("vale para a linha do extrato", () => {
    const db = open();
    importStatement(db, { fileHash: "e", statement: { account: "Conta XP", holder: "Fulano de Tal", from: "2099-01-01", to: "2099-01-31", opening: null, lines: [{ date: "2099-01-12", description: "PIX MEDICO", amount: money("-30", "BRL") }] } }, true);
    setNoteText(db, { lineId: 1 }, "consulta");
    expect(loadNotes(db)).toMatchObject([{ text: "consulta", txns: [], lines: [1] }]);
  });

  it("vale para todas as parcelas, e a que chegar numa fatura nova também recebe", () => {
    const db = open(part(1), part(2), t("100"));
    setNoteText(db, { txnId: 2 }, "reserva");
    expect(loadNotes(db)).toMatchObject([{ txns: [1, 2] }]);
    const line: InvoiceLine = { date: "2099-03-05", description: "HOTEL 03/04", amount: money("100", "BRL"), installment: { n: 3, of: 4 } };
    importInvoice(db, { fileHash: "a", invoice: { account: CARD, dueDate: "2099-03-10", lines: [line], ignoredPayments: [] } } as never, true, { accepted: true });
    expect(loadNotes(db)).toMatchObject([{ txns: [1, 2, 4] }]);
  });

  it("fatura com duas parcelas iguais: nenhuma herda a nota, porque não dá para saber qual é", () => {
    const db = open(part(1));
    setNoteText(db, { txnId: 1 }, "qual delas?");
    const line: InvoiceLine = { date: "2099-02-05", description: "HOTEL 02/04", amount: money("100", "BRL"), installment: { n: 2, of: 4 } };
    importInvoice(db, { fileHash: "a", invoice: { account: CARD, dueDate: "2099-02-10", lines: [line, { ...line }], ignoredPayments: [] } } as never, true, { accepted: true });
    expect(loadNotes(db)).toMatchObject([{ txns: [1] }]);
  });

  it("com duas compras parceladas iguais, fica só na parcela escolhida", () => {
    const db = open(part(1), part(1), part(2), part(2));
    setNoteText(db, { txnId: 1 }, "qual delas?");
    expect(loadNotes(db)).toMatchObject([{ txns: [1] }]);
  });
});

describe("anexos", () => {
  it("guarda uma cópia com o nome reconhecível, e dois iguais na mesma compra viram um", () => {
    const db = open(t("10"));
    addAttachment(db, dir, { txnId: 1 }, "../Nota: fiscal?.PDF", pdf());
    addAttachment(db, dir, { txnId: 1 }, "../Nota: fiscal?.PDF", pdf());
    const [note] = loadNotes(db);
    expect(note).toMatchObject({ text: "", files: [{ id: 1, name: "../Nota: fiscal?.PDF", size: 11 }] });
    const files = readdirSync(dir);
    expect(files).toEqual([expect.stringMatching(/^nota fiscal-[0-9a-f]{12}\.pdf$/)]);
    expect(readFileSync(attachmentPath(db, dir, 1)!)).toEqual(pdf());
  });

  it("aceita PDF, JPG, PNG e HEIC pelo conteúdo, e recusa o resto, vazio ou grande", () => {
    const db = open(t("10"));
    const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypheic")]);
    const good: [string, Buffer, string][] = [["a", Buffer.from([0xff, 0xd8, 0xff, 1]), "jpg"], ["b", Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), "png"], ["c", heic, "heic"]];
    for (const [name, bytes] of good) addAttachment(db, dir, { txnId: 1 }, name, bytes);
    expect(readdirSync(dir).map((f) => f.split(".").at(-1)).sort()).toEqual(["heic", "jpg", "png"]);
    for (const bad of [Buffer.from("<html>"), Buffer.from("MZ programa"), Buffer.alloc(0)]) expect(() => addAttachment(db, dir, { txnId: 1 }, "x.pdf", bad)).toThrow("PDF, JPG, PNG ou HEIC");
    expect(() => addAttachment(db, dir, { txnId: 1 }, "x.pdf", Buffer.concat([pdf(), Buffer.alloc(10 * 1024 * 1024)]))).toThrow("10 MB");
    expect(() => addAttachment(db, dir, { txnId: 9 }, "x.pdf", pdf("novo"))).toThrow("inexistente");
    expect(readdirSync(dir)).toHaveLength(3);
  });

  it("remover leva o arquivo para removidos, só depois do último uso, e a nota vazia some", () => {
    const db = open(t("10"), t("20"));
    for (const txnId of [1, 2]) addAttachment(db, dir, { txnId }, "nota.pdf", pdf());
    const [file] = readdirSync(dir);
    removeAttachment(db, dir, 1);
    expect(loadNotes(db)).toMatchObject([{ txns: [2] }]);
    expect(existsSync(join(dir, file!))).toBe(true);
    setNoteText(db, { txnId: 2 }, "fica");
    removeAttachment(db, dir, 2);
    expect(loadNotes(db)).toMatchObject([{ text: "fica", files: [] }]);
    expect(readdirSync(join(dir, "removidos"))).toEqual([file]);
    expect(() => removeAttachment(db, dir, 2)).toThrow("inexistente");
  });

  it("o mesmo arquivo com outro nome em maiúsculas é um só, e remover de uma compra não tira da outra", () => {
    const db = open(t("10"), t("20"));
    addAttachment(db, dir, { txnId: 1 }, "Nota.pdf", pdf());
    addAttachment(db, dir, { txnId: 2 }, "nota.pdf", pdf());
    expect(readdirSync(dir)).toHaveLength(1);
    removeAttachment(db, dir, 1);
    expect(attachmentPath(db, dir, 2)).not.toBeNull();
  });

  it("anexar de novo o arquivo que sumiu da pasta traz ele de volta", () => {
    const db = open(t("10"));
    addAttachment(db, dir, { txnId: 1 }, "nota.pdf", pdf());
    rmSync(dir, { recursive: true });
    addAttachment(db, dir, { txnId: 1 }, "nota.pdf", pdf());
    expect(attachmentPath(db, dir, 1)).not.toBeNull();
    expect(loadNotes(db)[0]!.files).toHaveLength(1);
  });

  it("sem conseguir mover o arquivo removido, ele fica onde está e a nota sai", () => {
    const db = open(t("10"));
    addAttachment(db, dir, { txnId: 1 }, "nota.pdf", pdf());
    writeFileSync(join(dir, "removidos"), "um arquivo no lugar da pasta");
    removeAttachment(db, dir, 1);
    expect(loadNotes(db)).toEqual([]);
    expect(readdirSync(dir)).toHaveLength(2);
  });

  it("outro banco na mesma pasta usa outra pasta de anexos", () => {
    expect(attachmentsDir(join("x", "finapp.db"))).toBe(join("x", "anexos"));
    expect(attachmentsDir(join("x", "teste.db"))).toBe(join("x", "anexos-teste"));
  });

  it("arquivo que sumiu da pasta: o caminho volta nulo, e remover ainda funciona", () => {
    const db = open(t("10"));
    expect(attachmentPath(db, dir, 1)).toBeNull();
    addAttachment(db, dir, { txnId: 1 }, "nota.pdf", pdf());
    dir = join(dir, "outra");
    expect(attachmentPath(db, dir, 1)).toBeNull();
    removeAttachment(db, dir, 1);
    expect(loadNotes(db)).toEqual([]);
  });
});

it("fatura que tira a compra avisa e não perde a nota: ela fica solta, com o nome da compra", () => {
  const db = open(t("80", { description: "Loja Antiga" }));
  addAttachment(db, dir, { txnId: 1 }, "nota.pdf", pdf());
  const other: InvoiceLine = { date: "2099-01-06", description: "OUTRA", amount: money("7", "BRL"), installment: null };
  const file = { fileHash: "b", invoice: { account: CARD, dueDate: "2099-01-10", lines: [other], ignoredPayments: [] } } as never;
  expect(importInvoice(db, file, false)).toMatchObject({ removed: [{ noteId: 1, loosens: true }] });
  importInvoice(db, file, true, { accepted: true });
  expect(loadNotes(db)).toMatchObject([{ txns: [], lines: [], origin: "Loja Antiga, 05/01/2099, R$ 80,00", files: [{ name: "nota.pdf" }] }]);
  removeLooseNote(db, dir, 1);
  expect(loadNotes(db)).toEqual([]);
  expect(readdirSync(join(dir, "removidos"))).toHaveLength(1);
  setNoteText(db, { txnId: loadTransactions(db)[0]!.id }, "em uso");
  expect(() => removeLooseNote(db, dir, loadNotes(db)[0]!.id)).toThrow("compra");
});

it("a compra que volta numa fatura seguinte recupera a nota solta", () => {
  const db = open(t("80", { description: "LOJA" }));
  setNoteText(db, { txnId: 1 }, "garantia");
  const line = (description: string, date: string, amount: string): InvoiceLine => ({ date, description, amount: money(amount, "BRL"), installment: null });
  const bring = (fileHash: string, lines: InvoiceLine[]) => importInvoice(db, { fileHash, invoice: { account: CARD, dueDate: "2099-01-10", lines, ignoredPayments: [] } } as never, true, { accepted: true });
  bring("a", [line("OUTRA", "2099-01-06", "7")]);
  expect(loadNotes(db)).toMatchObject([{ txns: [] }]);
  bring("b", [line("OUTRA", "2099-01-06", "7"), line("LOJA", "2099-01-05", "80")]);
  const back = loadTransactions(db).find((x) => x.description === "LOJA")!;
  expect(loadNotes(db)).toMatchObject([{ text: "garantia", txns: [back.id] }]);
});

it("parcela que sai, com outra ainda no app, não solta a nota", () => {
  const db = open(part(1), part(2));
  setNoteText(db, { txnId: 1 }, "x");
  const other: InvoiceLine = { date: "2099-02-06", description: "OUTRA", amount: money("7", "BRL"), installment: null };
  expect(importInvoice(db, { fileHash: "b", invoice: { account: CARD, dueDate: "2099-02-10", lines: [other], ignoredPayments: [] } } as never, false)).toMatchObject({ removed: [{ noteId: 1, loosens: false }] });
});

describe("copyAttachments", () => {
  it("um arquivo que falha não impede os outros, e o erro aparece", async () => {
    const db = open(t("10"));
    const cloud = join(mkdtempSync(join(tmpdir(), "finapp-nuvem-")), "FinApp");
    for (const x of ["a", "b"]) addAttachment(db, dir, { txnId: 1 }, `${x}.pdf`, pdf(x));
    const [first, second] = readdirSync(dir).sort();
    mkdirSync(join(cloud, "anexos", `${first}.parcial`, "x"), { recursive: true }); // uma pasta no lugar da cópia
    await expect(copyAttachments(dir, cloud)).rejects.toThrow();
    expect(existsSync(join(cloud, "anexos", second!))).toBe(true);
  });

  it("copia cada arquivo uma vez, sem os removidos, e refaz a cópia interrompida", async () => {
    const db = open(t("10"));
    const cloud = join(mkdtempSync(join(tmpdir(), "finapp-nuvem-")), "FinApp");
    await copyAttachments(dir, cloud); // sem anexos ainda
    expect(existsSync(cloud)).toBe(false);
    addAttachment(db, dir, { txnId: 1 }, "a.pdf", pdf("a"));
    addAttachment(db, dir, { txnId: 1 }, "b.pdf", pdf("b"));
    removeAttachment(db, dir, 2);
    const [name] = readdirSync(dir).filter((f) => f.endsWith(".pdf"));
    mkdirSync(join(cloud, "anexos"), { recursive: true });
    writeFileSync(join(cloud, "anexos", `${name}.parcial`), "metade");
    await copyAttachments(dir, cloud);
    expect(readdirSync(join(cloud, "anexos"))).toEqual([name]);
    writeFileSync(join(cloud, "anexos", name!), "já estava");
    await copyAttachments(dir, cloud);
    expect(readFileSync(join(cloud, "anexos", name!), "utf8")).toBe("já estava");
  });

  it("nuvem desligada não é erro; pasta que não aceita arquivo é", async () => {
    const db = open(t("10"));
    addAttachment(db, dir, { txnId: 1 }, "a.pdf", pdf());
    const base = mkdtempSync(join(tmpdir(), "finapp-nuvem-"));
    await copyAttachments(dir, join(base, "desligada", "FinApp"));
    expect(readdirSync(base)).toEqual([]);
    writeFileSync(join(base, "FinApp"), "um arquivo no lugar da pasta");
    await expect(copyAttachments(dir, join(base, "FinApp"))).rejects.toThrow();
  });
});
