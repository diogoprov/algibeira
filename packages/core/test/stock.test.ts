import { describe, expect, it } from "vitest";
import { parseB3Prices } from "../src/fii.js";
import { parseStockAccounts, type StockFiles, stockMarket } from "../src/stock.js";

// ⚠️ DADOS FICTÍCIOS (empresas TST*, ano 2099), nos formatos da CVM e da B3.
const HEAD = "CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;CD_CVM;GRUPO_DFP;MOEDA;ESCALA_MOEDA;ORDEM_EXERC";
const id = (n: number) => `${String(n).padStart(2, "0")}.000.000/0001-00`;
type Row = [refer: string, start: string | null, end: string, code: string, label: string, value: number, scale?: string, version?: number];
const sheet = (n: number, ...rows: Row[]) => {
  const dre = rows[0]![1] !== null;
  return [`${HEAD};${dre ? "DT_INI_EXERC;" : ""}DT_FIM_EXERC;CD_CONTA;DS_CONTA;VL_CONTA;ST_CONTA_FIXA`,
    ...rows.map(([refer, start, end, code, label, value, scale = "MIL", version = 1]) => `${id(n)};${refer};${version};TESTE;0;X;REAL;${scale};X;${dre ? `${start};` : ""}${end};${code};${label};${value}.0000000000;S`)].join("\r\n");
};
const PL = "Patrimônio Líquido Consolidado", LUCRO = "Lucro/Prejuízo Consolidado do Período", MINOR = "Atribuído a Sócios Não Controladores", OWN = "Atribuído a Sócios da Empresa Controladora";
const Q3 = "2099-09-30";
const equity = (n: number, value: number, minor = 0) => sheet(n, [Q3, null, "2098-12-31", "2.03", PL, 1], [Q3, null, Q3, "2.03", PL, value], [Q3, null, Q3, "2.03.09", "Participação dos Acionistas Não Controladores", minor]);
const nine = (n: number, now: number, before: number) => sheet(n,
  [Q3, "2098-01-01", "2098-09-30", "3.11", LUCRO, before], [Q3, "2098-07-01", "2098-09-30", "3.11", LUCRO, 7], [Q3, "2099-01-01", Q3, "3.11", LUCRO, now], [Q3, "2099-07-01", Q3, "3.11", LUCRO, 9],
  [Q3, "2098-01-01", "2098-09-30", "3.11.01", OWN, before], [Q3, "2099-01-01", Q3, "3.11.01", OWN, now]);
const year = (n: number, value: number) => sheet(n, ["2098-12-31", "2097-01-01", "2097-12-31", "3.11", LUCRO, 5], ["2098-12-31", "2098-01-01", "2098-12-31", "3.11", LUCRO, value], ["2098-12-31", "2098-01-01", "2098-12-31", "3.11.01", OWN, value]);
const shares = (n: number, total: number, treasury = 0, refer = Q3, version = 1) => `${id(n)};${refer};${version};T;0;0;${total};0;0;${treasury}`;
const SHARES = "CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;QT_ACAO_ORDIN_CAP_INTEGR;QT_ACAO_PREF_CAP_INTEGR;QT_ACAO_TOTAL_CAP_INTEGR;QT_ACAO_ORDIN_TESOURO;QT_ACAO_PREF_TESOURO;QT_ACAO_TOTAL_TESOURO";
const capital = (n: number, total: number) => `${id(n)};2099-12-31;1;Capital Emitido;2099-01-01;${total}`;
const CAPITAL = "CNPJ_Companhia;Data_Referencia;Versao;Tipo_Capital;Data_Autorizacao_Aprovacao;Quantidade_Total_Acoes";
const quote = (price: string, volume = "100000.00", isin = "BRTESTACNOR0") => ({ price, isin, name: "TESTE", date: "2099-12-29", volume });

