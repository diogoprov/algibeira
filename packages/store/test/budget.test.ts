import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { findCategory, money, type BudgetCell } from "@finapp/core";
import { describe, expect, it } from "vitest";
import { loadCells } from "../src/budget.js";
import { openStore } from "../src/schema.js";
import { putCells } from "./helpers.js";

// ⚠️ VALORES FICTÍCIOS (ano 2099): testam gravação, dedupe e conflito.
const energia = findCategory("expense", "Energia").id;
const cell = (amount: string, month = 1, status: BudgetCell["status"] = "realized"): BudgetCell => ({
  year: 2099, month, categoryId: energia, amount: money(amount, "BRL"), provenance: "import", status,
});

describe("budget_cell", () => {
  it("preserva o decimal exato", () => {
    const db = openStore(":memory:");
    putCells(db, [cell("1234.5678")]);
    expect([...loadCells(db).values()][0]!.amount.amount.toString()).toBe("1234.5678");
  });

  it("cria a pasta do banco quando ela não existe (primeira vez num computador)", () => {
    const path = join(mkdtempSync(join(tmpdir(), "fin-store-")), "FinApp", "finapp.db");
    openStore(path).close();
    expect(existsSync(path)).toBe(true);
    // Os bytes 24 a 27 do arquivo contam as gravações. Uma por tabela levava segundos no Windows.
    expect(readFileSync(path).readUInt32BE(24)).toBeLessThanOrEqual(2);
  });

  it("migra banco do M1: adiciona status e marca o Orçamento Vivo como projetado", () => {
    // Banco no formato do M1 (sem status), criado à mão num arquivo temporário.
    const path = join(mkdtempSync(join(tmpdir(), "fin-store-")), "m1.db");
    const old = new DatabaseSync(path);
    old.exec(`
      CREATE TABLE import_batch (id INTEGER PRIMARY KEY, source TEXT NOT NULL, file_hash TEXT NOT NULL UNIQUE,
        imported_at TEXT NOT NULL, parsed_count INTEGER NOT NULL, inserted_count INTEGER NOT NULL,
        conflict_count INTEGER NOT NULL) STRICT;
      CREATE TABLE budget_cell (year INTEGER NOT NULL, month INTEGER NOT NULL, category_id TEXT NOT NULL,
        amount TEXT NOT NULL, currency TEXT NOT NULL, provenance TEXT NOT NULL, import_batch_id INTEGER,
        PRIMARY KEY (year, month, category_id)) STRICT;
      INSERT INTO import_batch VALUES (1, 'planilha Cerbasi', 'x', 't', 1, 1, 0), (2, 'Orçamento Vivo', 'y', 't', 1, 1, 0);
      INSERT INTO budget_cell VALUES (2099, 1, '${energia}', '1', 'BRL', 'import', 1),
                                     (2099, 2, '${energia}', '2', 'BRL', 'import', 2);
    `);
    old.close();

    const db = openStore(path);
    expect([...loadCells(db).values()].map((c) => [c.month, c.status]).sort()).toEqual([
      [1, "realized"],
      [2, "projected"],
    ]);
    expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 30 });
    db.close();
    // Reabrir não roda a migração de novo.
    expect(() => openStore(path).close()).not.toThrow();
  });
});
