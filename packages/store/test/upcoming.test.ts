import { expect, it } from "vitest";
import { findCategory, money, type Statement } from "@finapp/core";
import { openStore } from "../src/schema.js";
import { importStatement } from "../src/statement.js";
import { loadUpcoming, saveDueDay, saveTypedBalance } from "../src/upcoming.js";
import { putTransactions } from "./helpers.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const energia = findCategory("expense", "Energia").id;
const st = (fileHash: string, from: string, to: string, lines: Statement["lines"] = []) => ({ fileHash, statement: { account: "Conta XP", holder: "Fulano de Tal", from, to, opening: money("100", "BRL"), lines } });
const buy = (cashDate: string, amount: string) => ({ account: "Cartão XP", date: "2099-01-02", cashDate, amount: money(amount, "BRL"), description: `Loja ${amount}`, categoryId: energia, installment: null });

it("saldo: o do último extrato, até um digitado mais novo; extrato posterior volta a valer", () => {
  const db = openStore(":memory:");
  importStatement(db, st("a", "2099-01-01", "2099-01-20", [{ date: "2099-01-05", description: "Taxa", amount: money("-20", "BRL") }]), true);
  expect(loadUpcoming(db, "2099-01-25").balances).toEqual([{ account: "Conta XP", asOf: "2099-01-20", amount: "80", typed: false }]);
  saveTypedBalance(db, { account: "Conta XP", amount: "-55.5" }, "2099-01-25");
  expect(loadUpcoming(db, "2099-01-25").balances).toEqual([{ account: "Conta XP", asOf: "2099-01-25", amount: "-55.5", typed: true }]);
  importStatement(db, st("b", "2099-02-01", "2099-02-10"), true);
  expect(loadUpcoming(db, "2099-02-11").balances).toMatchObject([{ asOf: "2099-02-10", amount: "100", typed: false }]);
  saveTypedBalance(db, { account: "Conta XP", amount: "1" }, "2099-02-11");
  saveTypedBalance(db, { account: "Conta XP", amount: null }, "2099-02-11");
  expect(loadUpcoming(db, "2099-02-11").balances).toMatchObject([{ typed: false }]);
  expect(() => saveTypedBalance(db, { account: "Conta X", amount: "1" }, "2099-02-11")).toThrow("conta");
  expect(() => saveTypedBalance(db, { account: "Conta XP", amount: "1,0" }, "2099-02-11")).toThrow("1.234,00");
});

it("faturas em aberto, e a que venceu depois do saldo", () => {
  const db = openStore(":memory:");
  putTransactions(db, [buy("2099-01-15", "5"), buy("2099-01-22", "7"), buy("2099-02-10", "9")]);
  importStatement(db, st("a", "2099-01-01", "2099-01-20"), true);
  expect(loadUpcoming(db, "2099-01-25").invoices).toEqual([
    { account: "Conta XP", name: "Fatura XP", dueDate: "2099-01-22", amount: "7" },
    { account: "Conta XP", name: "Fatura XP", dueDate: "2099-02-10", amount: "9" },
  ]);
  saveTypedBalance(db, { account: "Conta XP", amount: "50" }, "2099-01-25"); // o saldo de hoje já saiu dela
  expect(loadUpcoming(db, "2099-01-25").invoices.map((i) => i.dueDate)).toEqual(["2099-02-10"]);
});

it("dia e conta da categoria: grava, troca, apaga e recusa o que não existe", () => {
  const db = openStore(":memory:");
  importStatement(db, st("a", "2099-01-01", "2099-01-20"), true);
  saveDueDay(db, { categoryId: energia, day: 10, account: null });
  saveDueDay(db, { categoryId: energia, day: 31, account: "Conta XP" });
  expect(loadUpcoming(db, "2099-01-25").due).toEqual([{ categoryId: energia, day: 31, account: "Conta XP" }]);
  saveDueDay(db, { categoryId: energia, day: null, account: null });
  expect(loadUpcoming(db, "2099-01-25").due).toEqual([]);
  for (const bad of [{ categoryId: "x" }, { day: 0 }, { day: 32 }, { day: 1.5 }, { day: "3" }, { account: "Conta X" }]) {
    expect(() => saveDueDay(db, { categoryId: energia, day: 5, account: null, ...bad })).toThrow();
  }
});