// Empresa 1: patrimônio 1.100 mil, 100 mil de minoritários; lucro de 12 meses 300 + 240 − 140 = 400 mil; 100 mil ações, 20 mil em tesouraria.
function files(over: Partial<StockFiles> = {}): StockFiles {
  return {
    general: [`CNPJ_Companhia;Data_Referencia;Versao;Nome_Empresarial;Setor_Atividade\r\n${id(1)};2099-01-01;1;EMPRESA TESTE;Emp. Adm. Part. - Energia Elétrica`],
    securities: [`CNPJ_Companhia;Versao;Codigo_Negociacao\r\n${id(1)};1;TSTA3\r\n${id(1)};1;TSTA4`],
    group: [equity(1, 1100, 100), nine(1, 240, 140), year(1, 300)].flatMap(parseStockAccounts),
    own: [],
    shares: [`${SHARES}\r\n${shares(1, 100_000, 20_000)}`],
    capital: [`${CAPITAL}\r\n${capital(1, 100_000)}`],
    ...over,
  };
}
const one = (f: StockFiles, price = "25.00", ticker = "TSTA4") => stockMarket(f, new Map([[ticker, quote(price)]]), [ticker]).get(ticker);

describe("ações", () => {
  it("P/VP, P/L e lucro sobre patrimônio: parte dos controladores, 12 meses, sem as ações em tesouraria", () => {
    // Por ação: patrimônio 1.000.000 ÷ 80.000 = 12,50; lucro 400.000 ÷ 80.000 = 5,00.
    expect(one(files())).toEqual({
      ticker: "TSTA4", company: "EMPRESA TESTE", sector: "Energia Elétrica", price: "25.00", priceDate: "2099-12-29", until: Q3, issue: null,
      equity: "1000000.00", profit: "400000.00", pvp: "2.00", pl: "5.00", roe: "40.0", peers: null,
    });
  });

  it("prejuízo fica sem P/L; patrimônio negativo, sem nenhum dos três", () => {
    const loss = files({ group: [equity(1, 1000), nine(1, -90, 10), year(1, 50)].flatMap(parseStockAccounts) });
    expect(one(loss)).toMatchObject({ profit: "-50000.00", pvp: "2.00", pl: null, roe: "-5.0", issue: null });
    const negative = files({ group: [equity(1, -1000), nine(1, 240, 140), year(1, 300)].flatMap(parseStockAccounts) });
    expect(one(negative)).toMatchObject({ equity: "-1000000.00", pvp: null, roe: null, pl: "5.00", issue: null });
  });

  it("lucro dos controladores: usa a linha própria; zerada com lucro no total, desconta os minoritários", () => {
    const annual = (own: number) => files({ group: [
      sheet(1, ["2099-12-31", null, "2099-12-31", "2.08", PL, 1000]),
      sheet(1, ["2099-12-31", "2099-01-01", "2099-12-31", "3.09", LUCRO, 400], ["2099-12-31", "2099-01-01", "2099-12-31", "3.09.01", OWN, own], ["2099-12-31", "2099-01-01", "2099-12-31", "3.09.02", MINOR, 80]),
    ].flatMap(parseStockAccounts), shares: [`${SHARES}\r\n${shares(1, 100_000, 0, "2099-12-31")}`] });
    expect(one(annual(320))).toMatchObject({ profit: "320000.00", until: "2099-12-31" });
    expect(one(annual(0))).toMatchObject({ profit: "320000.00" });
  });

  it("linhas de lucro que não fecham com o total ficam sem dado; no balanço individual, o lucro já é só dos acionistas", () => {
    const D = "2099-12-31", J = "2099-01-01";
    const annual = (total: number, own: number, minor: number, extra: Row[] = []) => [sheet(1, [D, null, D, "2.03", PL, 1000, "MIL"], [D, null, D, "2.03.09", "Participação dos Acionistas Não Controladores", 100]),
      sheet(1, ...extra, [D, J, D, "3.11", LUCRO, total], [D, J, D, "3.11.01", OWN, own], [D, J, D, "3.11.02", MINOR, minor])].flatMap(parseStockAccounts);
    const count = [`${SHARES}\r\n${shares(1, 100_000, 0, D)}`];
    const get = (group: ReturnType<typeof annual>, own: ReturnType<typeof annual> = []) => one(files({ group, own, shares: count }));
    expect(get(annual(-86, 87, -1))).toMatchObject({ issue: "report", profit: null }); // sinal trocado na entrega
    expect(get(annual(400, 320, -80))).toMatchObject({ issue: null, profit: "320000.00" }); // minoritários com o sinal ao contrário
    expect(get(annual(400, 0, 0))).toMatchObject({ issue: "report" }); // há minoritários no patrimônio, mas não no lucro
    const single = [sheet(1, [D, null, D, "2.03", "Patrimônio Líquido", 900]), sheet(1, [D, J, D, "3.11", "Lucro/Prejuízo do Período", -86])].flatMap(parseStockAccounts);
    expect(get(annual(-86, 87, -1), single)).toMatchObject({ issue: null, equity: "900000.00", profit: "-86000.00" });
    // Banco: há outra linha com o mesmo nome, zerada, dentro de outra conta.
    expect(get(annual(400, 320, 80, [[D, J, D, "3.09.01", OWN, 0]]))).toMatchObject({ profit: "320000.00" });
  });

  it("consolidado mais velho que o individual: vale o mais novo", () => {
    const D = "2098-12-31";
    const group = [sheet(1, [D, null, D, "2.03", PL, 500]), year(1, 300)].flatMap(parseStockAccounts);
    const own = [equity(1, 1000), nine(1, 240, 140), year(1, 300)].flatMap(parseStockAccounts);
    expect(one(files({ group, own }))).toMatchObject({ until: Q3, equity: "1000000.00", issue: null });
  });

  it("vale a versão mais nova do balanço, e valor em unidade não é multiplicado", () => {
    const fixed = files({ group: [equity(1, 1100, 100), sheet(1, [Q3, null, Q3, "2.03", PL, 2_000_000, "UNIDADE", 2]), nine(1, 240, 140), year(1, 300)].flatMap(parseStockAccounts) });
    expect(one(fixed)).toMatchObject({ equity: "2000000.00" });
  });

  it("sem balanço consolidado, usa o individual; sem o ano anterior, não calcula o lucro", () => {
    const own = [
      sheet(1, [Q3, null, Q3, "2.03", "Patrimônio Líquido", 1000]),
      sheet(1, [Q3, "2098-01-01", "2098-09-30", "3.11", "Lucro/Prejuízo do Período", 140], [Q3, "2099-01-01", Q3, "3.11", "Lucro/Prejuízo do Período", 240]),
    ].flatMap(parseStockAccounts);
    const before = parseStockAccounts(sheet(1, ["2098-12-31", "2098-01-01", "2098-12-31", "3.11", "Lucro/Prejuízo do Período", 300]));
    expect(one(files({ group: [], own: [...own, ...before] }))).toMatchObject({ pvp: "2.00", pl: "5.00", issue: null });
    expect(one(files({ group: [], own }))).toMatchObject({ issue: "report", pvp: null, pl: null, roe: null });
  });

  it("número de ações: em milhares é convertido; se os dois arquivos não batem, fica sem dado", () => {
    const with_ = (listed: string, registered: string | null) => one(files({ shares: [`${SHARES}\r\n${listed}`], capital: [registered === null ? CAPITAL : `${CAPITAL}\r\n${registered}`] }));
    expect(with_(shares(1, 100, 20), capital(1, 100_000))).toMatchObject({ issue: null, pvp: "2.00" });
    expect(with_(shares(1, 100_000, 20_000), capital(1, 200_000))).toMatchObject({ issue: "shares", pvp: null, pl: null, roe: "40.0" }); // desdobramento depois do balanço
    expect(with_(shares(1, 80, 20), capital(1, 100_000))).toMatchObject({ issue: null, pvp: "2.00" }); // total já sem a tesouraria
    expect(with_(shares(1, 100_000, 20_000), null)).toMatchObject({ issue: "shares", pvp: null });
    expect(with_(shares(1, 100_000, 100_000), capital(1, 100_000))).toMatchObject({ issue: "shares" });
  });

  it("código em minúsculas no cadastro serve", () => {
    expect(one(files({ securities: [`CNPJ_Companhia;Versao;Codigo_Negociacao\r\n${id(1)};1;tsta4\r\n${id(2)};1;TSTA3`] }))).toMatchObject({ company: "EMPRESA TESTE" });
  });

  it("código que falta no cadastro é achado pelas quatro letras, só se forem de uma empresa", () => {
    expect(one(files({ securities: [`CNPJ_Companhia;Versao;Codigo_Negociacao\r\n${id(1)};1;TSTA11`] }))).toMatchObject({ company: "EMPRESA TESTE", issue: null });
    expect(one(files({ securities: [`CNPJ_Companhia;Versao;Codigo_Negociacao\r\n${id(1)};1;TSTA11\r\n${id(2)};1;TSTA3`] }))).toMatchObject({ company: null, sector: null, issue: "register", pvp: null });
    expect(stockMarket(files(), new Map(), ["TSTA4"]).size).toBe(0); // sem preço na B3
  });

  it("balanço com mais de oito meses não serve", () => {
    const old = stockMarket(files(), new Map([["TSTA4", { ...quote("25.00"), date: "2100-06-15" }]]), ["TSTA4"]).get("TSTA4");
    expect(old).toMatchObject({ issue: "old", until: Q3, pvp: null, pl: null, roe: null });
  });

  it("pares: as outras do setor, uma ação por empresa, a mais negociada; o setor tem ao menos cinco", () => {
    const n = [1, 2, 3, 4, 5];
    const all = files({
      general: [["CNPJ_Companhia;Data_Referencia;Versao;Nome_Empresarial;Setor_Atividade", ...n.map((i) => `${id(i)};2099-01-01;1;E${i};${i % 2 ? "Emp. Adm. Part. - Máqs., Equip., Veíc. e Peças" : "Máquinas, Equipamentos, Veículos e Peças"}`)].join("\r\n")],
      securities: [["CNPJ_Companhia;Versao;Codigo_Negociacao", ...n.flatMap((i) => [`${id(i)};1;TST${i}3`, `${id(i)};1;TST${i}4`])].join("\r\n")],
      group: n.flatMap((i) => [equity(i, 1000), nine(i, 50, 50), year(i, i === 5 ? -100 : 100 * i)].flatMap(parseStockAccounts)),
      shares: [[SHARES, ...n.map((i) => shares(i, 100_000))].join("\r\n")], capital: [[CAPITAL, ...n.map((i) => capital(i, 100_000))].join("\r\n")],
    });
    // Patrimônio por ação 10: P/VP 1 a 5 pela mais negociada (final 3). Sem a própria: 2, 3, 4 e 5. A quinta tem prejuízo: sobram três P/L.
    // Lucro sobre o patrimônio das outras: 20, 30, 40 e −10.
    const prices = (volume = "100000.00") => new Map(n.flatMap((i) => [[`TST${i}3`, quote(`${i}0.00`, i === 5 ? volume : "100000.00")], [`TST${i}4`, quote("999.00", "99999.00")]] as const));
    expect(stockMarket(all, prices(), ["TST14"]).get("TST14")!.peers).toEqual({ count: 4, pvp: "3.50", pl: null, roe: "25.0" });
    expect(stockMarket(all, prices("99999.99"), ["TST13"]).get("TST13")!.peers).toBeNull();
    const none = { ...all, general: [all.general[0]!.replaceAll(/;(Emp|Máq)[^\r]*/g, ";Emp. Adm. Part. - Sem Setor Principal")] };
    expect(stockMarket(none, prices(), ["TST13"]).get("TST13")).toMatchObject({ sector: null, peers: null });
  });

  it("recusa arquivo em outro formato", () => {
    expect(() => parseStockAccounts("<html>")).toThrow(/fora do formato/);
    expect(() => parseStockAccounts(equity(1, 10).replaceAll(";REAL;", ";DOLAR;"))).toThrow(/fora do formato/);
    expect(() => stockMarket(files({ capital: ["a;b"] }), new Map([["TSTA4", quote("1.00")]]), ["TSTA4"])).toThrow(/fora do formato/);
  });

  it("cotação por lote vira preço de uma ação, sem arredondar", () => {
    const line = (lot: string) => `012099122912${"TSTA3".padEnd(12)}010${"TESTE".padEnd(12)}`.padEnd(108, "0") + "2500".padStart(13, "0").padEnd(102, "0") + lot.padEnd(20, "0") + "BRTESTACNOR0100";
    for (const [lot, price] of [["0000100", "0.25"], ["0010000", "0.0025"]]) expect(parseB3Prices(`00COTAHIST\r\n${line(lot!)}`).get("TSTA3")!.price).toBe(price);
  });
});
