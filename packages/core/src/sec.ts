import { Decimal } from "decimal.js";
import { ratios, type StockData, type StockIssue } from "./stock.js";

// Ações americanas pelo balanço que a empresa entrega à SEC (a CVM de lá) e pelo preço do extrato da corretora. Em dólar.
export interface SecBalance {
  company: string | null;
  sector: string | null;
  issue: StockIssue | null;
  until: string | null;
  equity: string | null; // US$, como os outros valores
  profit: string | null; // 12 meses
  dividends: string | null; // pagos em 12 meses; null = o balanço não informa
  shares: string | null;
  float: string | null; // valor das ações em circulação que a empresa declara no balanço anual
}

interface Fact { start?: string; end: string; val: number; form: string; filed: string }
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
const shiftYear = (day: string, by: number) => `${Number(day.slice(0, 4)) + by}${day.slice(4)}`;

export function readSec(ticker: string, submissions: unknown, companyFacts: unknown): SecBalance {
  const { name = null, tickers = [], sicDescription } = submissions as { name?: string; tickers?: string[]; sicDescription?: string };
  const none: SecBalance = { company: name, sector: sicDescription?.replace(/\s+/g, " ") || null, issue: null, until: null, equity: null, profit: null, dividends: null, shares: null, float: null };
  const plain = (code: string) => code.replace(/[^A-Z0-9]/g, ""); // a classe B vem como BRK.B, BRK-B ou BRKB
  if (!tickers.some((t) => plain(t) === plain(ticker))) return { ...none, issue: "register" };

  const { facts = {} } = companyFacts as { facts?: Record<string, Record<string, { units: Record<string, Fact[]> }>> };
  // Só balanços. Do mesmo período, vale o último entregue, que corrige os outros.
  const read = (group: string, tag: string, unit = "USD") => {
    const kept = new Map<string, Fact>();
    for (const f of facts[group]?.[tag]?.units[unit] ?? []) {
      const key = `${f.start}|${f.end}`;
      if (/^10-[KQ]/.test(f.form) && f.filed >= (kept.get(key)?.filed ?? "")) kept.set(key, f);
    }
    return [...kept.values()].sort((a, b) => a.end.localeCompare(b.end));
  };

  const equity = read("us-gaap", "StockholdersEquity").at(-1);
  if (!equity) return { ...none, issue: "report" };
  const until = equity.end;
  // O ano fechado, ou o ano anterior + o acumulado deste − o mesmo período do anterior. Há quem feche o ano num dia da semana:
  // o período de um ano antes pode acabar alguns dias antes ou depois.
  const twelveMonths = (tags: readonly string[]): Decimal | null => {
    const list = tags.flatMap((tag) => read("us-gaap", tag)).filter((f) => f.start !== undefined) as (Fact & { start: string })[];
    // O valor do período; null se os nomes da conta trazem valores diferentes.
    const valueOf = (f: Fact) => (list.every((x) => x.start !== f.start || x.end !== f.end || x.val === f.val) ? new Decimal(f.val) : null);
    const now = list.filter((f) => f.end === until && days(f.start, until) < 380).sort((a, b) => a.start.localeCompare(b.start))[0];
    if (!now) return null;
    if (days(now.start, until) > 350) return valueOf(now);
    const year = list.find((f) => days(f.end, now.start) === 1 && Math.abs(days(f.start, f.end) - 365) < 15);
    const before = year && list.find((f) => f.start === year.start && Math.abs(days(shiftYear(until, -1), f.end)) < 10);
    const [whole, sofar, last] = [year && valueOf(year), valueOf(now), before && valueOf(before)];
    return whole && sofar && last ? whole.plus(sofar).minus(last) : null;
  };
  // A SEC aceita mais de um nome para a mesma conta, e há quem use um no balanço anual e outro no trimestral. Primeiro cada nome
  // sozinho, do mais específico para o menos; depois, todos juntos.
  const sumOf = (tags: readonly string[]) => [...tags.map((t) => [t]), tags].reduce<Decimal | null>((found, list) => found ?? twelveMonths(list), null);
  const profit = sumOf(["NetIncomeLossAvailableToCommonStockholdersBasic", "NetIncomeLoss"]); // o que sobra às ações comuns
  if (profit === null) return { ...none, until, issue: "report" };

  // Empresa que também paga ações preferenciais: um dividendo que pode somar as duas não serve para as comuns.
  const before = twelveMonths(["NetIncomeLoss"]);
  const preferred = before !== null && before.minus(profit).gt(profit.abs().times("0.01"));
  const dividends = preferred ? twelveMonths(["PaymentsOfDividendsCommonStock"]) : sumOf(["PaymentsOfDividendsCommonStock", "PaymentsOfOrdinaryDividends", "PaymentsOfDividends"]);

  // Ações: o número da capa do último balanço, se bate com a média do último trimestre (folga de 10%, escolha nossa). Empresa com
  // mais de um tipo de ação não traz o da capa aqui: vale a média, que já soma os tipos.
  const average = read("us-gaap", "WeightedAverageNumberOfDilutedSharesOutstanding", "shares").filter((f) => f.end === until && f.start).sort((a, b) => b.start!.localeCompare(a.start!))[0]?.val;
  const cover = read("dei", "EntityCommonStockSharesOutstanding", "shares").filter((f) => f.end >= until).at(-1)?.val;
  const shares = !average ? null : cover === undefined ? average : Math.abs(cover / average - 1) <= 0.1 ? cover : null;
  return {
    ...none, until, equity: new Decimal(equity.val).toFixed(2), profit: profit.toFixed(2),
    dividends: dividends?.toFixed(2) ?? null,
    shares: shares?.toString() ?? null, float: read("dei", "EntityPublicFloat").at(-1)?.val.toString() ?? null,
  };
}

// Os números com o preço do extrato. Sem comparação com o setor: a SEC não entrega, num arquivo só, todas as empresas com preço.
export function secStock(ticker: string, b: SecBalance, price: string, priceDate: string): StockData {
  const base: StockData = { ticker, company: b.company, sector: b.sector, currency: "USD", price, priceDate, until: b.until, issue: b.issue, equity: null, profit: null, pvp: null, pl: null, roe: null, dividends: null, yield: null, payout: null, peers: null };
  if (b.until === null || b.equity === null || b.profit === null) return base;
  if (days(b.until, priceDate) > 245) return { ...base, issue: "old" };
  const value = b.shares === null ? null : new Decimal(price).times(b.shares);
  // Valendo menos de um quinto do que a empresa declarou em circulação, as ações contadas são de um tipo mais caro que esta.
  const sure = value !== null && (b.float === null || value.times(5).gte(b.float)) ? value : null;
  return { ...base, ...ratios(new Decimal(b.equity), new Decimal(b.profit), b.dividends === null ? null : new Decimal(b.dividends), sure) };
}
