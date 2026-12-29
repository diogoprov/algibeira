import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CATEGORIES, categoryFromId, findCategory, money } from "@finapp/core";
import { describe, expect, it } from "vitest";
import { addAccount, addCategory, loadCategories, updateAccount, updateCategory } from "../src/categories.js";
import { setManualCell } from "../src/manual.js";
import { importPosition, loadReturns, setAccountReturns } from "../src/position.js";
import { openStore } from "../src/schema.js";
import { loadGrid } from "../src/transactions.js";
import { putCells } from "./helpers.js";

// ⚠️ VALORES FICTÍCIOS (ano 2099).
const food = findCategory("expense", "Supermercado");
const names = (db: DatabaseSync) => loadCategories(db).map((c) => c.name);

describe("lista inicial", () => {
  it("banco novo recebe a lista neutra", () => {
    const db = openStore(":memory:");
    expect(loadCategories(db)).toEqual(CATEGORIES);
  });

  it("banco sem lista recebe a neutra uma vez só, e categoria antiga em uso continua com o nome", () => {
    const dir = mkdtempSync(join(tmpdir(), "finapp-"));
    try {
      const path = join(dir, "velho.db");
      const old = openStore(path);
      const id = "income/Receita Fixa/Contrato Antigo";
      putCells(old, [{ year: 2099, month: 1, categoryId: id, amount: money("5", "BRL"), provenance: "import", status: "realized" }]);
      old.exec("DROP TABLE category; PRAGMA user_version = 17");
      old.close();
      const db = openStore(path);
      expect(loadCategories(db).slice(0, -1)).toEqual(CATEGORIES);
      expect(loadCategories(db).at(-1)).toMatchObject({ id, kind: "income", group: "Receita Fixa", name: "Contrato Antigo" });
      updateCategory(db, food.id, { group: "Casa", name: "Mercado", hidden: false });
      db.close();
      const again = openStore(path);
      expect(loadCategories(again)).toHaveLength(CATEGORIES.length + 1);
      expect(names(again)).toContain("Mercado");
      again.close();
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("categoria usada por uma planilha importada entra na lista, para o valor não sumir", () => {
    const db = openStore(":memory:");
    const c = categoryFromId("income/Receita Fixa/Bolsa")!;
    putCells(db, [{ year: 2099, month: 1, categoryId: c.id, amount: money("9", "BRL"), provenance: "import", status: "realized" }]);
    expect(loadCategories(db).at(-1)).toEqual(c);
    updateCategory(db, c.id, { group: c.group, name: "Meu salário", hidden: false });
    expect(loadCategories(db).filter((x) => x.id === c.id).map((x) => x.name)).toEqual(["Meu salário"]);
  });
});

describe("editar", () => {
  it("renomear, trocar de grupo e esconder não mudam nenhum valor", () => {
    const db = openStore(":memory:");
    setManualCell(db, { category: "Supermercado", month: "2099-05", amount: "10,00" }, true);
    const before = loadGrid(db);
    updateCategory(db, food.id, { group: "  Casa ", name: "Mercado  do mês", hidden: true });
    expect(loadGrid(db)).toEqual(before);
    expect(loadCategories(db).find((c) => c.id === food.id)).toMatchObject({ group: "Casa", name: "Mercado do mês", hidden: true });
    expect(setManualCell(db, { category: "Mercado do mês", month: "2099-05", amount: "1" }, false).cell.categoryId).toBe(food.id);
  });

  it("criar: id próprio, aceita valor, e o nome não repete no mesmo tipo", () => {
    const db = openStore(":memory:");
    const pet = addCategory(db, { kind: "expense", group: "Casa", name: "Cachorro" });
    expect(pet.id).toMatch(/^expense\/custom\//);
    expect(setManualCell(db, { category: "Cachorro", month: "2099-05", amount: "1" }, true).cell.categoryId).toBe(pet.id);
    expect(() => addCategory(db, { kind: "expense", group: "X", name: " cachorro" })).toThrow("Já existe");
    expect(() => updateCategory(db, food.id, { group: "X", name: "CACHORRO", hidden: false })).toThrow("Já existe");
    expect(addCategory(db, { kind: "income", group: "X", name: "Cachorro" }).kind).toBe("income");
  });

  it("recusa vazio, texto longo, conta de investimento e esconder o que o app precisa", () => {
    const db = openStore(":memory:");
    const edit = (id: string, over = {}) => () => updateCategory(db, id, { group: "G", name: "N", hidden: false, ...over });
    expect(edit(food.id, { name: " " })).toThrow("nome");
    expect(edit(food.id, { group: "" })).toThrow("grupo");
    expect(edit(food.id, { name: "a".repeat(61) })).toThrow("60");
    expect(edit("expense/nada")).toThrow("não pode");
    expect(edit(findCategory("investBalance", "XP").id)).toThrow("não pode");
    expect(edit(findCategory("expense", "Outros").id, { hidden: true })).toThrow("não esconder");
    expect(() => addCategory(db, { kind: "investBalance", group: "G", name: "N" })).toThrow("receita ou despesa");
  });
});

describe("regras", () => {
  const rulesOf = (db: DatabaseSync, id: string) => {
    const { fixed, cuttable, tax } = loadCategories(db).find((c) => c.id === id)!;
    return { fixed, cuttable, tax };
  };

  it("banco v22 recebe as regras que o código usava pelo nome original, e não mexe no resto", () => {
    const dir = mkdtempSync(join(tmpdir(), "finapp-"));
    try {
      const path = join(dir, "v22.db");
      const old = openStore(path);
      const dentist = findCategory("expense", "Dentista");
      const own = addCategory(old, { kind: "expense", group: "Variáveis", name: "Taxas" });
      updateCategory(old, dentist.id, { group: "Saúde", name: "Doutora", hidden: true });
      const before = loadCategories(old);
      old.exec("ALTER TABLE category DROP COLUMN fixed; ALTER TABLE category DROP COLUMN cuttable; ALTER TABLE category DROP COLUMN tax; PRAGMA user_version = 22");
      old.close();
      const db = openStore(path);
      expect(loadCategories(db)).toEqual(before);
      expect(rulesOf(db, dentist.id)).toEqual({ fixed: true, cuttable: false, tax: "health" });
      expect(rulesOf(db, own.id)).toEqual({ fixed: false, cuttable: true, tax: null });
      expect(rulesOf(db, findCategory("expense", "Entrada do carro").id)).toEqual({ fixed: false, cuttable: true, tax: "car" });
      expect(rulesOf(db, findCategory("income", "Salário").id)).toEqual({ fixed: false, cuttable: false, tax: "salary" });
      db.close();
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it("a escolha fica gravada; renomear ou trocar de grupo não a muda", () => {
    const db = openStore(":memory:");
    updateCategory(db, food.id, { group: "Habitação", name: "Supermercado", hidden: false, rules: { fixed: false, cuttable: false, tax: "health" } });
    updateCategory(db, food.id, { group: "Casa", name: "Mercado", hidden: false });
    expect(rulesOf(db, food.id)).toEqual({ fixed: false, cuttable: false, tax: "health" });
  });

  it("cada tipo aceita só os seus usos no IR; receita não tem custo fixo nem corte", () => {
    const db = openStore(":memory:");
    const rules = { fixed: true, cuttable: true, tax: "health" as const };
    expect(() => addCategory(db, { kind: "income", group: "G", name: "N", rules })).toThrow("uso no IR");
    const c = addCategory(db, { kind: "income", group: "G", name: "N", rules: { ...rules, tax: null } });
    expect(rulesOf(db, c.id)).toEqual({ fixed: false, cuttable: false, tax: null });
  });
});

describe("contas de investimento", () => {
  const accounts = (db: DatabaseSync) => loadCategories(db).filter((c) => c.kind.startsWith("invest")).map((c) => `${c.kind} ${c.name}${c.hidden ? " (escondida)" : ""}`);
  const balance = (name: string) => `investBalance/Investimentos/${name}`;

  it("banco novo começa sem conta; criar faz saldo e aplicação, e o saldo aceita valor", () => {
    const db = openStore(":memory:");
    expect(accounts(db)).toEqual([]);
    addAccount(db, " Banco  Azul ");
    expect(accounts(db)).toEqual(["investBalance Banco Azul", "investContribution Banco Azul"]);
    expect(setManualCell(db, { category: balance("Banco Azul"), month: "2098-12", amount: "10,00" }, true, new Date("2099-01-10T12:00:00Z")).cell.status).toBe("realized");
    expect(() => addAccount(db, "banco azul")).toThrow("Já existe");
    expect(() => addAccount(db, " ")).toThrow("nome");
  });

  it("nome de extrato conhecido usa a mesma identificação da importação", () => {
    const db = openStore(":memory:");
    addAccount(db, "xp");
    expect(accounts(db)).toEqual(["investBalance XP", "investContribution XP"]);
    expect(loadCategories(db).find((c) => c.name === "XP")!.id).toBe(findCategory("investBalance", "XP").id);
    expect(() => updateAccount(db, balance("XP"), { name: "Corretora", hidden: false })).toThrow("extrato");
    updateAccount(db, balance("XP"), { name: "XP", hidden: true });
    expect(accounts(db)).toEqual(["investBalance XP (escondida)", "investContribution XP (escondida)"]);
  });

  it("posição importada traz a conta para a lista", () => {
    const db = openStore(":memory:");
    const holdings = [{ month: "2099-01", asOf: "2099-01-31", name: "Fundo", quantity: null, price: null, value: money("5", "BRL") }];
    importPosition(db, { fileHash: "x", position: { account: "XP", holdings } }, true);
    expect(accounts(db)).toEqual(["investBalance XP", "investContribution XP"]);
  });

  it("renomear leva a rentabilidade junto e não muda o saldo", () => {
    const db = openStore(":memory:");
    addAccount(db, "Azul");
    const now = new Date("2099-03-10T12:00:00Z");
    setManualCell(db, { category: balance("Azul"), month: "2099-01", amount: "10,00" }, true, now);
    setAccountReturns(db, "Azul", [{ month: "2099-01", percent: "1,00" }], true, now);
    const before = loadGrid(db);
    updateAccount(db, balance("Azul"), { name: "Verde", hidden: false });
    expect(accounts(db)).toEqual(["investBalance Verde", "investContribution Verde"]);
    expect(loadGrid(db)).toEqual(before);
    expect(loadReturns(db, 2099).map((r) => r.account)).toEqual(["Verde"]);
    expect(() => setAccountReturns(db, "Azul", [], true, now)).toThrow("desconhecida");
    expect(() => addAccount(db, "Azul")).toThrow("Já existe");
    addAccount(db, "Rosa");
    expect(() => updateAccount(db, balance("Rosa"), { name: "verde", hidden: false })).toThrow("Já existe");
    expect(() => updateAccount(db, food.id, { name: "X", hidden: false })).toThrow("não existe");
  });

  it("regras: meta por ano e resgate; renomear as mantém e chegam à rentabilidade", () => {
    const db = openStore(":memory:");
    addAccount(db, "Azul", { locked: true, goals: { 2099: "4,5", 2100: " " } });
    const id = balance("Azul");
    const account = () => loadCategories(db).find((c) => c.id === id)!;
    expect(account()).toMatchObject({ locked: true, goals: { 2099: "4.5" } });
    updateAccount(db, id, { name: "Verde", hidden: false });
    setAccountReturns(db, "Verde", [{ month: "2099-01", percent: "1,00" }], true, new Date("2099-03-10T12:00:00Z"));
    expect(loadReturns(db, 2099)[0]).toMatchObject({ account: "Verde", goal: "4.5", locked: true, byShare: false });
    expect(() => updateAccount(db, id, { name: "Rosa", hidden: false, rules: { locked: false, goals: { 2099: "x" } } })).toThrow("4,50");
    expect(account()).toMatchObject({ name: "Verde", locked: true }); // erro não grava nada
    updateAccount(db, id, { name: "Verde", hidden: false, rules: { locked: false, goals: {} } });
    expect(account().goals).toBeUndefined();
  });

  it("conta que só tinha aplicação ganha o saldo", () => {
    const db = openStore(":memory:");
    db.exec("INSERT INTO category (id, kind, group_name, name, hidden, origin) VALUES ('investContribution/Investimentos/Verde Invest', 'investContribution', 'Investimentos', 'Verde Invest', 0, 'app')");
    addAccount(db, "Verde Invest");
    expect(accounts(db).sort()).toEqual(["investBalance Verde Invest", "investContribution Verde Invest"]);
  });
});
