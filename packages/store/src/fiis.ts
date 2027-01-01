import type { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import { createInflateRaw, inflateRawSync } from "node:zlib";
import { type CvmReports, type FiiData, fiiMarket, type FiiPayment, parseB3Prices, parseCvmNavs, parseFiiPayment, today } from "@finapp/core";

// Fundos imobiliários da carteira e os que o usuário acompanha. Só vai à internet quando ele clica.
// Preço (B3) e valor patrimonial (CVM) vêm em arquivos com todos os fundos do mercado. Os avisos de
// rendimento são pedidos fundo a fundo, pelo CNPJ: por eles, a B3 pode saber quais fundos foram consultados.
const B3 = "https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_D";
const CVM = "https://dados.cvm.gov.br/dados/FII/DOC/INF_MENSAL/DADOS/inf_mensal_fii_";
const CVM_QUARTER = "https://dados.cvm.gov.br/dados/FII/DOC/INF_TRIMESTRAL/DADOS/inf_trimestral_fii_";
const FNET = "https://fnet.bmfbovespa.com.br/fnet/publico/";

export type Get = (url: string) => Promise<Response>;
const download: Get = (url) => fetch(url, { signal: AbortSignal.timeout(20_000), headers: { "user-agent": "Mozilla/5.0" } });

const FOLLOW = "fii-follow/";
const DATA = "fii-data/";
export class FiiError extends Error {}

export interface FiiRow {
  ticker: string;
  held: boolean; // está na última posição importada de alguma corretora
  data: FiiData | null; // null = ainda não buscado, ou não encontrado
}

function heldTickers(db: DatabaseSync): string[] {
  const rows = db.prepare("SELECT DISTINCT name FROM holding AS h WHERE month = (SELECT max(month) FROM holding WHERE account = h.account)").all() as { name: string }[];
  return rows.flatMap(({ name }) => (/^([A-Z]{4}11) · Fundos Imobiliários$/.exec(name)?.[1] ?? []));
}

export const names = (db: DatabaseSync, prefix: string) =>
  db.prepare("SELECT name, value FROM setting WHERE name LIKE ? ORDER BY name").all(`${prefix}%`) as { name: string; value: string }[];

export function loadFiis(db: DatabaseSync): FiiRow[] {
  const held = new Set(heldTickers(db));
  const data = new Map(names(db, DATA).map((r) => [r.name.slice(DATA.length), JSON.parse(r.value) as FiiData]));
  const tickers = new Set([...held, ...names(db, FOLLOW).map((r) => r.name.slice(FOLLOW.length))]);
  return [...tickers].sort().map((ticker) => ({ ticker, held: held.has(ticker), data: data.get(ticker) ?? null }));
}

export function followFii(db: DatabaseSync, ticker: string, follow: boolean): void {
  if (!/^[A-Z]{4}11$/.test(ticker)) throw new FiiError("Use o código do fundo, como ABCD11.");
  if (follow) db.prepare("INSERT OR IGNORE INTO setting (name, value) VALUES (?, '1')").run(FOLLOW + ticker);
  else db.prepare("DELETE FROM setting WHERE name = ?").run(FOLLOW + ticker);
}

// Arquivos de um .zip, ainda comprimidos, pelo índice que fica no fim dele.
function* entries(zip: Buffer): Generator<{ name: string; body: Buffer; stored: boolean }> {
  const end = zip.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
  if (end === -1) throw new Error("arquivo .zip fora do formato");
  let at = zip.readUInt32LE(end + 16);
  for (let n = zip.readUInt16LE(end + 10); n > 0; n--) {
    const [method, size, nameLength, extra, comment, start] = [zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 20), zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 42)];
    const from = start + 30 + zip.readUInt16LE(start + 26) + zip.readUInt16LE(start + 28);
    yield { name: zip.toString("latin1", at + 46, at + 46 + nameLength), body: zip.subarray(from, from + size), stored: method === 0 };
    at += 46 + nameLength + extra + comment;
  }
}

export function unzip(zip: Buffer): Map<string, Buffer> {
  return new Map([...entries(zip)].map(({ name, body, stored }) => [name, stored ? body : inflateRawSync(body)]));
}

// Um .csv de um .zip em pedaços de linhas inteiras, cada um com o cabeçalho: há arquivos de 170 MB, que não cabem bem na memória.
export async function* csvPieces(zip: Buffer, name: string, size = 8_000_000): AsyncGenerator<string> {
  const entry = [...entries(zip)].find((e) => e.name === name);
  if (entry === undefined) throw new Error("arquivo da CVM fora do formato");
  const source = entry.stored ? Readable.from([entry.body]) : Readable.from([entry.body]).pipe(createInflateRaw({ chunkSize: 1_000_000 }));
  let [head, text] = ["", ""];
  for await (const chunk of source) {
    text += (chunk as Buffer).toString("latin1");
    if (text.length < size) continue;
    const cut = text.lastIndexOf("\n") + 1;
    if (cut === 0) continue;
    yield head + text.slice(0, cut);
    head ||= text.slice(0, text.indexOf("\n") + 1);
    text = text.slice(cut);
  }
  if (text !== "" || head === "") yield head + text;
}

