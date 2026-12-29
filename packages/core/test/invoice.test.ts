import { describe, expect, it } from "vitest";
import { findCategory } from "../src/categories.js";
import { parseInterFatura } from "../src/importers/interFatura.js";
import { parseItauFatura } from "../src/importers/itauFatura.js";
import { parseXpFatura } from "../src/importers/xpFatura.js";
import { type InvoiceLine, matchInvoice, suggestCategory } from "../src/invoice.js";
import { type Currency, money } from "../src/money.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099), no layout dos arquivos reais.
const brief = (l: InvoiceLine) => [l.date, l.description, l.amount.amount.toString(), l.installment, l.original?.amount.toString() ?? null];

describe("parseXpFatura (CSV)", () => {
  const head = "\uFEFFData;Estabelecimento;Portador;Valor;Parcela\r\n";
  it("lê compra, parcela e estorno; ignora o pagamento da fatura anterior", () => {
    const inv = parseXpFatura(`${head}01/12/2098;LOJA  A;FULANO;R$ 1.234,56;-\r\n31/10/2098;LOJA B;FULANO;R$ 10,00;2 de 3\r\n05/12/2098;Pagamento de fatura;FULANO;R$ -99,00; de 1\r\n06/12/2098;LOJA A;FULANO;R$ -4,56;-\r\n`, "2098-12-10");
    expect(inv).toMatchObject({ account: "Cartão XP", dueDate: "2098-12-10", ignoredPayments: 1 });
    expect(inv.lines.map(brief)).toEqual([
      ["2098-12-01", "LOJA A", "1234.56", null, null],
      ["2098-11-30", "LOJA B", "10", { n: 2, of: 3 }, null], // data da parcela 2, no último dia do mês curto
      ["2098-12-06", "LOJA A", "-4.56", null, null],
    ]);
  });
  it("cabeçalho, valor ou parcela fora do formato: erro com o número da linha", () => {
    expect(() => parseXpFatura("a;b\n", "2099-01-10")).toThrow("cabeçalho");
    expect(() => parseXpFatura(`${head}01/12/2098;A;F;10.5;-\n`, "2099-01-10")).toThrow("linha 2");
    expect(() => parseXpFatura(`${head}01/12/2098;A;F;R$ 1,00;x\n`, "2099-01-10")).toThrow("linha 2");
  });
});

describe("parseInterFatura (linhas do PDF)", () => {
  const lines = (total: string) => [
    `5555****0001 02/01/2099 R$${total}`,
    "16 de nov. 2098 VOO (Parcela 02 de 03) - R$ 100,00",
    "26 de nov. 2098 PAGAMENTO ON LINE - + R$ 50,00",
    "Total CARTÃO 5555****0001 R$ 100,00",
    "01 de dez. 2098 REVISTA X - R$ 58,27",
    "Valor e símbolo da moeda de origem: 10,00 USD",
    "Valor em dólar americano: $ 10,00",
    "Total CARTÃO 5555****0002 R$ 58,27",
  ];
  it("soma dos cartões = total; guarda o valor original em dólar", () => {
    const inv = parseInterFatura(lines("158,27"));
    expect(inv).toMatchObject({ account: "Cartão Inter", dueDate: "2099-01-02", ignoredPayments: 1 });
    expect(inv.lines.map(brief)).toEqual([
      ["2098-12-16", "VOO", "100", { n: 2, of: 3 }, null],
      ["2098-12-01", "REVISTA X", "58.27", null, "10"],
    ]);
  });
  it("junta o valor que o PDF separa com espaços", () => {
    expect(parseInterFatura(lines(" 158, 2 7"))).toMatchObject({ dueDate: "2099-01-02" });
    expect(() => parseInterFatura(lines(" 158, 2 8"))).toThrow("não fecha");
  });
  it("o estorno de juros projetados abate o total da fatura, mas não o do cartão", () => {
    const withReversal = [...lines("158,15").slice(0, 3), "26 de nov. 2098 REV JUROS PROJETADOS - + R$ 0,12", ...lines("158,15").slice(3)];
    expect(parseInterFatura(withReversal).lines.map((l) => l.amount.amount.toString())).toEqual(["100", "-0.12", "58.27"]);
  });
  it("resgate de pontos quita a fatura anterior, como um pagamento", () => {
    const withPoints = [...lines("158,27").slice(0, 3), "28 de nov. 2098 RESGATE PONTOS - + R$ 5,00", ...lines("158,27").slice(3)];
    const inv = parseInterFatura(withPoints);
    expect([inv.lines.length, inv.ignoredPayments]).toEqual([2, 2]);
  });
  it("recusa se a soma não fecha ou se não é fatura do Inter", () => {
    expect(() => parseInterFatura(lines("158,28"))).toThrow("não fecha");
    expect(() => parseInterFatura(lines("158,27").filter((l) => !l.includes("VOO")))).toThrow("não fecha");
    expect(() => parseInterFatura(["outro banco"])).toThrow("Inter");
  });
});

