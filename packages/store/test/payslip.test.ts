import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Decimal } from "decimal.js";
import { expect, it } from "vitest";
import type { PayRecord } from "@finapp/core";
import { importPay, loadImportedPayers, parsePaySlip } from "../src/payslip.js";
import { importPosition } from "../src/position.js";
import { openStore } from "../src/schema.js";
import { loadGrid } from "../src/transactions.js";
import { at, payslipPdf, pdf } from "./pdf.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const d = (v: string) => new Decimal(v);
const slip = (fileHash: string, more: Partial<PayRecord> = {}) => ({ fileHash, record: {
  payer: "Empresa Exemplo", period: "2099-11", income: d("1000"), repaid: d("0"), social: d("100"), withheld: d("50"), fund: d("20"), sponsor: null, healthBack: null, onceIncome: d("200"), onceRepaid: d("0"), outside: d("30"), ...more,
} });

it("lê o PDF; outro PDF não é holerite", async () => {
  expect((await parsePaySlip(payslipPdf("23/12/2099")))!.record).toMatchObject({ payer: "EMPRESA EXEMPLO LTDA", period: "2099-12" });
  expect(await parsePaySlip(pdf(at(20, 100, "Fatura")))).toBeNull();
  expect(await parsePaySlip(Buffer.from("a;b"))).toBeNull();
});

it("holerite: só grava depois de confirmar, não repete e não muda o orçamento", () => {
  const db = openStore(":memory:");
  expect(importPay(db, slip("a"), false)).toMatchObject({ status: "preview", payer: "Empresa Exemplo", period: "2099-11", income: "1000.00", repaid: "0.00", healthBack: null, outside: "30.00", replaces: false, yearly: false });
  expect(loadImportedPayers(db, 2099)).toEqual([]);
  expect(importPay(db, slip("a"), true).status).toBe("imported");
  expect(importPay(db, slip("a"), true)).toEqual({ status: "duplicate" });
  expect(loadImportedPayers(db, 2099)).toMatchObject([{ name: "Empresa Exemplo", income: "1800.00", known: [11], repeated: [12], sponsor: null }]); // dezembro sem as férias
  expect(loadGrid(db)).toEqual([]);
});

it("outro holerite do mesmo mês troca o anterior, com aviso; o informe do ano vale no lugar deles", () => {
  const db = openStore(":memory:");
  importPay(db, slip("a"), true);
  expect(importPay(db, slip("b", { income: d("1100") }), false)).toMatchObject({ replaces: true });
  importPay(db, slip("b", { income: d("1100") }), true);
  expect(loadImportedPayers(db, 2099)[0]!.income).toBe("2000.00");
  importPay(db, slip("c", { period: "2099", income: d("9000"), repaid: null, sponsor: d("15") }), true);
  expect(loadImportedPayers(db, 2099)).toMatchObject([{ income: "9000.00", repaid: null, sponsor: "15.00", yearly: true }]);
  expect(importPay(db, slip("d", { period: "2099-10" }), false)).toMatchObject({ yearly: true, replaces: false });
});

it("a parte do governo entra com o extrato do fundo, e um extrato novo atualiza", () => {
  const db = openStore(":memory:");
  importPay(db, slip("a"), true);
  const holding = { month: "2099-12", asOf: "2099-12-10", name: "Cotas", quantity: d("1"), price: d("1"), value: { amount: d("1"), currency: "BRL" as const } };
  const statement = (fileHash: string, amount: string) => ({ fileHash, position: { account: "FUNPRESP", holdings: [holding], sponsors: [{ month: "2099-11", amount: d(amount) }] } });
  importPosition(db, statement("x", "20"), true);
  expect(loadImportedPayers(db, 2099)[0]!.sponsor).toBe("40.00");
  expect(importPosition(db, statement("x", "20"), true)).toEqual({ status: "duplicate" });
  // Banco de antes: o extrato já estava gravado, sem a parte do governo. Ele volta a entrar, sem mexer no saldo.
  db.exec("DELETE FROM sponsor_part; UPDATE holding SET value = '7'");
  expect(importPosition(db, statement("x", "20"), false)).toMatchObject({ status: "preview", onlySponsors: true, changed: 0 });
  importPosition(db, statement("x", "20"), true);
  expect(loadImportedPayers(db, 2099)[0]!.sponsor).toBe("40.00");
  expect(db.prepare("SELECT value FROM holding").all().map((r) => r.value)).toEqual(["7"]);
  importPosition(db, statement("y", "15"), true);
  expect(loadImportedPayers(db, 2099)[0]!.sponsor).toBe("30.00");
});

// Golden: holerites e informe reais em FINAPP_AMOSTRAS; o que cada um deve dar está em esperado.json.
const samples = process.env.FINAPP_AMOSTRAS;
const expected = samples ? ((JSON.parse(readFileSync(join(samples, "esperado.json"), "utf8")) as { payslips?: [file: string, period: string, income: string, social: string, withheld: string][] }).payslips ?? []) : [];
it.skipIf(expected.length === 0)("holerites e informe reais", async () => {
  for (const [file, period, income, social, withheld] of expected) {
    const { record: r } = (await parsePaySlip(readFileSync(join(samples!, file))))!;
    expect([r.period, r.income.toFixed(2), r.social.toFixed(2), r.withheld.toFixed(2)]).toEqual([period, income, social, withheld]);
  }
});
