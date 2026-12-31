import { describe, expect, it } from "vitest";
import { openStore } from "../src/schema.js";
import { followStock, loadStocks, refreshStocks } from "../src/stocks.js";
import { zip } from "./zip.js";

// ⚠️ DADOS FICTÍCIOS (empresa TSTA, ano 2099), nos formatos da B3 e da CVM. Nenhum teste usa a internet.
const C = "11.111.111/0001-11";
const quotes = zip({ "C.TXT": ["00COTAHIST", `012099122512${"TSTA3".padEnd(12)}010${"TESTE".padEnd(12)}`.padEnd(108, "0") + "2500".padStart(13, "0").padEnd(122, "0") + "BRTSTAACNOR0100"].join("\r\n") });
const register = zip({
  "fca_cia_aberta_geral_2099.csv": `CNPJ_Companhia;Data_Referencia;Versao;Nome_Empresarial;Setor_Atividade\r\n${C};2099-01-01;1;EMPRESA TESTE;Bancos`,
  "fca_cia_aberta_valor_mobiliario_2099.csv": `CNPJ_Companhia;Codigo_Negociacao\r\n${C};TSTA3`,
});
const capital = zip({ "fre_cia_aberta_capital_social_2099.csv": `CNPJ_Companhia;Data_Referencia;Versao;Tipo_Capital;Data_Autorizacao_Aprovacao;Quantidade_Total_Acoes\r\n${C};2099-12-31;1;Capital Emitido;2099-01-01;1000`, "fre_cia_aberta_capital_social_classe_acao_2099.csv": "outro" });
const HEAD = "CNPJ_CIA;DT_REFER;VERSAO;MOEDA;ESCALA_MOEDA";
// Balanço de `end`: patrimônio 10.000, e o lucro de cada período.
function report(kind: "dfp" | "itr", year: string, end: string, profits: [start: string, end: string, value: number][]) {
  const name = (part: string) => `${kind}_cia_aberta_${part}_${year}.csv`;
  const equity = `${HEAD};DT_FIM_EXERC;CD_CONTA;DS_CONTA;VL_CONTA\r\n${C};${end};1;REAL;UNIDADE;${end};2.03;Patrimônio Líquido Consolidado;10000`;
  const profit = [`${HEAD};DT_INI_EXERC;DT_FIM_EXERC;CD_CONTA;DS_CONTA;VL_CONTA`, ...profits.map(([s, e, v]) => `${C};${end};1;REAL;UNIDADE;${s};${e};3.11;Lucro/Prejuízo Consolidado do Período;${v}`)].join("\r\n");
  // Metade do lucro vira dividendo: sai do patrimônio e aparece na divisão da riqueza.
  const dividends = (code: string, sign: string, column = "") => [`${HEAD};DT_INI_EXERC;DT_FIM_EXERC;${column && "COLUNA_DF;"}CD_CONTA;DS_CONTA;VL_CONTA`, ...profits.map(([s, e, v]) => `${C};${end};1;REAL;UNIDADE;${s};${e};${column}${code};Dividendos;${sign}${v / 2}`)].join("\r\n");
  const [declared, added] = [dividends("5.04.06", "-", "Patrimônio Líquido;"), dividends("7.08.04.02", "")];
  const none = (text: string) => text.split("\r\n")[0]!;
  return zip({
    [name("BPP_con")]: equity, [name("DRE_con")]: profit, [name("BPP_ind")]: none(equity), [name("DRE_ind")]: none(profit), [name("BPA_con")]: "não serve",
    [name("DMPL_con")]: declared, [name("DVA_con")]: added, [name("DMPL_ind")]: none(declared), [name("DVA_ind")]: none(added),
    ...Object.fromEntries(["DFC_MD_con", "DFC_MI_con", "DFC_MD_ind", "DFC_MI_ind"].map((p) => [name(p), none(added)])),
    [name("composicao_capital")]: `CNPJ_CIA;DT_REFER;VERSAO;QT_ACAO_TOTAL_CAP_INTEGR;QT_ACAO_TOTAL_TESOURO\r\n${C};${end};1;1000;0`,
  });
}
const now = new Date("2099-12-27T12:00:00"); // domingo: sem pregão
function internet(over: Record<string, Buffer | number> = {}) {
  const urls: string[] = [];
  const answers: Record<string, Buffer | number> = {
    COTAHIST_D25122099: quotes, "fca_cia_aberta_2099": register, "fre_cia_aberta_2099": capital,
    "dfp_cia_aberta_2098": report("dfp", "2098", "2098-12-31", [["2098-01-01", "2098-12-31", 3000]]),
    "itr_cia_aberta_2099": report("itr", "2099", "2099-09-30", [["2098-01-01", "2098-09-30", 2000], ["2099-01-01", "2099-09-30", 4000]]), ...over,
  };
  return { urls, get: async (url: string) => {
    urls.push(url);
    const a = Object.entries(answers).find(([k]) => url.includes(k))?.[1] ?? 404;
    return typeof a === "number" ? new Response("", { status: a }) : new Response(new Uint8Array(a));
  } };
}
const following = (...tickers: string[]) => {
  const db = openStore(":memory:");
  for (const t of tickers) followStock(db, t, true);
  return db;
};

