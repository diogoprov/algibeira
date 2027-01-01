import type { DatabaseSync } from "node:sqlite";
import { Decimal } from "decimal.js";
import { readSec, type SecBalance, secStock, type StockData } from "@finapp/core";
import { type Get, names } from "./fiis.js";
import { StockError } from "./stocks.js";

// Ações americanas da carteira. O extrato não diz o que é ação e o que é ETF: o usuário digita o número da empresa na SEC (CIK),
// uma vez. Só vai à internet quando ele clica. A SEC não tem um arquivo só com todas: ela fica sabendo quais foram consultadas.
const CIK = "sec-cik/";
const DATA = "sec-data/";
const PAYS = "stock-pays-me/";
const download: Get = (url) => fetch(url, { signal: AbortSignal.timeout(60_000), headers: { "user-agent": "local-finance-app/1.0" } });

export interface UsRow {
  ticker: string;
  name: string; // como está no extrato
  cik: string | null;
  data: StockData | null; // null = ainda não buscada
}

// Desdobrou ou agrupou depois do balanço: de um extrato para o outro, o preço caiu e a quantidade subiu na mesma proporção, ou o
// contrário. O número de ações do balanço é o de antes, e o preço, o de depois. A folga de 15% é escolha nossa.
function splitSince(db: DatabaseSync, name: string, until: string): boolean {
  const list = db.prepare("SELECT account, quantity, price FROM holding WHERE name = ? AND currency = 'USD' AND as_of >= ? AND quantity IS NOT NULL AND price IS NOT NULL ORDER BY account, month")
    .all(name, until) as { account: string; quantity: string; price: string }[];
  return list.some((now, i) => {
    const before = list[i - 1];
    if (before?.account !== now.account || [before.quantity, now.price, now.quantity].some((v) => new Decimal(v).isZero())) return false;
    const [price, quantity] = [new Decimal(before.price).div(now.price), new Decimal(now.quantity).div(before.quantity)];
    return (price.gte("1.4") || price.lte("0.72")) && price.div(quantity).minus(1).abs().lte("0.15");
  });
}

export function loadUsStocks(db: DatabaseSync): UsRow[] {
  const held = db.prepare(`SELECT name, price, as_of AS asOf FROM holding AS h
    WHERE currency = 'USD' AND price IS NOT NULL AND month = (SELECT max(month) FROM holding WHERE account = h.account) ORDER BY as_of`).all() as { name: string; price: string; asOf: string }[];
  const rows = new Map(held.flatMap((h) => {
    const [, ticker, name] = /^([A-Z][A-Z.]{0,6}) · (.+)$/.exec(h.name) ?? [];
    return ticker === undefined ? [] : [[ticker, { ...h, asset: h.name, name: name! }] as const];
  }));
  const ciks = new Map(names(db, CIK).map((r) => [r.name.slice(CIK.length), r.value]));
  const data = new Map(names(db, DATA).map((r) => [r.name.slice(DATA.length), JSON.parse(r.value) as SecBalance]));
  return [...rows].sort(([a], [b]) => a.localeCompare(b)).map(([ticker, h]) => {
    const saved = data.get(ticker);
    const balance = saved?.until && splitSince(db, h.asset, saved.until) ? { ...saved, shares: null } : saved;
    return { ticker, name: h.name, cik: ciks.get(ticker) ?? null, data: balance ? secStock(ticker, balance, h.price, h.asOf) : null };
  });
}

// Vazio tira a ação da tela. Trocar o número apaga o que foi buscado com o anterior.
export function setCik(db: DatabaseSync, ticker: string, cik: string): void {
  if (!/^\d{0,10}$/.test(cik) || (cik !== "" && Number(cik) === 0)) throw new StockError("O número da SEC (CIK) tem só algarismos, até dez.");
  if (!loadUsStocks(db).some((r) => r.ticker === ticker)) throw new StockError("Esta ação não está no último extrato em dólar.");
  db.prepare("DELETE FROM setting WHERE name IN (?, ?)").run(CIK + ticker, DATA + ticker);
  if (cik !== "") db.prepare("INSERT INTO setting (name, value) VALUES (?, ?)").run(CIK + ticker, cik.padStart(10, "0"));
}

// Busca tudo antes de gravar.
export async function refreshUsStocks(db: DatabaseSync, get: Get = download): Promise<void> {
  const found: [ticker: string, cik: string, balance: SecBalance][] = [];
  const json = async (url: string, known: boolean): Promise<unknown> => {
    const r = await get(url);
    if (r.status === 404 && !known) return {}; // não há empresa, ou balanço, com esse número
    if (!r.ok) throw new Error("site da SEC fora do ar");
    return r.json();
  };
  for (const { ticker, cik, data } of loadUsStocks(db)) {
    if (cik === null) continue;
    const known = Boolean(data?.until); // o que a SEC já entregou não deixa de existir: um 404 é falha do site
    found.push([ticker, cik, readSec(ticker, await json(`https://data.sec.gov/submissions/CIK${cik}.json`, known), await json(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`, known))]);
  }
  const current = new Map(loadUsStocks(db).map((r) => [r.ticker, r.cik])); // o usuário pode ter trocado o número durante a busca
  const save = db.prepare("INSERT INTO setting (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value");
  db.exec("BEGIN");
  try {
    for (const [ticker, cik, balance] of found) if (current.get(ticker) === cik) save.run(DATA + ticker, JSON.stringify(balance));
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

// Empresas que também pagam o usuário, como salário: a marca é dele.
export const loadPayers = (db: DatabaseSync): string[] => names(db, PAYS).map((r) => r.name.slice(PAYS.length));
export function setPayer(db: DatabaseSync, company: string, pays: boolean): void {
  if (!/^[A-Z][A-Z0-9.]{0,7}( EUA)?$/.test(company)) throw new StockError("Não reconheci esta empresa.");
  if (pays) db.prepare("INSERT OR IGNORE INTO setting (name, value) VALUES (?, '1')").run(PAYS + company);
  else db.prepare("DELETE FROM setting WHERE name = ?").run(PAYS + company);
}
