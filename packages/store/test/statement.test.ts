import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { findCategory, money, type Statement } from "@finapp/core";
import { describe, expect, it } from "vitest";
import { addAccount } from "../src/categories.js";
import { openStore } from "../src/schema.js";
import { accountBalances, importStatement, loadReconciliation, openInvoices, parseStatementFile, setLineDecision } from "../src/statement.js";
import { loadGrid } from "../src/transactions.js";
import { putTransactions } from "./helpers.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const energia = findCategory("expense", "Energia").id;
const rendimentos = findCategory("income", "Rendimentos").id;
const l = (date: string, description: string, amount: string) => ({ date, description, amount: money(amount, "BRL") });
const st = (fileHash: string, lines: Statement["lines"], from = "2099-01-01", to = "2099-01-31") => ({
  fileHash, statement: { account: "Conta XP", holder: "Fulano de Tal", from, to, opening: money("100", "BRL"), lines },
});
const grid = (db: ReturnType<typeof openStore>) => loadGrid(db).map((c) => [c.month, c.categoryId, c.amount.amount.toString()]);

describe("openInvoices", () => {
  const buy = (date: string, amount: string, over = {}) => ({
    account: "Cartão XP", date, cashDate: "2099-02-10", amount: money(amount, "BRL"), description: `Loja ${amount}`, categoryId: energia, installment: null, ...over,
  });
  const seeded = (payment: string) => {
    const db = openStore(":memory:");
    putTransactions(db, [
      buy("2099-01-20", "10"), buy("2099-02-01", "5"), buy("2099-02-03", "7", { installment: { n: 2, of: 3 } }), buy("2099-01-20", "50", { cashDate: "2099-01-10" }),
    ]);
    importStatement(db, st("e", [l("2099-02-05", "PAGAMENTO DE FATURA", payment)], "2099-02-01", "2099-02-28"), true);
    return db;
  };
  const amounts = (db: ReturnType<typeof openStore>, on: string) => openInvoices(db, on).map((i) => [i.dueDate, i.amount.amount.toString()]);
  it("conta o que já foi comprado e as parcelas, até o pagamento do valor exato", () => {
    const db = seeded("-22");
    expect(amounts(db, "2099-01-31")).toEqual([["2099-02-10", "17"]]);
    expect(amounts(db, "2099-02-04")).toEqual([["2099-02-10", "22"]]);
    expect(amounts(db, "2099-02-05")).toEqual([]);
  });
  it("pagamento de outro valor não quita; vencida sai da conta", () => {
    const db = seeded("-21");
    expect(amounts(db, "2099-02-06")).toEqual([["2099-02-10", "22"]]);
    expect(amounts(db, "2099-02-11")).toEqual([]);
  });
});

