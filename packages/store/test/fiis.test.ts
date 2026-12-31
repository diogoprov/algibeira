import { deflateRawSync } from "node:zlib";
import { analyzeFii } from "@finapp/core";
import { describe, expect, it } from "vitest";
import { followFii, loadFiis, refreshFiis, unzip } from "../src/fiis.js";
import { openStore } from "../src/schema.js";

// ⚠️ DADOS FICTÍCIOS (fundo TEST11, ano 2099), nos formatos da B3 e da CVM. Nenhum teste usa a internet.
function zip(files: Record<string, string>): Buffer {
  const [parts, index]: [Buffer[], Buffer[]] = [[], []];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const body = deflateRawSync(Buffer.from(text, "latin1"));
    const [local, central] = [Buffer.alloc(30), Buffer.alloc(46)];
    local.write("PK\x03\x04", "latin1"); local.writeUInt16LE(name.length, 26);
    central.write("PK\x01\x02", "latin1"); central.writeUInt16LE(8, 10); central.writeUInt32LE(body.length, 20); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(at, 42);
    parts.push(local, Buffer.from(name), body); index.push(central, Buffer.from(name));
    at += 30 + name.length + body.length;
  }
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1"); end.writeUInt16LE(index.length / 2, 10); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...index, end]);
}
const quotes = (day: string, cents: string) => zip({ "C.TXT": ["00COTAHIST", `01${day}12${"TEST11".padEnd(12)}010${"FII TESTE".padEnd(12)}`.padEnd(108, "0") + cents.padStart(13, "0").padEnd(122, "0") + "BRTESTCTF001001"].join("\r\n") });
const ASSETS = "Total_Investido;CRI;CRI_CRA;LCI;LCI_LCA;LIG;Letras_Hipotecarias;Direitos_Bens_Imoveis;Acoes_Sociedades_Atividades_FII;Cotas_Sociedades_Atividades_FII;FII;Obrigacoes_Aquisicao_Imoveis;Obrigacoes_Securitizacao_Recebiveis";
const navs = (year: string, ...rows: string[]) => zip({
  [`inf_mensal_fii_geral_${year}.csv`]: "CNPJ_Fundo_Classe;Codigo_ISIN\r\n11.111.111/0001-11;BRTESTCTF001\r\n22.222.222/0001-22;BRTESTCTF001",
  [`inf_mensal_fii_complemento_${year}.csv`]: ["CNPJ_Fundo_Classe;Data_Referencia;Versao;Valor_Patrimonial_Cotas;Patrimonio_Liquido;Valor_Ativo", ...rows.map((r) => `${r};1000;1200`)].join("\r\n"),
  [`inf_mensal_fii_ativo_passivo_${year}.csv`]: `CNPJ_Fundo_Classe;Data_Referencia;Versao;${ASSETS}\r\n11.111.111/0001-11;${year}-11-01;1;900;0;0;0;0;0;0;900;0;0;0;120;0`,
});
const quarter = (year: string, result: string, properties = "") => zip({
  [`inf_trimestral_fii_resultado_contabil_financeiro_${year}.csv`]: `CNPJ_Fundo_Classe;Data_Referencia;Versao;Rendimentos_Declarados;Resultado_Financeiro_Liquido_Acumulado\r\n11.111.111/0001-11;${result}`,
  [`inf_trimestral_fii_imovel_${year}.csv`]: `CNPJ_Fundo_Classe;Data_Referencia;Versao;Classe;Area;Percentual_Vacancia\r\n${properties}`,
});
const notice = (date: string, value: string) => `<D><InformeRendimentos><Provento><CodNegociacao>TEST11</CodNegociacao><Rendimento><DataBase>${date}</DataBase><ValorProvento>${value}</ValorProvento></Rendimento></Provento></InformeRendimentos></D>`;

const now = new Date("2099-12-27T12:00:00"); // domingo: sem pregão
function internet(over: Record<string, () => Response> = {}) {
  const urls: string[] = [];
  const ok = (b: Buffer | string) => () => new Response(new Uint8Array(Buffer.from(b)));
  const answers: Record<string, () => Response> = {
    "COTAHIST_D25122099": ok(quotes("20991225", "10000")), "COTAHIST_D25122098": ok(quotes("20981225", "8000")),
    "trimestral_fii_2098.zip": ok(quarter("2098", "2098-12-31;1;60;50")),
    "trimestral_fii_2099.zip": ok(quarter("2099", "2099-06-30;1;50;50", "11.111.111/0001-11;2099-09-30;1;Imóveis para renda acabados;100;0.05")),
    "mensal_fii_2098.zip": ok(navs("2098", "11.111.111/0001-11;2098-12-01;1;104")), "mensal_fii_2099.zip": ok(navs("2099", "11.111.111/0001-11;2099-11-01;1;105", "22.222.222/0001-22;2099-11-01;1;3")),
    "cnpjFundo=11111111000111": ok(JSON.stringify({ data: [
      { id: 9, status: "AC", dataEntrega: "10/12/2099 16:30" }, { id: 8, status: "CC", dataEntrega: "10/12/2099 16:00" },
      { id: 7, status: "AC", dataEntrega: "10/11/2099 16:30" }, { id: 1, status: "AC", dataEntrega: "10/01/2090 16:30" }] })),
    "cnpjFundo=22222222000122": ok(JSON.stringify({ data: [] })),
    "Documento?id=9": ok(notice("2099-12-10", "5")), "Documento?id=7": ok(notice("2099-11-10", "4.5")), ...over,
  };
  const get = async (url: string) => {
    urls.push(url);
    return (Object.entries(answers).find(([k]) => url.includes(k))?.[1] ?? (() => new Response("", { status: 404 })))();
  };
  return { urls, get };
}

