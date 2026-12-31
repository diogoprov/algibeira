import type { DatabaseSync } from "node:sqlite";
import { parseStockAccounts, SHARE, type StockData, type StockFiles, stockMarket, today } from "@finapp/core";
import { csvPieces, type Get, names, readBytes, readPrices } from "./fiis.js";

// Ações brasileiras da carteira e as que o usuário acompanha. Só vai à internet quando ele clica, e só baixa arquivos com
// todas as empresas: nem a B3 nem a CVM ficam sabendo quais ações interessam.
const CVM = "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/";
// Os balanços do ano têm uns 30 MB: numa conexão lenta, demoram.
const download: Get = (url) => fetch(url, { signal: AbortSignal.timeout(180_000), headers: { "user-agent": "Mozilla/5.0" } });

const FOLLOW = "stock-follow/";
const DATA = "stock-data/";
export class StockError extends Error {}

export interface StockRow {
  ticker: string;
  held: boolean; // está na última posição importada de alguma corretora
  data: StockData | null; // null = ainda não buscada, não encontrada, ou não é ação (ETF, unit)
}

export function loadStocks(db: DatabaseSync): StockRow[] {
  const positions = db.prepare("SELECT DISTINCT name FROM holding AS h WHERE month = (SELECT max(month) FROM holding WHERE account = h.account)").all() as { name: string }[];
  const held = new Set(positions.flatMap(({ name }) => /^([A-Z][A-Z0-9]{3}\d{1,2}) · Ações$/.exec(name)?.[1] ?? []));
  const data = new Map(names(db, DATA).map((r) => [r.name.slice(DATA.length), JSON.parse(r.value) as StockData]));
  const tickers = new Set([...held, ...names(db, FOLLOW).map((r) => r.name.slice(FOLLOW.length))]);
  return [...tickers].sort().map((ticker) => ({ ticker, held: held.has(ticker), data: data.get(ticker) ?? null }));
}

export function followStock(db: DatabaseSync, ticker: string, follow: boolean): void {
  if (!SHARE.test(ticker)) throw new StockError("Use o código da ação, como ABCD3 ou ABCD4. ETFs, units e BDRs ficam de fora.");
  if (follow) db.prepare("INSERT OR IGNORE INTO setting (name, value) VALUES (?, '1')").run(FOLLOW + ticker);
  else db.prepare("DELETE FROM setting WHERE name = ?").run(FOLLOW + ticker);
}

// Busca tudo antes de gravar. Devolve as ações sem preço na B3: os dados antigos delas ficam como estavam.
export async function refreshStocks(db: DatabaseSync, get: Get = download, now = new Date()): Promise<{ missing: string[] }> {
  const tickers = loadStocks(db).map((r) => r.ticker).filter((t) => SHARE.test(t));
  if (tickers.length === 0) return { missing: [] };
  const on = today(now);
  const year = Number(on.slice(0, 4));
  const prices = await readPrices(get, on);

  const files: StockFiles = { general: [], securities: [], group: [], own: [], shares: [], capital: [] };
  // Até junho, muitas empresas ainda não entregaram nada do ano: valem também os arquivos de antes.
  const early = Number(on.slice(5, 7)) <= 6;
  // O arquivo do ano pode ainda não existir; o anual sai no começo do ano seguinte. Outro que falte é falha do site: sem ele, os
  // números bons já gravados seriam trocados por "sem dado".
  const mayMiss = (kind: string, of: number) => (early && of === year) || (kind === "DFP" && of >= (early ? year - 1 : year));
  // Um pedaço por vez, já separando o que serve: abertos juntos, passam de 1 GB.
  const read = async (kind: "FCA" | "FRE" | "DFP" | "ITR", of: number, parts: Record<string, (text: string) => void>) => {
    const zip = await readBytes(get, `${CVM}${kind}/DADOS/${kind.toLowerCase()}_cia_aberta_${of}.zip`);
    if (zip === null) {
      if (mayMiss(kind, of)) return;
      throw new Error("site da CVM fora do ar");
    }
    for (const [part, use] of Object.entries(parts)) {
      for await (const text of csvPieces(zip, `${kind.toLowerCase()}_cia_aberta_${part}_${of}.csv`)) use(text);
    }
  };
  const into = (list: string[]) => (text: string) => void list.push(text);
  // A cópia solta o texto: um recorte dele, mesmo curto, manteria o pedaço de 8 MB inteiro na memória.
  const accounts = (list: StockFiles["group"]) => (text: string) => { for (const a of structuredClone(parseStockAccounts(text))) list.push(a); };
  // Patrimônio, lucro e os três demonstrativos com dividendos; o de caixa vem em dois arquivos, conforme o método da empresa.
  const statements = ["BPP", "DRE", "DMPL", "DVA", "DFC_MD", "DFC_MI"].flatMap((s) => [[`${s}_con`, accounts(files.group)], [`${s}_ind`, accounts(files.own)]] as const);
  const balances = { ...Object.fromEntries(statements), composicao_capital: into(files.shares) };

  for (const y of early ? [year - 1, year] : [year]) await read("FCA", y, { geral: into(files.general), valor_mobiliario: into(files.securities) });
  for (const y of early ? [year - 1, year] : [year]) await read("FRE", y, { capital_social: into(files.capital) });
  for (const y of early ? [year - 2, year - 1, year] : [year - 1, year]) await read("DFP", y, balances);
  for (const y of early ? [year - 1, year] : [year]) await read("ITR", y, balances);

  const found = stockMarket(files, prices, tickers);
  const save = db.prepare("INSERT INTO setting (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value");
  db.exec("BEGIN");
  try {
    for (const [ticker, data] of found) save.run(DATA + ticker, JSON.stringify(data));
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return { missing: tickers.filter((t) => !found.has(t)) };
}
