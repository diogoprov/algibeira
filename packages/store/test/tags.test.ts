import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { findCategory, type InvoiceLine, money, type Transaction } from "@finapp/core";
import { describe, expect, it } from "vitest";
import { importInvoice } from "../src/invoice.js";
import { openStore } from "../src/schema.js";
import { importStatement, setLineDecision } from "../src/statement.js";
import { deleteTag, loadTags, saveTag, setLineTag, setTransactionTags } from "../src/tags.js";
import { loadGrid, loadTransactions, setTransactionParts } from "../src/transactions.js";
import { putTransactions } from "./helpers.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const hotel = findCategory("expense", "Hospedagem").id;
const food = findCategory("expense", "Restaurantes").id;
const CARD = "Cartão XP";
const t = (amount: string, over: Partial<Transaction> = {}): Transaction => ({
  account: CARD, date: "2099-01-05", cashDate: "2099-01-10", amount: money(amount, "BRL"), description: "Loja", categoryId: hotel, installment: null, ...over,
});
const part = (n: number, date: string, cashDate: string, over: Partial<Transaction> = {}) => t("100", { date, cashDate, description: `HOTEL 0${n}/04`, installment: { n, of: 4 }, ...over });
const open = (...txns: Transaction[]) => {
  const db = openStore(":memory:");
  putTransactions(db, txns);
  return db;
};
const statement = (db: ReturnType<typeof openStore>, lines: [date: string, description: string, amount: string][]) =>
  importStatement(db, {
    fileHash: "e", statement: { account: "Conta XP", holder: "Fulano de Tal", from: "2099-01-01", to: "2099-01-31", opening: null, lines: lines.map(([date, description, amount]) => ({ date, description, amount: money(amount, "BRL") })) },
  }, true);

it("banco da versão 28 ganha os marcadores sem mudar o que já tinha", () => {
  const path = join(mkdtempSync(join(tmpdir(), "finapp-")), "v28.db");
  const old = new DatabaseSync(path);
  old.exec(`
    CREATE TABLE txn (id INTEGER PRIMARY KEY, account TEXT NOT NULL, date TEXT NOT NULL, cash_date TEXT, amount TEXT NOT NULL, currency TEXT NOT NULL, description TEXT NOT NULL,
      bank_description TEXT, category_id TEXT NOT NULL, user_category_id TEXT, installment_n INTEGER, installment_count INTEGER, dedupe_key TEXT NOT NULL UNIQUE, import_batch_id INTEGER NOT NULL) STRICT;
    CREATE TABLE statement_line (id INTEGER PRIMARY KEY, account TEXT NOT NULL, date TEXT NOT NULL, amount TEXT NOT NULL, description TEXT NOT NULL, dedupe_key TEXT NOT NULL UNIQUE,
      import_batch_id INTEGER NOT NULL, decision TEXT, category_id TEXT) STRICT;
    INSERT INTO txn VALUES (1, 'Cartão', '2099-01-05', '2099-01-10', '10', 'BRL', 'Loja', NULL, '${hotel}', NULL, NULL, NULL, 'k', 1);
    PRAGMA user_version = 28;
  `);
  old.close();
  const db = openStore(path);
  expect(loadTransactions(db)).toMatchObject([{ id: 1, description: "Loja", tagId: null }]);
  saveTag(db, null, "Viagem");
  setTransactionTags(db, [{ id: 1, tagId: 1 }]);
  deleteTag(db, 1);
  expect(loadTransactions(db)).toMatchObject([{ id: 1, tagId: null }]);
  db.close();
});

describe("saveTag e deleteTag", () => {
  it("cria, renomeia e recusa nome vazio, longo ou repetido, mesmo com outro acento", () => {
    const db = open();
    expect(saveTag(db, null, "  Viagem   à praia ")).toEqual({ id: 1, name: "Viagem à praia" });
    expect(() => saveTag(db, null, "viagem a praia")).toThrow("Já existe");
    expect(saveTag(db, 1, "VIAGEM à praia")).toEqual({ id: 1, name: "VIAGEM à praia" });
    for (const bad of ["  ", "x".repeat(61)]) expect(() => saveTag(db, null, bad)).toThrow("nome");
    expect(() => saveTag(db, 9, "Outro")).toThrow("inexistente");
    expect(() => deleteTag(db, 9)).toThrow("inexistente");
  });

  it("apagar só tira o marcador: compra, extrato e orçamento ficam iguais", () => {
    const db = open(t("10"));
    statement(db, [["2099-01-12", "PIX GUIA", "-30"]]);
    const before = [loadTransactions(db), loadGrid(db)];
    saveTag(db, null, "Viagem");
    setTransactionTags(db, [{ id: 1, tagId: 1 }]);
    setLineTag(db, { id: 1, tagId: 1 });
    expect(loadGrid(db)).toEqual(before[1]);
    deleteTag(db, 1);
    expect([loadTransactions(db), loadGrid(db)]).toEqual(before);
    expect(db.prepare("SELECT tag_id FROM statement_line").all().map((r) => r.tag_id)).toEqual([null]);
  });
});