describe("importStatement", () => {
  const first = st("a", [l("2099-01-20", "Taxa", "-20"), l("2099-01-10", "Taxa", "-20"), l("2099-01-10", "Taxa", "-20"), l("2099-01-05", "Rendimento automático", "0.1")]);

  it("prévia não grava; gravado, só o rendimento entra na grade", () => {
    const db = openStore(":memory:");
    expect(importStatement(db, first, false)).toMatchObject({ status: "preview", inserted: 4, unchanged: 0 });
    expect(loadReconciliation(db).lines).toEqual([]);
    expect(importStatement(db, first, true)).toMatchObject({ status: "imported", inserted: 4 });
    expect(importStatement(db, first, true)).toEqual({ status: "duplicate" });
    expect(grid(db)).toEqual([[1, rendimentos, "0.1"]]);
  });

  it("extrato com período sobreposto acrescenta só o que falta e preserva a decisão", () => {
    const db = openStore(":memory:");
    importStatement(db, first, true);
    const { id } = loadReconciliation(db).lines.find((x) => x.date === "2099-01-20")!;
    setLineDecision(db, id, "entry", energia);
    const longer = st("b", [l("2099-02-03", "Nova", "-7"), ...first.statement.lines, l("2098-12-30", "Antiga", "-1")], "2098-12-01", "2099-02-28");
    expect(importStatement(db, longer, true)).toMatchObject({ status: "imported", inserted: 2, unchanged: 4 });
    expect(loadReconciliation(db).lines).toHaveLength(6);
    expect(grid(db)).toContainEqual([1, energia, "20"]);
    setLineDecision(db, id, null, null);
    expect(grid(db)).toEqual([[1, rendimentos, "0.1"]]);
  });

  it("recusa se um lançamento já gravado sumiu do mesmo período", () => {
    const db = openStore(":memory:");
    importStatement(db, first, true);
    const changed = st("c", [l("2099-01-20", "Taxa com outro nome", "-20"), ...first.statement.lines.slice(1)]);
    expect(importStatement(db, changed, true)).toMatchObject({ status: "blocked", missing: 1 });
    expect(loadReconciliation(db).lines).toHaveLength(4);
  });

  it("OFX e PDF do mesmo período: casa pela data e pelo valor, nos dois sentidos, sem juntar compras repetidas", () => {
    const other = (hash: string, lines: Statement["lines"], ofx: boolean) => ({ fileHash: hash, statement: { ...st(hash, lines).statement, ...(ofx ? { ofx: true as const } : {}) } });
    const pdf = [l("2099-01-20", "Pix enviado Fulano", "-20"), l("2099-01-10", "Tarifa", "-5"), l("2099-01-10", "Tarifa", "-5")];
    const same = [l("2099-01-31", "Nova", "-1"), l("2099-01-20", "PIX FULANO", "-20"), l("2099-01-10", "TAR", "-5"), l("2099-01-10", "TAR", "-5"), l("2099-01-10", "TAR", "-5")];
    for (const first of [false, true]) {
      const db = openStore(":memory:");
      importStatement(db, other("a", pdf, first), true);
      expect(importStatement(db, other("b", same, !first), true)).toMatchObject({ status: "imported", inserted: 2, unchanged: 3, missing: 0 });
      expect(importStatement(db, other("c", same.slice(0, 2), !first), true)).toMatchObject({ status: "blocked", missing: 3 });
      expect(loadReconciliation(db).lines).toHaveLength(5);
    }
  });

  it("Pix que já está entre os lançamentos conta como já no orçamento; compra de cartão, não", () => {
    const db = openStore(":memory:");
    const t = (account: string, amount: string) => ({
      account, date: "2099-01-20", cashDate: "2099-01-20", amount: money(amount, "BRL"), description: "X", categoryId: energia, installment: null,
    });
    putTransactions(db, [t("Conta XP", "20"), t("Cartão XP", "7")]);
    importStatement(db, st("a", [l("2099-01-20", "Taxa", "-20"), l("2099-01-10", "Outra", "-7")]), true);
    const { lines, open } = loadReconciliation(db);
    expect(lines.map((x) => [x.status, x.matchedCategoryId])).toEqual([["budgeted", energia], ["pending", null]]);
    expect(open).toEqual([]);
  });

  it("só cobra o que falta achar em mês que algum extrato cobre desde o dia 1º", () => {
    const db = openStore(":memory:");
    const t = (month: string) => ({
      account: "Conta XP", date: `${month}-20`, cashDate: `${month}-20`, amount: money("50", "BRL"), description: "X", categoryId: energia, installment: null,
    });
    putTransactions(db, [t("2098-12"), t("2099-01")]);
    importStatement(db, st("a", [l("2099-01-05", "Outra", "-1"), l("2098-12-30", "Outra", "-1")], "2098-12-29"), true);
    expect(loadReconciliation(db).open.map((o) => [o.year, o.month])).toEqual([[2099, 1]]);
  });

  it("aplicação entra na grade como aporte positivo, sem virar despesa; resgate, como negativo", () => {
    const db = openStore(":memory:");
    addAccount(db, "Verde Invest");
    importStatement(db, st("a", [l("2099-01-05", "PIX CORRETORA", "-1000"), l("2099-01-04", "TED CORRETORA", "200")]), true);
    const account = "investContribution/Investimentos/Verde Invest";
    for (const line of loadReconciliation(db).lines) setLineDecision(db, line.id, "entry", account);
    expect(loadGrid(db).map((c) => [c.categoryId, c.amount.amount.toString()])).toEqual([[account, "800"]]);
  });

  it("saldo da conta no fim de cada mês coberto e no último dia do extrato mais novo", () => {
    const db = openStore(":memory:");
    importStatement(db, st("a", [l("2099-02-10", "Saque", "-30"), l("2099-01-05", "Depósito", "50")], "2099-01-01", "2099-02-15"), true);
    expect(accountBalances(db).map((b) => [b.account, b.month, b.asOf, b.amount.amount.toString()])).toEqual([
      ["Conta XP", "2099-01", "2099-01-31", "150"],
      ["Conta XP", "2099-02", "2099-02-15", "120"],
    ]);
  });

  it("mês que o extrato não cobre até o fim fica sem saldo, não com um saldo chutado", () => {
    const db = openStore(":memory:");
    importStatement(db, st("a", [l("2099-01-05", "Depósito", "50")], "2099-01-01", "2099-01-20"), true);
    importStatement(db, st("b", [l("2099-03-05", "Depósito", "1")], "2099-03-01", "2099-03-31"), true);
    expect(accountBalances(db).map((b) => [b.month, b.amount.amount.toString()])).toEqual([["2099-03", "101"]]);
  });

  it("decisão exige categoria de receita, despesa ou aplicação, menos em fora do orçamento", () => {
    const db = openStore(":memory:");
    importStatement(db, first, true);
    expect(() => setLineDecision(db, 1, "entry", null)).toThrow("categoria");
    expect(() => setLineDecision(db, 1, "entry", "x/y/z")).toThrow("categoria");
    expect(() => setLineDecision(db, 99, "outside", null)).toThrow("inexistente");
    setLineDecision(db, 1, "outside", energia); // a categoria não se aplica: não é guardada
    expect(loadReconciliation(db).lines.find((x) => x.id === 1)).toMatchObject({ status: "outside", categoryId: null });
  });
});