describe("fundos imobiliários", () => {
  it("lê o .zip e recusa outro arquivo", () => {
    expect([...unzip(zip({ "a.txt": "olá", "b.txt": "x" }))].map(([n, b]) => [n, b.toString("latin1")])).toEqual([["a.txt", "olá"], ["b.txt", "x"]]);
    expect(() => unzip(Buffer.from("<html>"))).toThrow(/fora do formato/);
  });

  it("junta as fontes: último pregão, o CNPJ que paga e só avisos em vigor do período", async () => {
    const db = openStore(":memory:");
    followFii(db, "TEST11", true);
    const { urls, get } = internet();
    expect(await refreshFiis(db, get, now)).toEqual({ missing: [] });
    const [row] = loadFiis(db);
    expect(row).toMatchObject({ ticker: "TEST11", held: false, data: { price: "100.00", priceDate: "2099-12-25", priceYearAgo: "80.00" } });
    expect(analyzeFii(row!.data!)).toMatchObject({ yield: "9.50", pvp: "0.95", income: "9.05", pvpYearAgo: "0.77", change: "25.0" });
    expect(row!.data!.market).toMatchObject({ kind: "brick", debt: "10.0", peers: null, vacancy: { percent: "5.0", month: "2099-09" }, paidOut: { percent: "110.0", until: "2099-06" } });
    expect(urls.filter((u) => u.includes("downloadDocumento")).map((u) => u.split("id=")[1])).toEqual(["9", "7"]);
    const again = internet(); // o aviso já lido não é baixado de novo
    await refreshFiis(db, again.get, now);
    expect(again.urls.some((u) => u.includes("downloadDocumento"))).toBe(false);
    expect(loadFiis(db)).toEqual([row]);
  });

  it("código que não existe volta como não achado; falha no meio não grava nada", async () => {
    const db = openStore(":memory:");
    followFii(db, "TEST11", true);
    followFii(db, "NADA11", true);
    await expect(refreshFiis(db, internet({ "Documento?id=7": () => new Response("", { status: 500 }) }).get, now)).rejects.toThrow();
    expect(loadFiis(db).every((r) => r.data === null)).toBe(true);
    expect(await refreshFiis(db, internet().get, now)).toEqual({ missing: ["NADA11"] });
  });

  it("sem o informe trimestral, o resto continua", async () => {
    const db = openStore(":memory:");
    followFii(db, "TEST11", true);
    const none = () => new Response("", { status: 404 });
    expect(await refreshFiis(db, internet({ "trimestral_fii_2098.zip": none, "trimestral_fii_2099.zip": none }).get, now)).toEqual({ missing: [] });
    expect(loadFiis(db)[0]!.data!.market).toMatchObject({ kind: "brick", vacancy: null, paidOut: null });
  });

  it("sem fundo nenhum, não vai à internet", async () => {
    const { urls, get } = internet();
    expect(await refreshFiis(openStore(":memory:"), get, now)).toEqual({ missing: [] });
    expect(urls).toEqual([]);
  });

  it("os da carteira vêm da última posição; ETF com final 11 fica fora", () => {
    const db = openStore(":memory:");
    db.exec("INSERT INTO import_batch (id, source, file_hash, imported_at, parsed_count, inserted_count, conflict_count) VALUES (1, 'x', 'x', '2099-01-01', 0, 0, 0)");
    const add = db.prepare("INSERT INTO holding (account, month, as_of, name, value, import_batch_id) VALUES ('XP', ?, '2099-01-01', ?, '1', 1)");
    for (const [m, n] of [["2099-01", "VELH11 · Fundos Imobiliários"], ["2099-02", "TEST11 · Fundos Imobiliários"], ["2099-02", "ETFX11 · Ações"]]) add.run(m!, n!);
    expect(loadFiis(db)).toEqual([{ ticker: "TEST11", held: true, data: null }]);
  });
});