describe("loadTags", () => {
  it("soma compra dividida, estorno, dólar e Pix do extrato, com período e categorias", () => {
    const db = open(t("100"), t("-20", { description: "Estorno" }), t("8", { amount: money("8", "USD"), cashDate: null, date: "2099-01-02" }), t("999", { description: "Fora" }));
    setTransactionParts(db, 1, [{ categoryId: food, amount: "30" }]);
    statement(db, [["2099-01-12", "PIX GUIA", "-50"], ["2099-01-13", "PIX AMIGO", "15"]]);
    saveTag(db, null, "Viagem");
    saveTag(db, null, "Festa");
    setTransactionTags(db, [1, 2, 3].map((id) => ({ id, tagId: 1 })));
    setLineTag(db, { id: 1, tagId: 1 });
    setLineTag(db, { id: 2, tagId: 1 });
    setLineDecision(db, 1, "entry", food);
    const [party, trip] = loadTags(db);
    expect(party).toMatchObject({ name: "Festa", from: null, to: null, totals: [], entries: [] });
    expect(trip).toMatchObject({ name: "Viagem", from: "2099-01-02", to: "2099-01-13" });
    expect(trip!.totals).toEqual([
      { currency: "BRL", spent: "150.00", returned: "35.00", net: "115.00", categories: [{ categoryId: food, amount: "80.00" }, { categoryId: hotel, amount: "50.00" }, { categoryId: null, amount: "-15.00" }] },
      { currency: "USD", spent: "8.00", returned: "0.00", net: "8.00", categories: [{ categoryId: hotel, amount: "8.00" }] },
    ]);
    expect(trip!.entries.map((e) => [e.source, e.amount])).toEqual([["line", "-15"], ["line", "50"], ["txn", "100"], ["txn", "-20"], ["txn", "8"]]);
  });
});

describe("setTransactionTags", () => {
  it("devolve as outras parcelas que ficaram diferentes; marca todos ou nenhum", () => {
    const db = open(part(1, "2099-01-05", "2099-01-10"), part(2, "2099-02-05", "2099-02-10"), part(3, "2099-03-05", "2099-03-10"), t("100"));
    saveTag(db, null, "Viagem");
    saveTag(db, null, "Festa");
    setTransactionTags(db, [{ id: 3, tagId: 2 }]);
    expect(setTransactionTags(db, [{ id: 1, tagId: 1 }])).toEqual([2, 3]); // a 3 tem outro marcador
    expect(setTransactionTags(db, [{ id: 2, tagId: 1 }, { id: 3, tagId: 1 }])).toEqual([]);
    expect(setTransactionTags(db, [{ id: 1, tagId: null }])).toEqual([2, 3]); // e avisa também ao tirar
    setTransactionTags(db, [{ id: 2, tagId: null }, { id: 3, tagId: 2 }]);
    expect(() => setTransactionTags(db, [{ id: 1, tagId: 1 }, { id: 99, tagId: 1 }])).toThrow("inexistente");
    expect(() => setTransactionTags(db, [{ id: 1, tagId: 9 }])).toThrow("marcador");
    expect(loadTransactions(db).map((x) => x.tagId)).toEqual([null, null, null, 2]); // por data: 1, 4, 2, 3
  });
});

it("o período do marcador é o das compras, e não o das parcelas", () => {
  const db = open(part(1, "2099-01-05", "2099-01-10"), part(3, "2099-03-05", "2099-03-10"));
  saveTag(db, null, "Viagem");
  setTransactionTags(db, [{ id: 1, tagId: 1 }, { id: 2, tagId: 1 }]);
  expect(loadTags(db)[0]).toMatchObject({ from: "2099-01-05", to: "2099-01-05", totals: [{ net: "200.00" }] });
});

