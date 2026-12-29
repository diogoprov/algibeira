import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import { type Holding, money } from "@finapp/core";
import { putCell } from "./helpers.js";
import { importPosition, loadPositions, loadReturns, parsePositionFile, setAccountReturns } from "../src/position.js";
import { openStore } from "../src/schema.js";
import { loadGrid } from "../src/transactions.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const h = (month: string, asOf: string, price: string): Holding => ({
  month, asOf, name: "Cotas", quantity: new Decimal(10), price: new Decimal(price), value: money(new Decimal(price).times(10), "BRL"),
});
const file = (fileHash: string, holdings: Holding[]) => ({ fileHash, position: { account: "FUNPRESP", holdings } });
const first = file("a", [h("2098-12", "2099-01-05", "2"), h("2099-01", "2099-02-03", "2.2"), h("2099-02", "2099-02-16", "2.5")]);
const id = "investBalance/Investimentos/FUNPRESP";
const grid = (db: ReturnType<typeof openStore>) =>
  loadGrid(db).filter((c) => c.categoryId === id && c.year === 2099).map((c) => [c.month, c.amount.amount.toString(), c.status]);

describe("posição de investimentos", () => {
  it("vira o saldo do mês na grade e vence o valor importado, sem apagá-lo", () => {
    const db = openStore(":memory:");
    putCell(db, id, 2099, 1, "21", "import");
    expect(importPosition(db, first, false)).toMatchObject({ status: "preview", changed: 3, unchanged: 0 });
    expect(grid(db)).toEqual([[1, "21", "realized"]]);
    importPosition(db, first, true);
    expect(grid(db)).toEqual([[1, "22", "realized"], [2, "25", "realized"]]);
    expect(db.prepare("SELECT amount FROM budget_cell").get()).toEqual({ amount: "21" });
    expect(importPosition(db, first, true)).toEqual({ status: "duplicate" });
  });

  it("valor digitado pelo usuário continua valendo", () => {
    const db = openStore(":memory:");
    putCell(db, id, 2099, 1, "99", "manual");
    importPosition(db, first, true);
    expect(grid(db)[0]).toEqual([1, "99", "realized"]);
  });

  it("extrato mais novo atualiza o mês em curso", () => {
    const db = openStore(":memory:");
    importPosition(db, first, true);
    expect(importPosition(db, file("b", [h("2099-01", "2099-02-03", "2.2"), h("2099-02", "2099-03-02", "2.6")]), true)).toMatchObject({ changed: 1, unchanged: 1 });
    expect(grid(db)[1]).toEqual([2, "26", "realized"]);
  });

  it("rentabilidade pela cota, contra o CDI dos mesmos dias; sem CDI do período todo, sem comparação", () => {
    const db = openStore(":memory:");
    importPosition(db, first, true);
    const base = { account: "FUNPRESP", goal: null, locked: false, byShare: true, from: "2099-01-05", to: "2099-02-16", percent: "25.00", months: [{ month: "2099-01", percent: "10.00" }, { month: "2099-02", percent: "25.00" }] };
    expect(loadReturns(db, 2099)).toEqual([{ ...base, cdi: null, ofCdi: null }]);
    const day = db.prepare("INSERT INTO cdi_day (day, value) VALUES (?, ?)");
    day.run("2099-01-02", "50");
    day.run("2099-01-05", "10");
    expect(loadReturns(db, 2099)[0]!.cdi).toBeNull();
    day.run("2099-02-16", "50"); // rende do dia 16 em diante: fora
    expect(loadReturns(db, 2099)).toEqual([{ ...base, cdi: "10.00", ofCdi: "250" }]);
  });
});

describe("rentabilidade informada pela instituição", () => {
  const now = new Date("2099-05-10T12:00:00Z");
  const set = (db: ReturnType<typeof openStore>, months: Record<string, string>, commit = true) =>
    setAccountReturns(db, "XP", Object.entries(months).map(([month, percent]) => ({ month, percent })), commit, now);

  it("acumula de janeiro até a primeira lacuna, contra o CDI dos mesmos meses", () => {
    const db = openStore(":memory:");
    set(db, { "2099-01": "10,00" }, false);
    expect(loadReturns(db, 2099)).toEqual([]);
    set(db, { "2099-01": "10,00", "2099-02": "-5,00", "2099-04": "50,00" });
    const base = { account: "XP", goal: null, locked: false, byShare: false, from: "2099-01-01", to: "2099-02-28", percent: "4.50", months: [{ month: "2099-01", percent: "10.00" }, { month: "2099-02", percent: "4.50" }] };
    expect(loadReturns(db, 2099)).toEqual([{ ...base, cdi: null, ofCdi: null }]);
    const rate = db.prepare("INSERT INTO rate (series, month, value) VALUES ('cdi', ?, ?)");
    rate.run("2099-01", "1");
    expect(loadReturns(db, 2099)[0]!.cdi).toBeNull();
    rate.run("2099-02", "2");
    expect(loadReturns(db, 2099)).toEqual([{ ...base, cdi: "3.02", ofCdi: "149" }]);
  });

  it("sem janeiro, não há resultado do ano", () => {
    const db = openStore(":memory:");
    set(db, { "2099-02": "1,00" });
    expect(loadReturns(db, 2099)).toEqual([]);
  });

  it("recusa mês aberto, conta desconhecida e formato errado", () => {
    const db = openStore(":memory:");
    expect(() => set(db, { "2099-05": "1,00" })).toThrow("não fechou");
    expect(() => set(db, { "2099-01": "1.00" })).toThrow("formato");
    expect(() => setAccountReturns(db, "Outra", [], true)).toThrow("desconhecida");
  });
});