describe("parseItauFatura (aba do .xlsx)", () => {
  const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
  const item = (date: string, what: string, part: string | null, value: string) => [null, d(date), what, part, value, "Titular", "FULANO", "Cartão virtual", "****0001"];
  const sheet = (subtotal: string) => [
    [null, "Fatura fechada - Janeiro/2099"],
    [null, null, null, null, null, "Valor total", null, null, "Vencimento"],
    [null, null, null, null, null, subtotal, null, null, d("2099-01-10")],
    [null, "Data", "Lançamento", "Parcelamento", "Valor", "Titularidade", "Nome", "Tipo do cartão", "Número final"],
    [null, null, "Valor da fatura anterior", null, "77"],
    item("2098-12-28", "SEGURO*04 de 05CIDADE XBRA", null, "20.5"),
    item("2098-12-03", "PAGAMENTO COM SALDO", null, "-77"),
    item("2098-09-30", "LAB      CIDADE  MS", "Parcela 4 de 5", "9.5"),
    [null, null, "Subtotal", null, subtotal],
  ];
  it("lê compras e parcelas; o subtotal confere", () => {
    const inv = parseItauFatura(sheet("30"));
    expect(inv).toMatchObject({ account: "Cartão Itaú", dueDate: "2099-01-10", ignoredPayments: 1 });
    expect(inv.lines.map(brief)).toEqual([
      // Parcela escrita na descrição: a data já é a do mês, e o número sai do nome para o histórico valer.
      ["2098-12-28", "SEGURO* CIDADE XBRA", "20.5", { n: 4, of: 5 }, null],
      ["2098-12-30", "LAB CIDADE MS", "9.5", { n: 4, of: 5 }, null],
    ]);
  });
  it("ignora pagamento com o outro texto do banco e linha de controle zerada", () => {
    const rows = sheet("30");
    rows.splice(5, 0, item("2098-12-26", "Controle de saldo", null, "0"), item("2098-12-10", "PAGAMENTO EFETUADO", null, "-5"));
    const inv = parseItauFatura(rows);
    expect([inv.lines.length, inv.ignoredPayments]).toEqual([2, 2]);
  });
  it("recusa se o subtotal não fecha ou se o layout é outro", () => {
    expect(() => parseItauFatura(sheet("31"))).toThrow("não fecha");
    expect(() => parseItauFatura([["x"]])).toThrow("Itaú");
  });
});

describe("matchInvoice", () => {
  const line = (amount: string, over: Partial<InvoiceLine> = {}): InvoiceLine => ({ date: "2099-01-05", description: "X", amount: money(amount, "BRL"), original: null, installment: null, ...over });
  const row = (id: number, amount: string, date = "2099-01-05", currency: Currency = "BRL") => ({ id, date, amount: money(amount, currency), installment: null });

  it("casa pelo valor, preferindo a mesma data; cada gravado casa uma vez só", () => {
    const m = matchInvoice([line("10", { date: "2099-01-09" }), line("10"), line("10"), line("7")], [row(1, "10"), row(2, "10", "2099-01-09"), row(3, "5")], []);
    expect(m.matched.map((x) => [x.line.date, x.row.id])).toEqual([["2099-01-09", 2], ["2099-01-05", 1]]);
    expect(m.fresh.map((l) => l.amount.amount.toString())).toEqual(["10", "7"]);
    expect(m.missing.map((r) => r.id)).toEqual([3]);
  });
  it("recibo pendente casa pelo valor original em dólar, com data próxima", () => {
    const usd = line("58.27", { original: money("10", "USD") });
    expect(matchInvoice([usd], [], [row(1, "10", "2099-01-03", "USD")]).resolved.map((x) => x.row.id)).toEqual([1]);
    expect(matchInvoice([usd], [], [row(1, "10", "2098-12-01", "USD")]).fresh).toHaveLength(1);
    expect(matchInvoice([line("10")], [], [row(1, "10", "2099-01-05", "USD")]).fresh).toHaveLength(1);
  });
});

describe("suggestCategory", () => {
  const outros = findCategory("expense", "Outros").id;
  const history = [
    { bankDescription: "MERCADO 102", categoryId: "a" },
    { bankDescription: "AMAZON", categoryId: "a" },
    { bankDescription: "AMAZON", categoryId: "b" },
  ];
  it("só sugere quando o histórico daquele estabelecimento é unânime", () => {
    expect(suggestCategory("mercado  102", history)).toBe("a");
    expect(suggestCategory("AMAZON", history)).toBe(outros);
    expect(suggestCategory("NOVO", history)).toBe(outros);
  });
  it("estorno posto em receita não ensina nada às próximas compras", () => {
    const income = findCategory("income", "Rendimentos").id;
    expect(suggestCategory("LOJA", [{ bankDescription: "LOJA", categoryId: income }])).toBe(outros);
    expect(suggestCategory("LOJA", [{ bankDescription: "LOJA", categoryId: income }, { bankDescription: "LOJA", categoryId: "a" }])).toBe("a");
  });
});
