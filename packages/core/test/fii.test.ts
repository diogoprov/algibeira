import { describe, expect, it } from "vitest";
import { analyzeFii, type FiiData, fiiBand, parseB3Prices, parseCvmNavs, parseFiiPayment } from "../src/fii.js";

// ⚠️ DADOS FICTÍCIOS (fundo TEST11, ano 2099), nos formatos que a B3 e a CVM publicam.
const month = (i: number) => `2099-${String(i).padStart(2, "0")}`;
const fund: FiiData = {
  ticker: "TEST11", name: "FII TESTE", priceDate: "2099-12-29", price: "100.00", priceYearAgo: "98.00",
  navs: Array.from({ length: 11 }, (_, i) => ({ month: month(i + 1), value: "105" })),
  payments: Array.from({ length: 12 }, (_, i) => ({ id: i + 1, date: `${month(i + 1)}-10`, amount: "0.80" })),
};

describe("método 2 em 1", () => {
  it("limites: renda e preço juntos, na ordem do método", () => {
    expect([[9, 1], [8.99, 1], [9, 1.01], [8.5, 1.05], [8.49, 0.8], [12, 1.06], [12, 1.15], [12, 1.16], [5, 1.2]].map(([y, p]) => fiiBand(y!, p!)))
      .toEqual(["discount", "fair", "fair", "fair", "outside", "outside", "outside", "expensive", "expensive"]);
  });

  it("dividend yield soma 12 meses sobre o preço de hoje; P/VP usa o último valor patrimonial", () => {
    expect(analyzeFii(fund)).toEqual({
      yearly: "9.6", yield: "9.60", pvp: "0.95", change: "2.0", nav: { month: "2099-11", value: "105" }, payingMonths: 12, band: "discount", notes: [],
    });
  });

  it("rendimento de fora dos 12 meses não conta, e o aviso corrigido substitui o anterior", () => {
    const payments = [...fund.payments, { id: 0, date: "2098-12-29", amount: "50" }, { id: 90, date: "2100-01-10", amount: "50" }, { id: 99, date: "2099-12-10", amount: "0.90" }];
    expect(analyzeFii({ ...fund, payments }).yearly).toBe("9.7");
    expect(analyzeFii({ ...fund, payments: payments.reverse() }).yearly).toBe("9.7");
  });

  it("queda forte e valor patrimonial velho: classifica, mas avisa", () => {
    const a = analyzeFii({ ...fund, price: "50.00", navs: fund.navs.slice(0, 9) });
    expect(a).toMatchObject({ pvp: "0.48", band: "discount", change: "-49.0" });
    expect(a.notes).toEqual([expect.stringContaining("09/2099"), expect.stringContaining("caiu muito")]);
  });

  it("cota desdobrada: sem faixa e sem variação de preço", () => {
    const navs = fund.navs.map((n, i) => (i < 5 ? { ...n, value: "1050" } : n));
    expect(analyzeFii({ ...fund, navs })).toMatchObject({ band: null, change: null, notes: [expect.stringContaining("desdobramento")] });
  });

  it("faltou dado: sem faixa, nunca zero", () => {
    expect(analyzeFii({ ...fund, payments: [] })).toMatchObject({ yield: null, band: null, notes: [expect.stringContaining("Nenhum rendimento")] });
    expect(analyzeFii({ ...fund, navs: [], priceYearAgo: null })).toMatchObject({ pvp: null, change: null, band: null });
    expect(analyzeFii({ ...fund, payments: fund.payments.slice(0, 1) }).notes[0]).toContain("Só 1 mês");
  });
});

describe("arquivos públicos", () => {
  const line = (code: string, market: string, cents: string) =>
    `0120991229${"12"}${code.padEnd(12)}${market}${"FII TESTE".padEnd(12)}CI           R$  ${"0".repeat(13).repeat(4)}${cents.padStart(13, "0")}`.padEnd(230, "0") + "BRTESTCTF001198";

  it("cotação da B3: só mercado à vista; recusa outro arquivo", () => {
    const text = ["00COTAHIST.2099BOVESPA 20991229", line("TEST11", "010", "9030"), line("TESTA99", "070", "5"), "99COTAHIST"].join("\r\n");
    expect([...parseB3Prices(text)]).toEqual([["TEST11", { price: "90.30", isin: "BRTESTCTF001", name: "FII TESTE", date: "2099-12-29" }]]);
    expect(() => parseB3Prices("<html>")).toThrow(/fora do formato/);
  });

  it("informe da CVM: última versão do mês; zero fica sem dado; dois fundos com o mesmo ISIN ficam separados", () => {
    const general = "CNPJ_Fundo_Classe;Nome;Codigo_ISIN\r\n11.111.111/0001-11;A;BRTESTCTF001\r\n22.222.222/0001-22;B;BRTESTCTF001\r\n33.333.333/0001-33;C;BROUTRCTF001\r\n";
    const complement = ["CNPJ_Fundo_Classe;Data_Referencia;Versao;Valor_Patrimonial_Cotas",
      "11.111.111/0001-11;2099-01-01;2;10.5", "11.111.111/0001-11;2099-01-01;1;99", "11.111.111/0001-11;2099-02-01;1;0", "22.222.222/0001-22;2099-01-01;1;7", "33.333.333/0001-33;2099-01-01;1;8"].join("\r\n");
    const navs = parseCvmNavs(general, complement, new Set(["BRTESTCTF001"]));
    expect([...navs.get("BRTESTCTF001")!]).toEqual([["11111111000111", [{ month: "2099-01", value: "10.5" }]], ["22222222000122", [{ month: "2099-01", value: "7" }]]]);
    expect(navs.size).toBe(1);
    expect(() => parseCvmNavs("a;b", complement, new Set())).toThrow(/fora do formato/);
  });

  it("aviso de rendimento: só da cota pedida; amortização não conta", () => {
    const item = (code: string, body: string) => `<Provento><CodISIN>X</CodISIN><CodNegociacao>${code}</CodNegociacao>${body}</Provento>`;
    const income = (v: string) => `<Rendimento><AtoSocietarioAprovacao/><DataBase>2099-12-10</DataBase><ValorProvento>${v}</ValorProvento></Rendimento>`;
    const xml = (...items: string[]) => `<D><InformeRendimentos>${items.join("")}</InformeRendimentos></D>`;
    expect(parseFiiPayment(xml(item("TEST13", income("0.1")), item("TEST11", income("0.93"))), 7, "TEST11")).toEqual({ id: 7, date: "2099-12-10", amount: "0.93" });
    expect(parseFiiPayment(xml(item("TEST11", income("1").replaceAll("Rendimento>", "Amortizacao>"))), 7, "TEST11")).toBeNull();
    expect(() => parseFiiPayment(xml(item("TEST11", income("abc"))), 7, "TEST11")).toThrow(/fora do formato/);
    expect(() => parseFiiPayment("<html>", 7, "TEST11")).toThrow(/fora do formato/);
  });

  it("aviso quebrado com muitas aberturas sem fechar não trava a leitura", () => {
    const start = performance.now();
    expect(parseFiiPayment("<InformeRendimentos>" + "<Provento>".repeat(40_000), 7, "TEST11")).toBeNull();
    expect(parseFiiPayment(`<InformeRendimentos><Provento>${"<Rendimento>".repeat(40_000)}</Provento>`, 7, "TEST11")).toBeNull();
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