export async function readBytes(get: Get, url: string): Promise<Buffer | null> {
  const r = await get(url);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`resposta ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

async function readZip(get: Get, url: string): Promise<Map<string, string> | null> {
  const zip = await readBytes(get, url);
  return zip && new Map([...unzip(zip)].map(([name, body]) => [name, body.toString("latin1")]));
}

const shiftDay = (day: string, by: number) => new Date(Date.parse(day) + by * 86_400_000).toISOString().slice(0, 10);

// Último pregão até `day`: fim de semana e feriado não têm arquivo.
export async function readPrices(get: Get, day: string) {
  for (let back = 0; back < 10; back++) {
    const [y, m, d] = shiftDay(day, -back).split("-");
    const files = await readZip(get, `${B3}${d}${m}${y}.ZIP`);
    if (files) return parseB3Prices([...files.values()][0] ?? "");
  }
  throw new Error("nenhum pregão recente na B3");
}

async function readPayments(get: Get, cnpj: string, ticker: string, since: string, known: readonly FiiPayment[]): Promise<FiiPayment[]> {
  const query = `d=1&s=0&l=40&o%5B0%5D%5BdataEntrega%5D=desc&tipoFundo=1&idCategoriaDocumento=14&idTipoDocumento=41&idEspecieDocumento=0&cnpjFundo=${cnpj}&isSession=false`;
  const r = await get(`${FNET}pesquisarGerenciadorDocumentosDados?${query}`);
  if (!r.ok) throw new Error(`resposta ${r.status}`);
  const { data } = (await r.json()) as { data?: { id?: unknown; status?: unknown; dataEntrega?: unknown }[] };
  if (!Array.isArray(data)) throw new Error("lista de avisos fora do formato");
  const result: FiiPayment[] = [];
  for (const { id, status, dataEntrega } of data) {
    const date = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(String(dataEntrega));
    if (!Number.isInteger(id) || !date) throw new Error("lista de avisos fora do formato");
    if (status !== "AC" || `${date[3]}-${date[2]}-${date[1]}` < since) continue; // AC = em vigor; os outros foram cancelados
    const old = known.find((p) => p.id === id);
    if (old) {
      result.push(old);
      continue;
    }
    const xml = await get(`${FNET}downloadDocumento?id=${String(id)}`);
    if (!xml.ok) throw new Error(`resposta ${xml.status}`);
    const payment = parseFiiPayment(await xml.text(), id as number, ticker);
    if (payment) result.push(payment);
  }
  return result;
}

// Busca tudo antes de gravar. Devolve os fundos que não achou: os dados antigos deles ficam como estavam.
export async function refreshFiis(db: DatabaseSync, get: Get = download, now = new Date()): Promise<{ missing: string[] }> {
  const rows = loadFiis(db);
  if (rows.length === 0) return { missing: [] };
  const on = today(now);
  const yearAgo = `${Number(on.slice(0, 4)) - 1}${on.slice(4)}`.replace("-02-29", "-02-28");
  const prices = await readPrices(get, on);
  const before = await readPrices(get, yearAgo);
  const isins = new Set(rows.flatMap((r) => prices.get(r.ticker)?.isin ?? []));

  // ISIN → CNPJ → valores patrimoniais, do ano passado e deste (que não existe nos primeiros meses).
  const navs = new Map<string, Map<string, FiiData["navs"]>>();
  const reports: CvmReports = { general: [], complement: [], assets: [], results: [], properties: [] };
  for (const year of [yearAgo.slice(0, 4), on.slice(0, 4)]) {
    const [files, quarter] = await Promise.all([readZip(get, `${CVM}${year}.zip`), readZip(get, `${CVM_QUARTER}${year}.zip`)]);
    const keep = (list: string[], text: string | undefined) => void (text !== undefined && list.push(text));
    keep(reports.results, quarter?.get(`inf_trimestral_fii_resultado_contabil_financeiro_${year}.csv`));
    keep(reports.properties, quarter?.get(`inf_trimestral_fii_imovel_${year}.csv`));
    if (!files) continue;
    keep(reports.general, files.get(`inf_mensal_fii_geral_${year}.csv`));
    keep(reports.complement, files.get(`inf_mensal_fii_complemento_${year}.csv`));
    keep(reports.assets, files.get(`inf_mensal_fii_ativo_passivo_${year}.csv`));
    const file = (kind: string) => files.get(`inf_mensal_fii_${kind}_${year}.csv`) ?? "";
    for (const [isin, funds] of parseCvmNavs(file("geral"), file("complemento"), isins)) {
      const known = navs.get(isin) ?? new Map<string, FiiData["navs"]>();
      for (const [cnpj, list] of funds) known.set(cnpj, [...(known.get(cnpj) ?? []), ...list]);
      navs.set(isin, known);
    }
  }

  const market = fiiMarket(reports, prices);

  const found: FiiData[] = [];
  const missing: string[] = [];
  const readOne = async (row: FiiRow) => {
    const quote = prices.get(row.ticker);
    const funds = quote && navs.get(quote.isin);
    if (!quote || !funds) return void missing.push(row.ticker);
    const options = [];
    for (const [cnpj, list] of funds) {
      options.push({ ...(market.has(cnpj) && { market: market.get(cnpj)! }), navs: list, payments: await readPayments(get, cnpj, row.ticker, shiftDay(yearAgo, -45), row.data?.payments ?? []) });
    }
    // Dois CNPJs com o mesmo ISIN: o certo é o que avisa rendimento com este código. Sem isso, não adivinha.
    const own = options.length === 1 ? options : options.filter((o) => o.payments.length > 0);
    if (own.length !== 1) return void missing.push(row.ticker);
    found.push({ ticker: row.ticker, name: quote.name, priceDate: quote.date, price: quote.price, priceYearAgo: before.get(row.ticker)?.price ?? null, ...own[0]! });
  };
  // Quatro fundos por vez, para não sobrecarregar o serviço.
  const queue = [...rows];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let row = queue.shift(); row; row = queue.shift()) await readOne(row);
  }));

  const save = db.prepare("INSERT INTO setting (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value");
  db.exec("BEGIN");
  try {
    for (const d of found) save.run(DATA + d.ticker, JSON.stringify(d));
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return { missing: missing.sort() };
}
