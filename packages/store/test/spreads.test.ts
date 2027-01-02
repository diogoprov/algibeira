import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type InvoiceLine, findCategory, money, type Transaction } from "@finapp/core";
import { describe, expect, it } from "vitest";
import { importInvoice } from "../src/invoice.js";
import { setManualCell } from "../src/manual.js";
import { openStore } from "../src/schema.js";
import { loadSpreads, setSpread } from "../src/spreads.js";
import { loadGrid, loadTransactions, setTransactionParts } from "../src/transactions.js";
import { putTransactions } from "./helpers.js";

// ⚠️ DADOS FICTÍCIOS (anos 2099 e 2100).
const insurance = findCategory("expense", "Seguro de Vida").id;
const home = findCategory("expense", "Energia").id;
const NOW = new Date("2100-06-15T15:00:00Z");
const t = (over: Partial<Transaction> = {}): Transaction => ({
  account: "Cartão XP", date: "2098-12-20", cashDate: "2099-01-10", amount: money("1200", "BRL"), description: "Seguradora Teste", categoryId: insurance, installment: null, ...over,
});
const open = (...txns: Transaction[]) => {
  const db = openStore(":memory:");
  putTransactions(db, txns);
  return db;
};

describe("setSpread e loadSpreads", () => {
  it("dilui uma compra, com as partes de cada categoria, sem mexer no orçamento; null para de diluir", () => {
    const db = open(t());
    setTransactionParts(db, 1, [{ categoryId: home, amount: "200" }]);
    const grid = JSON.stringify(loadGrid(db, NOW));
    setSpread(db, { txnId: 1 }, "yearly", NOW);
    expect(loadSpreads(db, NOW)).toMatchObject([{
      txnId: 1, kind: "yearly", from: "2099-01", to: "2099-12", name: "Seguradora Teste", amount: "1200", returned: null, parts: [{ categoryId: insurance, amount: "1000" }, { categoryId: home, amount: "200" }],
    }]);
    setSpread(db, { txnId: 1 }, "once", NOW); // troca, sem duplicar
    expect(loadSpreads(db, NOW)).toMatchObject([{ kind: "once", to: "2099-01" }]);
    expect(JSON.stringify(loadGrid(db, NOW))).toBe(grid);
    setSpread(db, { txnId: 1 }, null, NOW);
    expect(loadSpreads(db, NOW)).toEqual([]);
  });

  it("na Planilha, conta só o que a conta pagou, e acompanha a mudança do valor", () => {
    const db = open(t({ categoryId: home, amount: money("50", "BRL") }));
    const target = { categoryId: home, month: "2099-01" };
    expect(() => setSpread(db, target, "yearly", NOW)).toThrow("se diluem em Lançamentos");
    setManualCell(db, { category: home, month: "2099-01", amount: "600,00" }, true, NOW);
    setSpread(db, target, "yearly", NOW);
    expect(loadSpreads(db, NOW)).toMatchObject([{ txnId: null, name: "", amount: "600", parts: [{ categoryId: home, amount: "600" }] }]);
    db.exec("DELETE FROM budget_cell");
    expect(loadSpreads(db, NOW)).toMatchObject([{ amount: "0", parts: [] }]);
  });

  it("recusa parcela, estorno, dólar, compra sem fatura e receita", () => {
    const db = open(t({ installment: { n: 1, of: 2 } }), t({ amount: money("-10", "BRL") }), t({ amount: money("10", "USD") }), t({ cashDate: null, description: "Recibo" }));
    for (const x of loadTransactions(db)) expect(() => setSpread(db, { txnId: x.id }, "once", NOW)).toThrow(x.installment ? "parcelada" : "em reais");
    expect(() => setSpread(db, { txnId: 99 }, "once", NOW)).toThrow("inexistente");
    expect(() => setSpread(db, { categoryId: findCategory("income", "Salário").id, month: "2099-01" }, "once", NOW)).toThrow("despesa");
    expect(loadSpreads(db, NOW)).toEqual([]);
  });

  it("aponta o gasto que voltou, até o usuário responder", () => {
    const db = open(t(), t({ date: "2099-12-20", cashDate: "2100-01-10", amount: money("1300", "BRL"), description: "SEGURADORA TESTE 2100" }));
    setSpread(db, { txnId: 1 }, "yearly", NOW);
    expect(loadSpreads(db, NOW)[0]!.returned).toMatchObject({ txnId: 2, month: "2100-01", amount: "1300" });
    setSpread(db, { txnId: 2 }, "none", NOW);
    expect(loadSpreads(db, NOW)).toMatchObject([{ txnId: 1, returned: null }]);
    setSpread(db, { txnId: 2 }, "yearly", NOW);
    expect(loadSpreads(db, NOW).map((s) => s.returned)).toEqual([null, null]);
  });

  it("duas apólices na mesma seguradora: pergunta das duas, e a resposta de uma não cala a outra", () => {
    const next = { date: "2099-12-20", cashDate: "2100-01-10" };
    const db = open(t(), t({ amount: money("1300", "BRL") }), t({ ...next, amount: money("1210", "BRL") }), t({ ...next, amount: money("1310", "BRL") }));
    for (const txnId of [1, 2]) setSpread(db, { txnId }, "yearly", NOW);
    const asked = () => loadSpreads(db, NOW).map((s) => s.returned?.txnId ?? null);
    expect(asked()).toEqual([3, 4]);
    setSpread(db, { txnId: 3 }, "none", NOW);
    expect(asked()).toEqual([null, 4]);
  });

  it("paid: no mês aberto, valor da conta ainda não visto no extrato é previsão", () => {
    const db = open(t({ date: "2100-06-01", cashDate: "2100-06-10", categoryId: home, amount: money("1500", "BRL") }));
    setManualCell(db, { category: home, month: "2100-06", amount: "1200,00" }, true, NOW);
    setSpread(db, { categoryId: home, month: "2100-06" }, "yearly", NOW);
    setSpread(db, { txnId: 1 }, "yearly", NOW);
    expect(loadSpreads(db, NOW).map((s) => [s.amount, s.paid])).toEqual([["1200", false], ["1500", true]]);
  });

  it("aponta também o da Planilha, mas não um mês que ainda não chegou", () => {
    const db = open();
    for (const month of ["2099-08", "2100-08"]) setManualCell(db, { category: home, month, amount: "600,00" }, true, NOW);
    setSpread(db, { categoryId: home, month: "2099-08" }, "yearly", NOW);
    expect(loadSpreads(db, NOW)[0]!.returned).toBeNull();
    expect(loadSpreads(db, new Date("2100-08-15T15:00:00Z"))[0]!.returned).toMatchObject({ txnId: null, categoryId: home, month: "2100-08" });
  });

  it("compra que sai do app leva a escolha junto", () => {
    const db = open(t());
    setSpread(db, { txnId: 1 }, "yearly", NOW);
    db.exec("DELETE FROM txn");
    expect(loadSpreads(db, NOW)).toEqual([]);
  });
});

