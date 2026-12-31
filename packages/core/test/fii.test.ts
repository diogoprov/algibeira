import { describe, expect, it } from "vitest";
import { analyzeFii, type FiiData, type FiiMarket, fiiMarket, parseB3Prices, parseCvmNavs, parseFiiPayment } from "../src/fii.js";

// ⚠️ DADOS FICTÍCIOS (fundo TEST11, ano 2099), nos formatos que a B3 e a CVM publicam.
const month = (i: number) => `2099-${String(i).padStart(2, "0")}`;
const fund: FiiData = {
  ticker: "TEST11", name: "FII TESTE", priceDate: "2099-12-29", price: "100.00", priceYearAgo: "98.00",
  navs: Array.from({ length: 11 }, (_, i) => ({ month: month(i + 1), value: "105" })),
  payments: Array.from({ length: 12 }, (_, i) => ({ id: i + 1, date: `${month(i + 1)}-10`, amount: "0.80" })),
};

const market: FiiMarket = {
  kind: "brick", peers: { count: 9, pvp: "1.00", income: "8.00" }, debt: "0.0", vacancy: { percent: "4.0", month: "2099-09", reversed: false }, paidOut: { percent: "98.0", until: "2099-09" },
};

describe("renda e preço de um fundo", () => {
  it("compara com os pares; até 5% de distância é parecido", () => {
    const against = (pvp: string, income: string | null) => analyzeFii({ ...fund, market: { ...market, peers: { count: 9, pvp, income } } }).reading;
    expect(against("1.01", "8.00")).toEqual({ income: "more", price: "less" }); // 9,14 e 0,95
    expect(against("1.00", "9.00")).toEqual({ income: "same", price: "same" });
    expect(against("0.90", "9.70")).toEqual({ income: "less", price: "more" });
    expect(against("1.00", null)).toBeNull();
    expect(analyzeFii(fund).reading).toBeNull();
    expect(analyzeFii({ ...fund, market: { ...market, peers: null } }).reading).toBeNull();
  });

  it("o preço muda o dividend yield, mas não a renda sobre o patrimônio", () => {
    const [now, cheap] = [analyzeFii(fund), analyzeFii({ ...fund, price: "80.00" })];
    expect([now.yield, cheap.yield]).toEqual(["9.60", "12.00"]);
    expect([now.income, cheap.income]).toEqual(["9.14", "9.14"]);
  });

  it("P/VP de um ano atrás: preço e valor patrimonial da mesma época", () => {
    const navs = [{ month: "2098-12", value: "98" }, ...fund.navs];
    expect(analyzeFii({ ...fund, navs }).pvpYearAgo).toBe("1.00");
    expect(analyzeFii({ ...fund, navs: [{ month: "2098-09", value: "98" }, ...fund.navs] }).pvpYearAgo).toBeNull();
    expect(analyzeFii({ ...fund, navs, priceYearAgo: null }).pvpYearAgo).toBeNull();
  });

  it("mês muito acima do comum: avisa e mostra o yield sem ele", () => {
    const high = (...at: number[]) => fund.payments.map((p, i) => (at.includes(i) ? { ...p, amount: "2.80" } : p));
    expect(analyzeFii({ ...fund, payments: high(3) }).notes).toEqual([expect.stringMatching(/^Em 1 mês,.*seria de 9,60%/)]);
    expect(analyzeFii({ ...fund, payments: high(3, 9) }).notes).toEqual([expect.stringMatching(/^Em 2 meses,.*seria de 9,60%/)]);
  });

  it("último rendimento bem menor que o comum: avisa do corte", () => {
    const last = (amount: string) => analyzeFii({ ...fund, payments: fund.payments.map((p, i) => (i === 11 ? { ...p, amount } : p)) }).notes;
    expect(last("0.52")).toEqual([expect.stringContaining("35% menor que o do mês comum")]);
    expect(last("0.64")).toEqual([]);
  });

  it("avisos da CVM: pagou mais do que gerou, vacância trocada e fundo sem ativos", () => {
    const notes = (over: Partial<FiiMarket>) => analyzeFii({ ...fund, market: { ...market, ...over } }).notes;
    expect(notes({})).toEqual([]);
    expect(notes({ paidOut: { percent: "105.0", until: "2099-09" } })).toEqual([]);
    expect(notes({ paidOut: { percent: "107.0", until: "2099-09" } })).toEqual([expect.stringContaining("107,0% do resultado de caixa")]);
    expect(notes({ vacancy: { percent: "95.1", month: "2099-09", reversed: true } })).toEqual([expect.stringContaining("parece ser a ocupação")]);
    expect(notes({ kind: null, peers: null })).toEqual([expect.stringContaining("sem pares")]);
  });

  it("dividend yield soma 12 meses sobre o preço de hoje; P/VP usa o último valor patrimonial", () => {
    expect(analyzeFii(fund)).toEqual({
      yearly: "9.6", yield: "9.60", pvp: "0.95", change: "2.0", nav: { month: "2099-11", value: "105" }, payingMonths: 12, income: "9.14", pvpYearAgo: null, notes: [], reading: null,
    });
  });

  it("rendimento de fora dos 12 meses não conta, e o aviso corrigido substitui o anterior", () => {
    const payments = [...fund.payments, { id: 0, date: "2098-12-29", amount: "50" }, { id: 90, date: "2100-01-10", amount: "50" }, { id: 99, date: "2099-12-10", amount: "0.90" }];
    expect(analyzeFii({ ...fund, payments }).yearly).toBe("9.7");
    expect(analyzeFii({ ...fund, payments: payments.reverse() }).yearly).toBe("9.7");
  });

  it("queda forte e valor patrimonial velho: calcula, mas avisa", () => {
    const a = analyzeFii({ ...fund, price: "50.00", navs: fund.navs.slice(0, 9) });
    expect(a).toMatchObject({ pvp: "0.48", income: "9.14", change: "-49.0" });
    expect(a.notes).toEqual([expect.stringContaining("09/2099"), expect.stringContaining("caiu muito")]);
  });

  it("cota desdobrada: sem renda, comparação ou variação de preço", () => {
    const navs = fund.navs.map((n, i) => (i < 5 ? { ...n, value: "1050" } : n));
    expect(analyzeFii({ ...fund, navs, market })).toMatchObject({ income: null, reading: null, change: null, notes: [expect.stringContaining("desdobramento")] });
  });

  it("faltou dado: vazio, nunca zero", () => {
    expect(analyzeFii({ ...fund, payments: [] })).toMatchObject({ yield: null, income: null, notes: [expect.stringContaining("Nenhum rendimento")] });
    expect(analyzeFii({ ...fund, navs: [], priceYearAgo: null })).toMatchObject({ pvp: null, change: null, income: null });
    expect(analyzeFii({ ...fund, payments: fund.payments.slice(0, 1) }).notes[0]).toContain("Só 1 mês");
  });
});

