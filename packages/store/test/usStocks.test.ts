import { describe, expect, it } from "vitest";
import { openStore } from "../src/schema.js";
import { loadPayers, loadUsStocks, refreshUsStocks, setCik, setPayer } from "../src/usStocks.js";

// ⚠️ DADOS FICTÍCIOS (empresa TSTU, ano 2099), no formato da SEC. Nenhum teste usa a internet.
function held() {
  const db = openStore(":memory:");
  db.exec("INSERT INTO import_batch VALUES (1, 'teste', 'x', '2099-01-01', 0, 0, 0, 0, NULL)");
  const add = db.prepare("INSERT INTO holding (account, month, as_of, name, quantity, price, value, currency, import_batch_id) VALUES ('Conta USD', ?, ?, ?, '1', ?, '20', ?, 1)");
  add.run("2099-10", "2099-10-31", "SOLD · SOLD COMPANY", "9", "USD");
  for (const name of ["TSTU · TEST COMPANY COM", "ETFX · TEST ETF", "Caixa"]) add.run("2099-11", "2099-11-30", name, "20", "USD");
  return db;
}
const annual = (val: number, unit = "USD") => ({ units: { [unit]: [{ start: "2098-10-01", end: "2099-09-30", val, form: "10-K", filed: "2099-10-30" }] } });
const facts = { facts: { "us-gaap": { StockholdersEquity: annual(1000), NetIncomeLoss: annual(200), WeightedAverageNumberOfDilutedSharesOutstanding: annual(100, "shares") } } };
function sec(over: Record<string, unknown> = {}) {
  const urls: string[] = [];
  const answers: Record<string, unknown> = { submissions: { name: "TEST COMPANY", tickers: ["TSTU"], sicDescription: "Testing" }, companyfacts: facts, ...over };
  return { urls, get: async (url: string) => {
    urls.push(url);
    const a = Object.entries(answers).find(([k]) => url.includes(k))![1];
    return typeof a === "number" ? new Response("", { status: a }) : Response.json(a);
  } };
}

describe("ações americanas", () => {
  it("só busca as que têm número da SEC, e o preço vem do último extrato", async () => {
    const db = held();
    expect(loadUsStocks(db).map((r) => [r.ticker, r.cik, r.data])).toEqual([["ETFX", null, null], ["TSTU", null, null]]);
    setCik(db, "TSTU", "123");
    const { urls, get } = sec();
    await refreshUsStocks(db, get);
    expect(urls).toEqual(["https://data.sec.gov/submissions/CIK0000000123.json", "https://data.sec.gov/api/xbrl/companyfacts/CIK0000000123.json"]);
    expect(loadUsStocks(db)[1]).toMatchObject({ name: "TEST COMPANY COM", data: { price: "20", priceDate: "2099-11-30", pvp: "2.00", pl: "10.00", dividends: null } });
    setCik(db, "TSTU", "");
    expect(loadUsStocks(db)[1]).toMatchObject({ cik: null, data: null });
  });

  it("número que não existe explica; site fora do ar não muda o que estava gravado", async () => {
    const db = held();
    setCik(db, "TSTU", "123");
    await refreshUsStocks(db, sec().get);
    const before = loadUsStocks(db);
    await expect(refreshUsStocks(db, sec({ companyfacts: 503 }).get)).rejects.toThrow(/fora do ar/);
    expect(loadUsStocks(db)).toEqual(before);
    await expect(refreshUsStocks(db, sec({ companyfacts: 404 }).get)).rejects.toThrow(/fora do ar/); // o que já veio não some da SEC
    expect(loadUsStocks(db)).toEqual(before);
    setCik(db, "TSTU", "124");
    await refreshUsStocks(db, sec({ submissions: 404, companyfacts: 404 }).get);
    expect(loadUsStocks(db)[1]!.data!.issue).toBe("register");
  });

  it("número trocado durante a busca: o resultado do anterior não é gravado", async () => {
    const db = held();
    setCik(db, "TSTU", "123");
    const { get } = sec();
    await refreshUsStocks(db, async (url) => {
      if (url.includes("companyfacts")) setCik(db, "TSTU", "124");
      return get(url);
    });
    expect(loadUsStocks(db)[1]).toMatchObject({ cik: "0000000124", data: null });
  });

  it("desdobramento depois do balanço, visto nos extratos: o número de ações do balanço não serve", async () => {
    for (const [quantity, price, issue] of [["0.25", "80", "shares"], ["8", "2.5", "shares"], ["0.25", "19", null], ["1", "50", null]] as const) {
      const db = held();
      setCik(db, "TSTU", "123");
      db.prepare("INSERT INTO holding (account, month, as_of, name, quantity, price, value, currency, import_batch_id) VALUES ('Conta USD', '2099-09', '2099-09-30', 'TSTU · TEST COMPANY COM', ?, ?, '20', 'USD', 1)").run(quantity, price);
      await refreshUsStocks(db, sec().get);
      expect(loadUsStocks(db)[1]!.data!.issue).toBe(issue); // comprar mais, ou só cair de preço, não é desdobramento
    }
  });

  it("recusa número errado e ação que não está no extrato", () => {
    const db = held();
    for (const cik of ["12a", "12345678901", "0"]) expect(() => setCik(db, "TSTU", cik)).toThrow(/algarismos/);
    expect(() => setCik(db, "SOLD", "1")).toThrow(/não está no último extrato/);
  });

  it("marca e desmarca a empresa que também paga o usuário", () => {
    const db = held();
    setPayer(db, "TSTU EUA", true);
    setPayer(db, "TSTU EUA", true);
    expect(loadPayers(db)).toEqual(["TSTU EUA"]);
    setPayer(db, "TSTU EUA", false);
    expect(loadPayers(db)).toEqual([]);
    expect(() => setPayer(db, "x%", true)).toThrow(/Não reconheci/);
  });
});