describe("ações brasileiras", () => {
  it("junta as fontes: último pregão, cadastro, balanços e capital", async () => {
    const db = following("TSTA3");
    const { urls, get } = internet();
    expect(await refreshStocks(db, get, now)).toEqual({ missing: [] });
    // Por ação: patrimônio 10; lucro de 12 meses 3.000 + 4.000 − 2.000 = 5.000, ou 5.
    expect(loadStocks(db)).toEqual([{ ticker: "TSTA3", held: false, data: expect.objectContaining({ company: "EMPRESA TESTE", priceDate: "2099-12-25", until: "2099-09-30", pvp: "2.50", pl: "5.00", roe: "50.0", dividends: "2500.00", yield: "10.0", payout: "50", issue: null }) }]);
    expect(urls.every((u) => /^https:\/\/(bvmf\.bmfbovespa\.com\.br|dados\.cvm\.gov\.br)\//.test(u) && !u.includes("TSTA"))).toBe(true); // ninguém fica sabendo quais ações
  });

  it("no começo do ano, usa os arquivos do ano anterior", async () => {
    const db = following("TSTA3");
    const { get } = internet({ COTAHIST_D15012100: quotes });
    await refreshStocks(db, get, new Date("2100-01-15T12:00:00"));
    expect(loadStocks(db)[0]!.data).toMatchObject({ pvp: "2.50", pl: "5.00" });
  });

  it("código que não existe volta como não achado; falha no meio não grava nada", async () => {
    const db = following("TSTA3", "NADA3");
    await expect(refreshStocks(db, internet({ "fre_cia_aberta_2099": 500 }).get, now)).rejects.toThrow();
    for (const gone of ["fca_cia_aberta_2099", "fre_cia_aberta_2099", "itr_cia_aberta_2099", "dfp_cia_aberta_2098"]) await expect(refreshStocks(db, internet({ [gone]: 404 }).get, now)).rejects.toThrow(/fora do ar/);
    expect(loadStocks(db).every((r) => r.data === null)).toBe(true);
    expect(await refreshStocks(db, internet().get, now)).toEqual({ missing: ["NADA3"] });
  });

  it("os da carteira vêm da última posição; sem ação para buscar, não vai à internet", async () => {
    const db = openStore(":memory:");
    db.exec("INSERT INTO import_batch (id, source, file_hash, imported_at, parsed_count, inserted_count, conflict_count) VALUES (1, 'x', 'x', '2099-01-01', 0, 0, 0)");
    const add = db.prepare("INSERT INTO holding (account, month, as_of, name, value, import_batch_id) VALUES ('XP', ?, '2099-01-01', ?, '1', 1)");
    for (const [m, n] of [["2099-01", "VELH3 · Ações"], ["2099-02", "ETFX11 · Ações"], ["2099-02", "FUND11 · Fundos Imobiliários"]]) add.run(m!, n!);
    expect(loadStocks(db)).toEqual([{ ticker: "ETFX11", held: true, data: null }]);
    const { urls, get } = internet();
    expect(await refreshStocks(db, get, now)).toEqual({ missing: [] });
    expect(urls).toEqual([]);
    expect(() => followStock(db, "TEST11", true)).toThrow(/ABCD3/);
  });
});