describe("arquivos públicos", () => {
  const line = (code: string, market: string, cents: string, volume = "0") =>
    `0120991229${"12"}${code.padEnd(12)}${market}${"FII TESTE".padEnd(12)}CI           R$  ${"0".repeat(13).repeat(4)}${cents.padStart(13, "0")}`.padEnd(170, "0") + volume.padStart(18, "0").padEnd(60, "0") + "BRTESTCTF001198";

  it("cotação da B3: só mercado à vista; recusa outro arquivo", () => {
    const text = ["00COTAHIST.2099BOVESPA 20991229", line("TEST11", "010", "9030", "12345678"), line("TESTA99", "070", "5"), "99COTAHIST"].join("\r\n");
    expect([...parseB3Prices(text)]).toEqual([["TEST11", { price: "90.30", isin: "BRTESTCTF001", name: "FII TESTE", date: "2099-12-29", volume: "123456.78" }]]);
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

// ⚠️ DADOS FICTÍCIOS: sete fundos inventados, com os nomes de coluna da CVM.
describe("tipo, pares e avisos pelos informes da CVM", () => {
  const cnpj = (i: number) => `00.000.000/0000-${String(i).padStart(2, "0")}`;
  const key = (i: number) => String(i).padStart(14, "0");
  const csv = (head: string, ...rows: (string | number)[][]) => [head, ...rows.map((r) => r.join(";"))].join("\r\n");
  const K = "CNPJ_Fundo_Classe;Data_Referencia;Versao;";
  const COLUMNS = ["Total_Investido", "CRI", "CRI_CRA", "LCI", "LCI_LCA", "LIG", "Letras_Hipotecarias", "Direitos_Bens_Imoveis", "Acoes_Sociedades_Atividades_FII", "Cotas_Sociedades_Atividades_FII", "FII", "Obrigacoes_Aquisicao_Imoveis", "Obrigacoes_Securitizacao_Recebiveis"];
  const holds = (i: number, over: Record<string, number>, version = 1) => [cnpj(i), "2099-11-01", version, ...COLUMNS.map((c) => over[c] ?? "")];
  const quarters = (i: number, values: Record<string, [string | number, string | number]>) => Object.entries(values).map(([m, v]) => [cnpj(i), `${m}-30`, 1, ...v]);
  // O segundo semestre de 2098 fecha em 60, e 25 dele já estavam em setembro.
  const year = (i: number, scale = 1) => quarters(i, { "2098-09": [25 * scale, 25 * scale], "2098-12": [60 * scale, 50 * scale], "2099-06": [50 * scale, 50 * scale], "2099-09": [15 * scale, 15 * scale] });
  const all = [1, 2, 3, 4, 5, 6, 7];
  const reports = (over: Partial<Parameters<typeof fiiMarket>[0]> = {}) => ({
    general: [csv("CNPJ_Fundo_Classe;Codigo_ISIN", ...all.map((i) => [cnpj(i), `BRTST${i}CTF001`]))],
    complement: [csv(`${K}Valor_Patrimonial_Cotas;Patrimonio_Liquido;Valor_Ativo`, ...all.map((i) => [cnpj(i), "2099-11-01", 1, 100, 1000, 1200]))],
    assets: [csv(K + COLUMNS.join(";"), ...[1, 2, 3, 4, 5].map((i) => holds(i, { Total_Investido: 900, Direitos_Bens_Imoveis: 400, Acoes_Sociedades_Atividades_FII: 200, Obrigacoes_Aquisicao_Imoveis: 120 })),
      holds(6, { Total_Investido: 900, CRI_CRA: 500, FII: 400 }), holds(7, { Total_Investido: 900, CRI_CRA: 900 }), holds(7, { Total_Investido: 900, FII: 900 }, 2))],
    results: [csv(`${K}Rendimentos_Declarados;Resultado_Financeiro_Liquido_Acumulado`, ...all.flatMap((i) => year(i, i === 5 ? 2 : 1)))],
    properties: [csv(`${K}Classe;Area;Percentual_Vacancia`)],
    ...over,
  });
  const prices = (volume: (i: number) => string = () => "500000.00") => new Map(all.map((i) => [`TST${i}11`, { isin: `BRTST${i}CTF001`, price: `${70 + i * 5}.00`, volume: volume(i), name: "FII TESTE", date: "2099-12-29" }]));

  it("tipo por dois terços do que o fundo tem, na versão mais nova; dívida sobre o ativo", () => {
    const m = fiiMarket(reports(), prices());
    expect(all.map((i) => m.get(key(i))!.kind)).toEqual(["brick", "brick", "brick", "brick", "brick", "mixed", "funds"]);
    expect([m.get(key(1))!.debt, m.get(key(6))!.debt]).toEqual(["10.0", "0.0"]);
  });

  it("pares: valor do meio dos que negociam; com menos de cinco, não compara", () => {
    const m = fiiMarket(reports(), prices());
    // P/VP de 0,75 a 0,95. Renda: 60 − 25 + 50 + 15 = 100, sobre 1.000.
    expect(m.get(key(1))!.peers).toEqual({ count: 5, pvp: "0.85", income: "10.00" });
    expect(m.get(key(6))!.peers).toBeNull();
    expect(fiiMarket(reports(), prices((i) => (i === 3 ? "99999.99" : "100000.00"))).get(key(1))!.peers).toBeNull();
    const few = reports({ results: [csv(`${K}Rendimentos_Declarados;Resultado_Financeiro_Liquido_Acumulado`, ...year(1))] });
    expect(fiiMarket(few, prices()).get(key(1))!.peers).toEqual({ count: 5, pvp: "0.85", income: null });
  });

  it("ISIN usado por dois fundos e cota sem valor não entram nos pares", () => {
    const shared = reports({ general: [csv("CNPJ_Fundo_Classe;Codigo_ISIN", ...all.map((i) => [cnpj(i), "BRTST1CTF001"]))] });
    expect(fiiMarket(shared, prices()).get(key(1))!.peers).toBeNull();
    const zero = reports({ complement: [csv(`${K}Valor_Patrimonial_Cotas;Patrimonio_Liquido;Valor_Ativo`, ...all.map((i) => [cnpj(i), "2099-11-01", 1, i === 1 ? 0 : 100, 1000, 0]))] });
    expect(fiiMarket(zero, prices()).get(key(1))).toMatchObject({ peers: null, debt: null });
  });

  it("quatro trimestres, no meio e no fim do semestre; faltando um, fica vazio", () => {
    const paidOut = (values: Record<string, [string | number, string | number]>) =>
      fiiMarket(reports({ results: [csv(`${K}Rendimentos_Declarados;Resultado_Financeiro_Liquido_Acumulado`, ...quarters(1, values))] }), prices()).get(key(1))!.paidOut;
    expect(paidOut({ "2098-09": [25, 25], "2098-12": [60, 50], "2099-06": [50, 50], "2099-09": [15, 15] })).toEqual({ percent: "111.1", until: "2099-09" }); // 100 ÷ 90
    expect(paidOut({ "2098-12": [60, 50], "2099-03": [9, 9], "2099-06": [50, 50] })).toEqual({ percent: "110.0", until: "2099-06" });
    expect(paidOut({ "2098-12": [60, 50], "2099-06": [50, 50], "2099-09": [15, 15] })).toBeNull();
    expect(paidOut({ "2098-12": [60, ""], "2099-06": [50, 50] })).toBeNull();
    expect(paidOut({ "2098-12": [60, -80], "2099-06": [50, 50] })).toBeNull();
    expect(paidOut({ "2099-05": [1, 1] })).toBeNull();
  });

  it("vacância pela área dos imóveis prontos, no trimestre e na versão mais novos; acima de 80% parece trocada", () => {
    const ready = "Imóveis para renda acabados";
    const vacancy = (...rows: (string | number)[][]) => fiiMarket(reports({ properties: [csv(`${K}Classe;Area;Percentual_Vacancia`, ...rows)] }), prices()).get(key(1))!.vacancy;
    const row = (date: string, version: number, area: string | number, v: string | number, kind = ready) => [cnpj(1), date, version, kind, area, v];
    expect(vacancy(row("2099-06-30", 1, 100, 1), row("2099-09-30", 1, 100, 1), row("2099-09-30", 2, "300,5", 0), row("2099-09-30", 2, "100.5", "0.4"), row("2099-06-30", 3, 100, 1),
      row("2099-09-30", 2, 900, 1, "Imóveis para venda acabados"), row("2099-09-30", 2, 900, ""), row("2099-09-30", 2, 0, 1))).toEqual({ percent: "10.0", month: "2099-09", reversed: false });
    expect(vacancy(row("2099-09-30", 1, 100, "0.95"))).toMatchObject({ percent: "95.0", reversed: true });
    expect(vacancy()).toBeNull();
  });

  it("fundo sem ativos informados fica sem tipo; arquivo de outro formato é recusado", () => {
    const m = fiiMarket(reports({ assets: [] }), prices()).get(key(1))!;
    expect(m).toMatchObject({ kind: null, peers: null, debt: null });
    expect(() => fiiMarket(reports({ assets: ["a;b"] }), prices())).toThrow(/fora do formato/);
  });
});