describe("posição em dólar", () => {
  const usd = (name: string, value: string): Holding => ({
    month: "2099-03", asOf: "2099-03-31", name, quantity: new Decimal(1), price: new Decimal(value), value: money(value, "USD"),
  });
  const globalXp = { fileHash: "g", position: { account: "Global XP", holdings: [usd("Caixa", "25"), usd("AAA", "75.01")] } };
  const balance = (db: ReturnType<typeof openStore>) =>
    loadGrid(db).filter((c) => c.categoryId === "investBalance/Investimentos/Global XP").map((c) => [c.month, c.amount.amount.toString(), c.amount.currency]);

  it("só entra no saldo com o dólar do mês, e nunca soma dólar como real", () => {
    const db = openStore(":memory:");
    expect(importPosition(db, globalXp, true)).toMatchObject({ balance: "100.01", currency: "USD" });
    expect(balance(db)).toEqual([]);
    expect(loadPositions(db)).toMatchObject([{ total: "100.01", brl: null }]);
    const rate = db.prepare("INSERT INTO rate (series, month, value) VALUES (?, '2099-03', ?)");
    rate.run("cdi", "1");
    rate.run("usd", "5.5");
    expect(balance(db)).toEqual([[3, "550.06", "BRL"]]);
    expect(loadPositions(db)).toEqual([{
      account: "Global XP", asOf: "2099-03-31", currency: "USD", total: "100.01", brl: "550.06",
      assets: [
        { name: "AAA", quantity: "1", price: "75.01", value: "75.01", percent: "75.0" },
        { name: "Caixa", quantity: "1", price: "25", value: "25", percent: "25.0" },
      ],
    }]);
  });

  it("banco da v11 aceita ativo sem quantidade e preço, sem perder o que já havia", () => {
    const path = join(mkdtempSync(join(tmpdir(), "finapp-")), "t.db");
    const old = openStore(path);
    importPosition(old, first, true);
    old.exec(`
      CREATE TABLE h AS SELECT * FROM holding;
      DROP TABLE holding;
      CREATE TABLE holding (account TEXT NOT NULL, month TEXT NOT NULL, as_of TEXT NOT NULL, name TEXT NOT NULL,
        quantity TEXT NOT NULL, price TEXT NOT NULL, value TEXT NOT NULL,
        import_batch_id INTEGER NOT NULL REFERENCES import_batch(id), currency TEXT NOT NULL DEFAULT 'BRL',
        PRIMARY KEY (account, month, name)) STRICT;
      INSERT INTO holding SELECT account, month, as_of, name, quantity, price, value, import_batch_id, currency FROM h;
      DROP TABLE h;
      PRAGMA user_version = 11`);
    old.close();
    const db = openStore(path);
    expect(db.prepare("SELECT count(*) AS n FROM holding").get()).toEqual({ n: 3 });
    const fund: Holding = { month: "2099-03", asOf: "2099-03-31", name: "Fundo", quantity: null, price: null, value: money("7", "BRL") };
    importPosition(db, { fileHash: "x", position: { account: "XP", holdings: [fund] } }, true);
    expect(loadPositions(db)[1]).toMatchObject({ account: "XP", total: "7", assets: [{ name: "Fundo", quantity: null, price: null, value: "7" }] });
    db.close();
  });

  it("banco da v10 ganha a coluna, com o que já havia em reais", () => {
    const path = join(mkdtempSync(join(tmpdir(), "finapp-")), "t.db");
    const old = openStore(path);
    importPosition(old, first, true);
    old.exec("ALTER TABLE holding DROP COLUMN currency; PRAGMA user_version = 10");
    old.close();
    const db = openStore(path);
    expect(loadPositions(db)).toMatchObject([{ account: "FUNPRESP", currency: "BRL", total: "25", brl: "25" }]);
    db.close();
  });
});

// Golden (dado real, fora do git): FINAPP_FUNPRESP = extrato detalhado em PDF.
it.skipIf(!process.env.FINAPP_FUNPRESP)("extrato real da FUNPRESP: totais fecham", async () => {
  const f = await parsePositionFile(readFileSync(process.env.FINAPP_FUNPRESP!));
  expect(f!.position.holdings.length).toBeGreaterThan(12);
});

// Golden: extratos da Global XP em FINAPP_AMOSTRAS (extrato-global-xp-AAAA-MM.pdf). Cada um fecha com
// o próprio total; o mês do nome é o do extrato.
const samples = process.env.FINAPP_AMOSTRAS;
const globals = samples ? readdirSync(samples).filter((f) => /^extrato-global-xp-\d{4}-\d{2}\.pdf$/.test(f)) : [];
it.skipIf(globals.length === 0)("extratos reais da Global XP: ativos e caixa fecham", async () => {
  for (const name of globals) {
    const f = await parsePositionFile(readFileSync(join(samples!, name)));
    expect(new Set(f!.position.holdings.map((x) => x.month))).toEqual(new Set([name.slice(18, 25)]));
  }
});

// Golden: posição detalhada da XP em FINAPP_AMOSTRAS (posicao-detalhada-xp-AAAA-MM-DD.xlsx).
const xpFiles = samples ? readdirSync(samples).filter((f) => /^posicao-detalhada-xp-.*\.xlsx$/.test(f)) : [];
it.skipIf(xpFiles.length === 0)("posição real da XP: classes e total investido fecham", async () => {
  for (const name of xpFiles) {
    const f = await parsePositionFile(readFileSync(join(samples!, name)));
    expect(f!.position.holdings.length).toBeGreaterThan(20);
    expect(f!.position.holdings[0]!.asOf).toBe(name.slice(21, 31));
  }
});