it("banco da versão 29 ganha a tabela sem perder nada", () => {
  const path = join(mkdtempSync(join(tmpdir(), "finapp-spread-")), "f.db");
  const old = openStore(path);
  putTransactions(old, [t()]);
  old.exec("DROP TABLE spread; PRAGMA user_version = 29");
  old.close();
  const db = openStore(path);
  expect(loadTransactions(db)).toHaveLength(1);
  setSpread(db, { txnId: 1 }, "yearly", NOW);
  expect(loadSpreads(db, NOW)).toHaveLength(1);
  db.close();
});

it("a fatura não pergunta de um gasto anual que já foi renovado", () => {
  const db = open(t(), t({ date: "2099-11-20", cashDate: "2099-12-10" }));
  for (const txnId of [1, 2]) setSpread(db, { txnId }, "yearly", NOW);
  const lines: InvoiceLine[] = [{ date: "2100-01-20", amount: money("1200", "BRL"), description: "SEGURADORA TESTE", installment: null }];
  expect(importInvoice(db, { fileHash: "r", invoice: { account: "Cartão XP", dueDate: "2100-02-10", lines, ignoredPayments: 0 } }, false, { now: NOW })).toMatchObject({ added: [{ yearly: null }] });
});

it("a fatura nova avisa qual compra parece o gasto anual e só dilui se o usuário pediu", () => {
  const line: InvoiceLine = { date: "2099-12-20", amount: money("1250", "BRL"), description: "SEGURADORA TESTE", installment: null };
  const other: InvoiceLine = { ...line, description: "PADARIA TESTE" };
  const file = { fileHash: "h", invoice: { account: "Cartão XP", dueDate: "2100-01-10", lines: [line, other], ignoredPayments: 0 } };
  for (const spread of [false, true]) {
    const db = open(t());
    setSpread(db, { txnId: 1 }, "yearly", NOW);
    expect(importInvoice(db, file, false, { now: NOW })).toMatchObject({ added: [{ yearly: "2099-01" }, { yearly: null }] });
    importInvoice(db, file, true, { accepted: true, spread, now: NOW });
    expect(loadSpreads(db, NOW).map((s) => s.from)).toEqual(spread ? ["2099-01", "2100-01"] : ["2099-01"]);
  }
});
