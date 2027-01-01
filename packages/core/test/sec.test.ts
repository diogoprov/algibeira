import { describe, expect, it } from "vitest";
import { readSec, secStock } from "../src/sec.js";

// ⚠️ DADOS FICTÍCIOS (empresa TSTU, anos 2098 e 2099), no formato da SEC.
const company = { name: "TEST COMPANY INC", tickers: ["TSTU", "TSTUB"], sicDescription: "Services-Testing" };
type Fact = { start?: string; end: string; val: number; form: string; filed: string };
const f = (start: string | null, end: string, val: number, filed = "2099-10-30", form = "10-Q"): Fact => ({ ...(start && { start }), end, val, form, filed });
const year = (now: number, whole: number, before: number) => [f("2098-01-01", "2098-12-31", whole, "2099-02-10", "10-K"), f("2098-01-01", "2098-09-30", before), f("2099-01-01", "2099-09-30", now), f("2099-07-01", "2099-09-30", 1)];
const base = {
  StockholdersEquity: [f(null, "2098-12-31", 900), f(null, "2099-09-30", 1000)],
  NetIncomeLoss: year(150, 180, 130), // 12 meses: 200
  WeightedAverageNumberOfDilutedSharesOutstanding: [f("2099-01-01", "2099-09-30", 90), f("2099-07-01", "2099-09-30", 100)],
  PaymentsOfDividends: year(30, 40, 20), // 12 meses: 50
};
const facts = (over: Record<string, Fact[] | undefined> = {}, dei: Record<string, Fact[]> = {}) => {
  const tags = (list: Record<string, Fact[] | undefined>) => Object.fromEntries(Object.entries(list).filter(([, v]) => v).map(([k, v]) => [k, { units: { [/Shares/.test(k) ? "shares" : "USD"]: v } }]));
  return { facts: { "us-gaap": tags({ ...base, ...over }), dei: tags(dei) } };
};
const stock = (data: unknown, price = "20", date = "2099-11-30", who: unknown = company) => secStock("TSTU", readSec("TSTU", who, data), price, date);

describe("ações americanas", () => {
  it("calcula os números pelo balanço da SEC e pelo preço do extrato", () => {
    // 100 ações a 20 = 2.000. P/VP 2; P/L 10; lucro sobre patrimônio 20%; dividendos 2,5% e 25% do lucro.
    expect(stock(facts())).toEqual({
      ticker: "TSTU", company: "TEST COMPANY INC", sector: "Services-Testing", currency: "USD", price: "20", priceDate: "2099-11-30", until: "2099-09-30", issue: null,
      equity: "1000.00", profit: "200.00", pvp: "2.00", pl: "10.00", roe: "20.0", dividends: "50.00", yield: "2.5", payout: "25", peers: null,
    });
  });

  it("balanço anual: o ano já soma 12 meses", () => {
    const annual = [f("2098-10-01", "2099-09-30", 250, "2099-10-30", "10-K")];
    expect(stock(facts({ NetIncomeLoss: annual, PaymentsOfDividends: annual }))).toMatchObject({ profit: "250.00", dividends: "250.00", payout: "100" });
  });

  it("valor corrigido: vale o último entregue, e só dos balanços", () => {
    const equity = [f(null, "2099-09-30", 1000), f(null, "2099-09-30", 500, "2099-12-01", "10-Q/A"), f(null, "2099-09-30", 7, "2099-12-20", "DEF 14A")];
    expect(stock(facts({ StockholdersEquity: equity }))).toMatchObject({ equity: "500.00" });
  });

  it("número da capa do balanço vale mais que a média do trimestre, se os dois batem", () => {
    const cover = (n: number, end = "2099-10-25") => ({ EntityCommonStockSharesOutstanding: [f(null, end, n)] });
    expect(stock(facts({}, cover(95)))).toMatchObject({ pvp: "1.90", issue: null });
    expect(stock(facts({}, cover(200)))).toMatchObject({ pvp: null, pl: null, yield: null, roe: "20.0", payout: "25", issue: "shares" }); // desdobrou depois
    expect(stock(facts({}, cover(500, "2011-05-31")))).toMatchObject({ pvp: "2.00" }); // parou de informar
    expect(stock(facts({ WeightedAverageNumberOfDilutedSharesOutstanding: undefined }))).toMatchObject({ pvp: null, issue: "shares" });
  });

  it("valor muito abaixo do que circula na bolsa: as ações contadas são de outro tipo", () => {
    expect(stock(facts({}, { EntityPublicFloat: [f(null, "2099-06-30", 1500)] }))).toMatchObject({ pvp: "2.00" });
    expect(stock(facts({}, { EntityPublicFloat: [f(null, "2099-06-30", 90_000)] }))).toMatchObject({ pvp: null, issue: "shares" });
  });

  it("sem dividendo informado fica sem dado; prejuízo e patrimônio negativo não dão P/L nem P/VP", () => {
    expect(stock(facts({ PaymentsOfDividends: undefined }))).toMatchObject({ dividends: null, yield: null, payout: null, pl: "10.00" });
    expect(stock(facts({ NetIncomeLoss: year(-150, 30, 10) }))).toMatchObject({ profit: "-130.00", pl: null, payout: null });
    expect(stock(facts({ StockholdersEquity: [f(null, "2099-09-30", -5)] }))).toMatchObject({ pvp: null, roe: null });
  });

  it("empresa que troca o nome da conta entre o anual e o trimestral: junta, se os nomes não se contradizem", () => {
    const [whole, before, now] = year(30, 40, 20);
    const split = { PaymentsOfDividends: [whole!, before!], PaymentsOfOrdinaryDividends: [now!] };
    expect(stock(facts(split))).toMatchObject({ dividends: "50.00" });
    expect(stock(facts({ ...split, PaymentsOfOrdinaryDividends: [now!, { ...before!, val: 15 }] }))).toMatchObject({ dividends: null });
    const profit = { NetIncomeLoss: base.NetIncomeLoss.slice(0, 2), NetIncomeLossAvailableToCommonStockholdersBasic: base.NetIncomeLoss.slice(1) };
    expect(stock(facts(profit))).toMatchObject({ profit: "200.00" });
  });

  it("empresa com ações preferenciais: o lucro é o que sobra às comuns, e dividendo que mistura as duas não vale", () => {
    const common = { NetIncomeLossAvailableToCommonStockholdersBasic: year(90, 120, 80) }; // 12 meses: 130, de um lucro de 200
    expect(stock(facts(common))).toMatchObject({ profit: "130.00", dividends: null, payout: null });
    expect(stock(facts({ ...common, PaymentsOfDividendsCommonStock: year(15, 20, 10) }))).toMatchObject({ dividends: "25.00", payout: "19" });
  });

  it("diz por que falta: outra empresa, balanço incompleto ou velho", () => {
    expect(stock(facts(), "20", "2099-11-30", { ...company, tickers: ["OTHR"] })).toMatchObject({ issue: "register", company: "TEST COMPANY INC", equity: null });
    expect(stock({ facts: { "ifrs-full": {} } })).toMatchObject({ issue: "report", until: null });
    expect(stock(facts({ NetIncomeLoss: [f("2099-01-01", "2099-09-30", 5)] }))).toMatchObject({ issue: "report" });
    expect(stock(facts(), "20", "2100-11-30")).toMatchObject({ issue: "old", until: "2099-09-30", equity: null });
  });
});
