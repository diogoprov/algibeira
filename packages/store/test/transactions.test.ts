import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type BudgetCell, findCategory, money, type Transaction } from "@finapp/core";
import { describe, expect, it } from "vitest";
import { loadCells } from "../src/budget.js";
import { openStore } from "../src/schema.js";
import { loadGrid, loadTransactions, setTransactionCategory } from "../src/transactions.js";
import { putCells, putTransactions } from "./helpers.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const academia = findCategory("expense", "Academia").id;
const t = (amount: string, description = "Loja", cashDate: string | null = "2099-01-10"): Transaction => ({
  account: "Cartão", date: "2099-01-05", cashDate, amount: money(amount, "BRL"), description, categoryId: academia, installment: null,
});

describe("loadGrid", () => {
  it("a grade soma o cartão na leitura, sem alterar a célula gravada", () => {
    const db = openStore(":memory:");
    const cell: BudgetCell = { year: 2099, month: 1, categoryId: academia, amount: money("1200", "BRL"), provenance: "import", status: "realized" };
    putCells(db, [cell]);
    putTransactions(db, [t("199"), t("5", "pendente", null)]);
    expect(loadGrid(db, new Date("2099-03-01T12:00:00Z"))[0]!.amount.amount.toString()).toBe("1399");
    expect([...loadCells(db).values()][0]!.amount.amount.toString()).toBe("1200");
  });
});

describe("setTransactionCategory", () => {
  const outros = findCategory("expense", "Outros").id;
  const open = () => {
    const db = openStore(":memory:");
    putTransactions(db, [t("10"), t("7", "Outra loja")]);
    return db;
  };

  it("a correção muda a grade, guarda a categoria da fonte", () => {
    const db = open();
    const [first] = loadTransactions(db);
    expect(first!.reviewed).toBe(false);
    setTransactionCategory(db, [first!.id], outros);
    expect(loadTransactions(db)[0]).toMatchObject({ categoryId: outros, reviewed: true });
    expect(db.prepare("SELECT category_id FROM txn WHERE id = ?").get(first!.id)).toEqual({ category_id: academia });
    const grid = Object.fromEntries(loadGrid(db, new Date("2099-03-01T12:00:00Z")).map((c) => [c.categoryId, c.amount.amount.toString()]));
    expect(grid).toEqual({ [outros]: "10", [academia]: "7" });
  });

  it("confirmar a mesma categoria também marca como revisado", () => {
    const db = open();
    setTransactionCategory(db, [1], academia);
    expect(loadTransactions(db)[0]).toMatchObject({ categoryId: academia, reviewed: true });
  });

  it("vários de uma vez, todos ou nenhum; null desfaz e volta a categoria da fonte", () => {
    const db = open();
    setTransactionCategory(db, [1, 2], outros);
    expect(loadTransactions(db).map((x) => x.categoryId)).toEqual([outros, outros]);
    expect(() => setTransactionCategory(db, [1, 99], academia)).toThrow("lançamento");
    expect(loadTransactions(db).map((x) => x.categoryId)).toEqual([outros, outros]);
    setTransactionCategory(db, [1, 2], null);
    expect(loadTransactions(db)).toMatchObject([{ categoryId: academia, reviewed: false }, { categoryId: academia, reviewed: false }]);
  });

  it("estorno em categoria de receita soma na renda; compra não aceita receita", () => {
    const db = openStore(":memory:");
    putTransactions(db, [t("100"), t("-30", "Loja (estorno)")]);
    const income = findCategory("income", "Rendimentos").id;
    setTransactionCategory(db, [2], income);
    const grid = Object.fromEntries(loadGrid(db, new Date("2099-03-01T12:00:00Z")).map((c) => [c.categoryId, c.amount.amount.toString()]));
    expect(grid).toEqual({ [academia]: "100", [income]: "30" });
    expect(() => setTransactionCategory(db, [1, 2], income)).toThrow("Só estorno");
    expect(loadTransactions(db)[0]).toMatchObject({ categoryId: academia, reviewed: false });
  });

  it("recusa categoria que não é de despesa e lançamento inexistente", () => {
    const db = open();
    expect(() => setTransactionCategory(db, [1], findCategory("income", "Salário").id)).toThrow("categoria");
    expect(() => setTransactionCategory(db, [1], "nada")).toThrow("categoria");
    expect(() => setTransactionCategory(db, [99], outros)).toThrow("lançamento");
  });

  it("banco v5 ganha a coluna sem perder lançamentos", () => {
    const path = join(mkdtempSync(join(tmpdir(), "finapp-")), "v5.db");
    const old = openStore(path);
    putTransactions(old, [t("10")]);
    old.exec("ALTER TABLE txn DROP COLUMN user_category_id; PRAGMA user_version = 5");
    old.close();
    const db = openStore(path);
    expect(loadTransactions(db)).toMatchObject([{ ...t("10"), reviewed: false }]);
    db.close();
  });
});
