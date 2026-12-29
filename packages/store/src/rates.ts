import type { DatabaseSync } from "node:sqlite";
import { firstYear } from "./transactions.js";

// Único acesso do app à internet (decisão de 28/12/2026): séries públicas do Banco Central, só quando
// o usuário clica em atualizar. O pedido leva apenas o número ou nome da série e as datas.
// 4391 = CDI acumulado no mês, em %. 12 = CDI de cada dia útil, em %. 3696 = dólar comercial, venda, no fim do mês, em R$.
// 433 = IPCA do mês, em %.
const SERIES = { cdi: 4391, cdiDay: 12, usd: 3696, ipca: 433 } as const;
const MAX_YEARS = 10; // o Banco Central recusa série diária com período maior
// Expectativa de IPCA por ano do Boletim Focus, a pesquisa mais recente primeiro. baseCalculo 0 = respostas dos últimos 30 dias.
const FOCUS = "https://olinda.bcb.gov.br/olinda/servico/Expectativas/versao/v1/odata/ExpectativasMercadoAnuais" +
  "?$filter=Indicador%20eq%20'IPCA'%20and%20baseCalculo%20eq%200&$orderby=Data%20desc&$top=20&$select=Data,DataReferencia,Mediana&$format=json";

type Get = (url: string) => Promise<Response>;
const download: Get = (url) => fetch(url, { signal: AbortSignal.timeout(15_000) });

async function readSeries(id: number, get: Get, from: number, today: string): Promise<{ day: string; value: string }[]> {
  const response = await get(
    `https://api.bcb.gov.br/dados/serie/bcdata.sgs.${id}/dados?formato=json&dataInicial=01/01/${from}&dataFinal=${today}`,
  );
  if (!response.ok) throw new Error(`o Banco Central respondeu com erro ${response.status}`);
  const rows = (await response.json()) as { data?: unknown; valor?: unknown }[];
  if (!Array.isArray(rows)) throw new Error("resposta do Banco Central fora do formato");
  return rows.map(({ data, valor }) => {
    const date = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(data));
    if (!date || !/^-?\d+(\.\d+)?$/.test(String(valor))) throw new Error("resposta do Banco Central fora do formato");
    return { day: `${date[3]}-${date[2]}-${date[1]}`, value: String(valor) };
  });
}

async function readFocus(get: Get): Promise<{ year: number; percent: string; asOf: string }[]> {
  const response = await get(FOCUS);
  if (!response.ok) throw new Error(`o Banco Central respondeu com erro ${response.status}`);
  const { value: rows } = (await response.json()) as { value?: { Data?: unknown; DataReferencia?: unknown; Mediana?: unknown }[] };
  if (!Array.isArray(rows) || rows.length === 0) throw new Error("resposta do Banco Central fora do formato");
  const parsed = rows.map(({ Data, DataReferencia, Mediana }) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(Data)) || !/^\d{4}$/.test(String(DataReferencia)) || typeof Mediana !== "number") throw new Error("resposta do Banco Central fora do formato");
    return { year: Number(DataReferencia), percent: Mediana.toFixed(2), asOf: String(Data) };
  });
  return parsed.filter((r) => r.asOf === parsed[0]!.asOf);
}

export async function refreshRates(db: DatabaseSync, get: Get = download, now = new Date()): Promise<void> {
  const today = now.toLocaleDateString("pt-BR", { timeZone: "America/Campo_Grande", day: "2-digit", month: "2-digit", year: "numeric" });
  const thisYear = Number(today.slice(6));
  const from = Math.max(firstYear(db, now), thisYear - MAX_YEARS + 1);
  // As séries são lidas antes de gravar: ou entram todas, ou nenhuma.
  const cdi = await readSeries(SERIES.cdi, get, from, today);
  const cdiDay = await readSeries(SERIES.cdiDay, get, from, today);
  const usd = await readSeries(SERIES.usd, get, from, today);
  const ipca = await readSeries(SERIES.ipca, get, from, today);
  const focus = await readFocus(get);
  const upsert = db.prepare("INSERT INTO rate (series, month, value) VALUES (?, ?, ?) ON CONFLICT (series, month) DO UPDATE SET value = excluded.value");
  const upsertDay = db.prepare("INSERT INTO cdi_day (day, value) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET value = excluded.value");
  db.exec("BEGIN");
  try {
    for (const r of cdi) upsert.run("cdi", r.day.slice(0, 7), r.value);
    for (const r of cdiDay) upsertDay.run(r.day, r.value);
    for (const r of usd) upsert.run("usd", r.day.slice(0, 7), r.value);
    for (const r of ipca) upsert.run("ipca", r.day.slice(0, 7), r.value);
    // Ano que saiu da pesquisa fica com a última expectativa: valores antigos ainda são corrigidos por ela.
    const inflation = db.prepare("INSERT INTO expected_inflation (year, percent, as_of) VALUES (?, ?, ?) ON CONFLICT (year) DO UPDATE SET percent = excluded.percent, as_of = excluded.as_of");
    for (const r of focus) inflation.run(r.year, r.percent, r.asOf);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

export interface ExpectedInflation {
  year: number;
  percent: string;
  asOf: string;
}
export function loadInflation(db: DatabaseSync): ExpectedInflation[] {
  return db.prepare("SELECT year, percent, as_of AS asOf FROM expected_inflation ORDER BY year").all().map((r) => ({ ...r })) as unknown as ExpectedInflation[];
}

export interface MonthRates {
  month: string;
  cdi: string | null;
  ipca: string | null;
  usd: string | null;
}

export function loadRates(db: DatabaseSync): MonthRates[] {
  const rows = db
    .prepare(
      `SELECT month, MAX(CASE WHEN series = 'cdi' THEN value END) AS cdi, MAX(CASE WHEN series = 'ipca' THEN value END) AS ipca,
         MAX(CASE WHEN series = 'usd' THEN value END) AS usd
       FROM rate GROUP BY month ORDER BY month`,
    )
    .all() as unknown as MonthRates[];
  return rows.map((r) => ({ ...r }));
}
