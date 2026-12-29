import type { DatabaseSync } from "node:sqlite";
import { money } from "@finapp/core";
import { beforeEach, describe, expect, it } from "vitest";
import { closingList } from "../src/closing.js";
import { importPosition } from "../src/position.js";
import { openStore } from "../src/schema.js";
import { importStatement } from "../src/statement.js";
import { putCell } from "./helpers.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
let db: DatabaseSync;
let n = 0;
beforeEach(() => void (db = openStore(":memory:")));
const batch = () => (db.prepare("INSERT INTO import_batch (source, file_hash, imported_at, parsed_count, inserted_count, conflict_count) VALUES ('teste', ?, '2099-01-01', 0, 0, 0) RETURNING id").get(`h${n++}`) as { id: number }).id;
const invoice = (account: string, due: string) => db.prepare("INSERT INTO invoice (account, due_date, total, import_batch_id) VALUES (?, ?, '1', ?)").run(account, due, batch());
const statement = (from: string, to: string) =>
  importStatement(db, { fileHash: `h${n++}`, statement: { account: "Conta XP", holder: null, from, to, opening: null, lines: [] } }, true);
const list = (month: string) => closingList(db, month).map((i) => [i.kind, i.account, i.missingFrom]);

describe("closingList", () => {
  it("banco vazio não espera nada", () => expect(list("2099-05")).toEqual([]));

  it("fatura: espera a dos cartões com vencimento nos três meses anteriores", () => {
    invoice("Cartão XP", "2099-01-10");
    expect(list("2099-02")).toEqual([["invoice", "Cartão XP", "2099-02-01"]]);
    expect(list("2099-04")).toEqual([["invoice", "Cartão XP", "2099-04-01"]]);
    expect(list("2099-05")).toEqual([]);
    invoice("Cartão XP", "2099-02-10");
    expect(list("2099-02")).toEqual([["invoice", "Cartão XP", null]]);
  });

  it("a fatura do mês seguinte não conta, e janeiro olha o ano anterior", () => {
    invoice("Cartão XP", "2099-02-01");
    expect(list("2099-01")).toEqual([]);
    invoice("Cartão Inter", "2098-12-02");
    expect(list("2099-01")).toEqual([["invoice", "Cartão Inter", "2099-01-01"]]);
  });

  it("extrato: diz a partir de que dia falta; extratos emendados ou sobrepostos cobrem o mês", () => {
    statement("2099-01-01", "2099-01-31");
    expect(list("2099-02")).toEqual([["statement", "Conta XP", "2099-02-01"]]);
    statement("2099-01-20", "2099-02-15");
    expect(list("2099-02")).toEqual([["statement", "Conta XP", "2099-02-16"]]);
    statement("2099-02-10", "2099-02-20");
    statement("2099-02-25", "2099-02-28"); // buraco de 21 a 24
    expect(list("2099-02")).toEqual([["statement", "Conta XP", "2099-02-21"]]);
    statement("2099-02-21", "2099-02-24");
    expect(list("2099-02")).toEqual([["statement", "Conta XP", null]]);
  });

  it("saldo: vale o digitado; conta zerada deixa de ser esperada", () => {
    const id = "investBalance/Investimentos/XP";
    putCell(db, id, 2099, 1, "100", "manual");
    expect(list("2099-02")).toEqual([["balance", "XP", "2099-02-01"]]);
    putCell(db, id, 2099, 2, "0", "manual");
    expect(list("2099-02")).toEqual([["balance", "XP", null]]);
    expect(list("2099-03")).toEqual([]);
  });

  it("posição em dólar sem o câmbio do mês já conta como recebida", () => {
    putCell(db, "investBalance/Investimentos/Global XP", 2099, 1, "100", "manual");
    const holding = { month: "2099-02", asOf: "2099-02-28", name: "Fundo", quantity: null, price: null, value: money("10", "USD") };
    importPosition(db, { fileHash: "p", position: { account: "Global XP", holdings: [holding] } }, true);
    expect(list("2099-02")).toEqual([["balance", "Global XP", null]]);
  });
});