describe("setLineTag", () => {
  it("recusa pagamento de fatura, dinheiro entre contas e gasto que também está em Lançamentos", () => {
    const db = open(t("40", { account: "Conta XP", description: "Pix" }));
    statement(db, [["2099-01-10", "PAGAMENTO DE FATURA", "-100"], ["2099-01-11", "PIX ENVIADO FULANO DE TAL", "-5"], ["2099-01-12", "PIX LOJA", "-40"], ["2099-01-14", "PIX OUTRA", "-40"], ["2099-01-12", "PIX GUIA", "-41"]]);
    saveTag(db, null, "Viagem");
    const ids = Object.fromEntries((db.prepare("SELECT id, description FROM statement_line").all() as { id: number; description: string }[]).map((r) => [r.description, r.id]));
    expect(() => setLineTag(db, { id: ids["PAGAMENTO DE FATURA"]!, tagId: 1 })).toThrow("fatura");
    expect(() => setLineTag(db, { id: ids["PIX ENVIADO FULANO DE TAL"]!, tagId: 1 })).toThrow("entre contas");
    expect(() => setLineTag(db, { id: ids["PIX LOJA"]!, tagId: 1 })).toThrow("Lançamentos");
    setLineDecision(db, ids["PAGAMENTO DE FATURA"]!, "entry", food); // outra situação não muda o que ele é
    expect(() => setLineTag(db, { id: ids["PAGAMENTO DE FATURA"]!, tagId: 1 })).toThrow("fatura");
    setLineTag(db, { id: ids["PIX OUTRA"]!, tagId: 1 }); // só um dos dois iguais está em Lançamentos
    setLineTag(db, { id: ids["PIX OUTRA"]!, tagId: null });
    setLineTag(db, { id: ids["PIX GUIA"]!, tagId: 1 });
    expect(loadTags(db)[0]!.totals[0]!.net).toBe("41.00");
    setLineTag(db, { id: ids["PIX GUIA"]!, tagId: null });
    expect(loadTags(db)[0]!.entries).toEqual([]);
  });

  it("linha marcada que volta a ser dinheiro entre contas sai do total", () => {
    const db = open();
    statement(db, [["2099-01-10", "PIX ENVIADO FULANO DE TAL", "-100"]]);
    saveTag(db, null, "Viagem");
    setLineDecision(db, 1, "entry", food);
    setLineTag(db, { id: 1, tagId: 1 });
    expect(loadTags(db)[0]!.totals).toHaveLength(1);
    setLineDecision(db, 1, null, null);
    expect(loadTags(db)[0]!.totals).toEqual([]);
  });
});

describe("parcela nova na fatura", () => {
  const line = (n: number, over: Partial<InvoiceLine> = {}): InvoiceLine => ({ date: `2099-0${n}-05`, description: "HOTEL CIDADE", amount: money("100", "BRL"), original: null, installment: { n, of: 4 }, ...over });
  const file = (...lines: InvoiceLine[]) => ({ fileHash: "f", invoice: { account: CARD, dueDate: "2099-03-10", lines, ignoredPayments: 0 } });
  const seeded = (marks: (number | null)[]) => {
    const db = open(part(1, "2099-01-05", "2099-01-10"), part(2, "2099-02-05", "2099-02-10"));
    saveTag(db, null, "Viagem");
    setTransactionTags(db, marks.map((tagId, i) => ({ id: i + 1, tagId })));
    return db;
  };

  it("herda o marcador, e a prévia avisa sem gravar", () => {
    const db = seeded([1, 1]);
    const f = file(line(3), line(3, { description: "PADARIA", installment: null }));
    expect(importInvoice(db, f, false)).toMatchObject({ added: [{ tag: "Viagem" }, { tag: null }] });
    expect(loadTransactions(db)).toHaveLength(2);
    importInvoice(db, f, true);
    expect(loadTransactions(db).map((x) => x.tagId)).toEqual([1, 1, 1, null]);
  });

  it("não herda se só uma das parcelas anteriores foi marcada", () => {
    expect(importInvoice(seeded([1, null]), file(line(3)), false)).toMatchObject({ added: [{ tag: null }] });
  });
});