it("OFX em Windows-1252: acentos certos", async () => {
  const text = "OFXHEADER:100\nENCODING:USASCII\n\n<OFX><STMTRS><CURDEF>BRL<BANKID>0341<DTSTART>20990101<DTEND>20990131<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20990105<TRNAMT>-1.00<MEMO>APLICAÇÃO</STMTTRN></STMTRS></OFX>";
  expect((await parseStatementFile(Buffer.from(text, "latin1")))!.statement).toMatchObject({ account: "Conta Itaú", lines: [{ description: "APLICAÇÃO" }] });
});

it("arquivo que não é extrato: null, para a tela tentar como fatura", async () => {
  expect(await parseStatementFile(Buffer.from("Data;Estabelecimento;Portador;Valor;Parcela\n"))).toBeNull();
});

// Golden (dado real, fora do git): FINAPP_AMOSTRAS = pasta com os extratos.
describe.skipIf(!process.env.FINAPP_AMOSTRAS)("extratos reais", () => {
  const dir = process.env.FINAPP_AMOSTRAS!;
  const read = async (name: string) => (await parseStatementFile(readFileSync(join(dir, name))))!;
  it("três contas: saldos conferem, períodos sobrepostos da XP não duplicam", async () => {
    const { statements: files } = JSON.parse(readFileSync(join(dir, "esperado.json"), "utf8")) as { statements: { xpShort: string; xpLong: string; itau: string; inter: string; interInserted: number } };
    const db = openStore(":memory:");
    const short = await read(files.xpShort);
    const long = await read(files.xpLong);
    importStatement(db, short, true);
    const n = short.statement.lines.length;
    expect(importStatement(db, long, true)).toMatchObject({ status: "imported", unchanged: n, inserted: long.statement.lines.length - n });
    expect(importStatement(db, await read(files.itau), true)).toMatchObject({ account: "Conta Itaú", status: "imported" });
    expect(importStatement(db, await read(files.inter), true)).toMatchObject({ account: "Conta Inter", inserted: files.interInserted });
  });
  // O banco manda o mesmo período em CSV e em OFX: os dois têm de dar a mesma coisa, menos os acentos, que o OFX perde.
  it("Inter: o OFX dá o mesmo que o CSV", async () => {
    const ofx = readdirSync(dir).filter((f) => f.endsWith("-OFX.ofx"));
    expect(ofx.length).toBeGreaterThan(0);
    const plain = (s: Statement) => ({ ...s, lines: s.lines.map((l) => ({ ...l, description: l.description.normalize("NFD").replace(/\p{M}/gu, "") })) });
    for (const name of ofx) {
      const { ofx: isOfx, ...fromOfx } = (await read(name)).statement;
      expect(isOfx).toBe(true);
      expect(plain(fromOfx)).toEqual(plain((await read(name.replace("-OFX.ofx", "-CSV.csv"))).statement));
    }
  });
});
