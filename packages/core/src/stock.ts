import { Decimal } from "decimal.js";
import { type B3Quote, cvmRows, middle, MIN_PEERS, MIN_VOLUME } from "./fii.js";

// Ações brasileiras pelo balanço que a empresa entrega à CVM e pelo preço da B3: P/VP, P/L e lucro sobre patrimônio, ao
// lado das empresas do mesmo setor, e os dividendos de 12 meses. É só a conta: não diz se vale comprar ou vender.

// Por que faltam números: sem cadastro na CVM, sem balanço completo, balanço velho ou número de ações que não confere.
export type StockIssue = "register" | "report" | "old" | "shares";
export interface StockData {
  ticker: string;
  company: string | null;
  sector: string | null; // null = a CVM não informa um setor
  currency?: "USD"; // ausente = reais
  price: string;
  priceDate: string;
  until: string | null; // data do balanço
  issue: StockIssue | null;
  equity: string | null; // na moeda de `currency`, só a parte dos acionistas da empresa
  profit: string | null; // idem, em 12 meses
  pvp: string | null;
  pl: string | null; // null também com prejuízo
  roe: string | null; // lucro ÷ patrimônio, %
  // Dividendos e juros sobre capital próprio de 12 meses, sem descontar imposto. Faltam nos dados gravados até a versão 0.9.0.
  dividends?: string | null; // na moeda de `currency`; null = nenhum outro demonstrativo confirma o declarado
  yield?: string | null; // ÷ valor da empresa na bolsa, %
  payout?: string | null; // ÷ lucro, %; null também com prejuízo
  peers: { count: number; pvp: string; pl: string | null; roe: string | null } | null; // medianas das outras do setor
}

// Os dividendos aparecem em três demonstrativos: tirados do patrimônio, na divisão da riqueza gerada, e no caixa.
const DIVIDENDS = ["declared", "added", "paid"] as const;
type Kind = "equity" | "profit" | "closing" | (typeof DIVIDENDS)[number]; // closing = patrimônio no fim do período, na mutação
export interface StockAccount {
  cnpj: string;
  refer: string;
  version: number;
  kind: Kind;
  part: "total" | "own" | "minor"; // tudo, dos acionistas da empresa, ou dos minoritários das controladas
  code: string;
  start: string | null; // só no resultado
  end: string;
  value: string; // R$
}
export interface StockFiles {
  general: string[]; // cadastro (FCA), do mais antigo ao mais novo
  securities: string[];
  group: StockAccount[]; // balanços consolidados, anuais e trimestrais
  own: StockAccount[]; // individuais
  shares: string[]; // número de ações entregue com os balanços
  capital: string[]; // capital social no formulário de referência (FRE)
}

// O código da conta muda com o ramo (em banco, o patrimônio é 2.07 ou 2.08): vale a descrição, que a CVM padroniza.
function accountOf(code: string, label: string): [Kind, StockAccount["part"]] | null {
  if (code === "5.07") return ["closing", "own"];
  if (code.startsWith("5.")) return /divid|juros s|jcp|jscp|provent/i.test(label) && !/prescri|revers|não control/i.test(label) ? ["declared", "own"] : null;
  if (code.startsWith("7.")) return /^(Dividendos|Juros sobre o Capital Próprio)$/.test(label) ? ["added", "own"] : null;
  if (code.startsWith("6.")) return /divid|juros s\S* (o )?capital|jcp|jscp|provent|remunera\S* a\S* acion/i.test(label) && !/não[- ]control|minorit|^receb|recebidos/i.test(label) ? ["paid", "own"] : null;
  const kind = code.startsWith("2.") ? "equity" : code.startsWith("3.") ? "profit" : null;
  if (kind === null) return null;
  if (code.length === 4) return (kind === "equity" ? /^Patrimônio Líquido( Consolidado)?$/ : /^Lucro.*do Período$/).test(label) ? [kind, "total"] : null;
  if (code.length !== 7) return null;
  if (/^(Participação dos Acionistas|Patrimônio Líquido Atribuído aos|Atribuído a(os)? Sócios) não controladores$/i.test(label)) return [kind, "minor"];
  return /^Atribuído a(os)? Sócios da Empresa Controladora$/.test(label) ? [kind, "own"] : null;
}

// Patrimônio, lucro e dividendos de um arquivo de balanços da CVM. Os arquivos têm centenas de milhares de linhas: só separa as que servem.
export function parseStockAccounts(text: string): StockAccount[] {
  const end = text.indexOf("\n");
  const head = text.slice(0, end === -1 ? undefined : end).trim().split(";");
  const at = (name: string) => head.indexOf(name);
  const [cnpj, refer, version, currency, scale, start, until, code, label, value] = ["CNPJ_CIA", "DT_REFER", "VERSAO", "MOEDA", "ESCALA_MOEDA", "DT_INI_EXERC", "DT_FIM_EXERC", "CD_CONTA", "DS_CONTA", "VL_CONTA"].map(at) as [number, number, number, number, number, number, number, number, number, number];
  if ([cnpj, refer, version, currency, scale, until, code, label, value].includes(-1)) throw new Error("balanço da CVM fora do formato");
  const column = at("COLUNA_DF"); // a mutação do patrimônio repete cada conta em várias colunas
  const result: StockAccount[] = [];
  for (let from = end + 1, to; from > 0 && from < text.length; from = to + 1) {
    to = text.indexOf("\n", from);
    if (to === -1) to = text.length;
    const line = text.slice(from, to);
    if (!/;([23]\.\d\d(\.\d\d)?|5\.0[46]\.\d\d|5\.07|6\.03\.\d\d|7\.\d\d\.\d\d\.\d\d);/.test(line)) continue;
    const c = line.trimEnd().split(";");
    const account = c.length === head.length ? accountOf(c[code]!, c[label]!) : null;
    if (account === null) continue;
    if (column !== -1) {
      if (c[column] === "Participação dos Não Controladores") account[1] = "minor";
      else if (c[column] !== "Patrimônio Líquido") continue;
    }
    if (!/^-?\d+(\.\d+)?$/.test(c[value]!) || c[currency] !== "REAL" || !["MIL", "UNIDADE"].includes(c[scale]!)) throw new Error("balanço da CVM fora do formato");
    result.push({
      cnpj: c[cnpj]!, refer: c[refer]!, version: Number(c[version]), kind: account[0], part: account[1], code: c[code]!, start: start === -1 ? null : c[start]!, end: c[until]!,
      value: new Decimal(c[value]!).times(c[scale] === "MIL" ? 1000 : 1).toString(),
    });
  }
  return result;
}

// Lucro ou patrimônio só dos acionistas da empresa. null = em branco, ou as linhas não fecham com o total: há entrega à CVM com
// o sinal trocado, e lucro viraria prejuízo. Os minoritários às vezes vêm com o sinal ao contrário. A folga de 1% é escolha nossa.
function ofOwners(rows: readonly StockAccount[], minorities = false): Decimal | null {
  const all = rows.find((r) => r.part === "total");
  if (all === undefined || Number(all.value) === 0) return null;
  const part = (name: StockAccount["part"]) => new Decimal(rows.find((r) => r.part === name && r.code.startsWith(all.code))?.value ?? 0);
  const [total, own, minor] = [new Decimal(all.value), part("own"), part("minor")];
  // Sem a linha própria, o total menos os minoritários. As duas em branco só servem se a empresa não tem minoritários.
  if (own.isZero()) return minor.isZero() && minorities ? null : total.minus(minor);
  return [own.plus(minor), own.minus(minor)].some((sum) => sum.minus(total).abs().lte(total.abs().times("0.01"))) ? own : null;
}

const shiftYear = (day: string, by: number) => `${Number(day.slice(0, 4)) + by}${day.slice(4)}`;
const dayBefore = (day: string) => new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);
const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;

interface Balance { until: string; equity: Decimal; profit: Decimal; dividends: Decimal | null }
// O último balanço, com o lucro de 12 meses: o ano fechado, ou o ano anterior + o acumulado deste − o mesmo período do anterior.
function lastBalance(accounts: readonly StockAccount[]): Balance | null {
  // A versão mais nova corrige as anteriores do mesmo período.
  const newest = new Map<string, number>();
  for (const a of accounts) newest.set(`${a.kind}|${a.refer}`, Math.max(a.version, newest.get(`${a.kind}|${a.refer}`) ?? 0));
  const rows = accounts.filter((a) => a.version === newest.get(`${a.kind}|${a.refer}`));
  const until = rows.filter((r) => r.kind === "equity").map((r) => r.refer).sort().at(-1);
  if (until === undefined) return null;
  // O arquivo do trimestre traz também só os três meses: vale o período que começa antes.
  const equities = rows.filter((r) => r.kind === "equity" && r.refer === until && r.end === until);
  const equity = ofOwners(equities);
  if (equity === null) return null;
  const minorities = equities.some((r) => r.part === "minor" && new Decimal(r.value).abs().gt(equity.abs().times("0.01")));
  const profit = (refer: string, end: string) => {
    const same = rows.filter((r) => r.kind === "profit" && r.refer === refer && r.end === end);
    const start = same.map((r) => r.start!).sort()[0];
    const value = ofOwners(same.filter((r) => r.start === start), minorities);
    return start === undefined || value === null ? null : { start, value };
  };
  const now = profit(until, until);
  if (now === null) return null;
  if (days(now.start, until) > 350) return { until, equity, profit: now.value, dividends: dividendsOf(rows, equity, [[until, until, 1]]) };
  const [closed, last] = [dayBefore(now.start), shiftYear(until, -1)];
  const [year, before] = [profit(closed, closed), profit(until, last)];
  if (year === null || before === null || days(year.start, closed) <= 350) return null;
  return { until, equity, profit: year.value.plus(now.value).minus(before.value), dividends: dividendsOf(rows, equity, [[closed, closed, 1], [until, until, 1], [until, last, -1]]) };
}

// Dividendos dos períodos que somam 12 meses, com o sinal de cada um.
function dividendsOf(rows: readonly StockAccount[], equity: Decimal, periods: readonly (readonly [refer: string, end: string, sign: number])[]): Decimal | null {
  // Nos bancos, a CVM publica as colunas da mutação deslocadas: a parte dos acionistas vem na dos minoritários. Vale a que fecha com o balanço.
  const [refer, end] = periods.find(([r, e]) => r === e && !periods.some(([other]) => other > r))!;
  const closes = (part: StockAccount["part"]) => rows.some((r) => r.kind === "closing" && r.part === part && r.refer === refer && r.end === end && new Decimal(r.value).minus(equity).abs().lte(equity.abs().times("0.01")));
  const owners = !closes("own") && closes("minor") ? "minor" : "own";
  const total = (kind: (typeof DIVIDENDS)[number]) => {
    const found = periods.map(([r, e, sign]) => {
      const same = rows.filter((a) => a.kind === kind && a.part === (kind === "declared" ? owners : "own") && a.refer === r && a.end === e);
      const start = same.map((a) => a.start!).sort()[0]; // o trimestre traz também só os três meses
      return same.filter((a) => a.start === start).map((a) => new Decimal(a.value).times(sign));
    });
    if (found.every((f) => f.length === 0)) return null;
    // Sem a linha num período, a empresa não teve o que lançar nele. Só a divisão da riqueza vem com sinal positivo.
    const sum = found.flat().reduce((x, y) => x.plus(y), new Decimal(0)).times(kind === "added" ? 1 : -1);
    return sum.lt(0) ? null : sum;
  };
  return confirmed(DIVIDENDS.map(total));
}

// Os dividendos declarados, se o pago ou o distribuído confirma: as empresas preenchem de modos diferentes, e nenhum serve sozinho.
// Os outros dois não bastam: há quem deixe o dividendo adicional fora deles. A folga de 10% é escolha nossa: o pago atrasa.
function confirmed([declared, ...others]: readonly (Decimal | null)[]): Decimal | null {
  if (!declared) return null;
  const known = others.filter((v) => v !== null && v !== undefined);
  if (declared.isZero()) return known.length > 0 && known.every((v) => v.isZero()) ? declared : null;
  return known.some((v) => v.minus(declared).abs().lte(Decimal.max(v, declared).times("0.1"))) ? declared : null;
}

// "Emp. Adm. Part." é a holding de um setor: fica com as empresas dele.
const SECTORS: Record<string, string | null> = {
  "Sem Setor Principal": null, "": null,
  "Máqs., Equip., Veíc. e Peças": "Máquinas, Equipamentos, Veículos e Peças",
  "Const. Civil, Mat. Const. e Decoração": "Construção Civil, Mat. Constr. e Decoração",
};
const sectorOf = (name: string) => {
  const sector = name.replace(/^Emp\. Adm\. Part\. ?- ?/, "");
  return sector in SECTORS ? SECTORS[sector]! : sector;
};

function groupBy<T>(list: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of list) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}

// Código de ação na B3: ordinária (3) ou preferencial (4 a 8). Final 11 é unit, ETF ou fundo.
export const SHARE = /^[A-Z][A-Z0-9]{3}[3-8]$/;

// Os números de uma empresa que vale `value` na bolsa; null = número de ações duvidoso.
export function ratios(equity: Decimal, profit: Decimal, dividends: Decimal | null, value: Decimal | null) {
  return {
    issue: value === null ? ("shares" as const) : null, equity: equity.toFixed(2), profit: profit.toFixed(2),
    pvp: value !== null && equity.gt(0) ? value.div(equity).toFixed(2) : null,
    pl: value !== null && profit.gt(0) ? value.div(profit).toFixed(2) : null,
    roe: equity.gt(0) ? profit.div(equity).times(100).toFixed(1) : null,
    dividends: dividends?.toFixed(2) ?? null,
    yield: value !== null && dividends !== null ? dividends.div(value).times(100).toFixed(1) : null,
    payout: dividends !== null && profit.gt(0) ? dividends.div(profit).times(100).toFixed(0) : null,
  };
}

// Código → números da ação. Quem não tem preço na B3 fica fora do resultado.
export function stockMarket(files: StockFiles, prices: ReadonlyMap<string, B3Quote>, tickers: readonly string[]): Map<string, StockData> {
  const latest = <T>(texts: readonly string[], names: readonly string[], use: (row: string[]) => [key: string, order: string, value: T]) => {
    const kept = new Map<string, { order: string; value: T }>();
    for (const text of texts) {
      for (const row of cvmRows(text, names)) {
        const [key, order, value] = use(row);
        if (order >= (kept.get(key)?.order ?? "")) kept.set(key, { order, value });
      }
    }
    return new Map([...kept].map(([key, k]) => [key, k.value]));
  };
  const pad = (version: string) => version.padStart(4, "0");
  const companies = latest(files.general, ["CNPJ_Companhia", "Data_Referencia", "Versao", "Nome_Empresarial", "Setor_Atividade"], ([cnpj, refer, version, name, sector]) => [cnpj!, `${refer}|${pad(version!)}`, { name: name!, sector: sectorOf(sector!) }]);

  // As quatro letras do código são de uma empresa só na B3. Servem quando o cadastro da CVM não traz o código inteiro.
  const [byCode, byRoot] = [new Map<string, Set<string>>(), new Map<string, Set<string>>()];
  const add = (map: Map<string, Set<string>>, key: string, cnpj: string) => void map.set(key, (map.get(key) ?? new Set()).add(cnpj));
  for (const text of files.securities) {
    for (const [cnpj, code] of cvmRows(text, ["CNPJ_Companhia", "Codigo_Negociacao"])) {
      const ticker = code!.toUpperCase();
      if (!/^[A-Z][A-Z0-9]{3}\d{1,2}$/.test(ticker)) continue;
      add(byCode, ticker, cnpj!);
      add(byRoot, ticker.slice(0, 4), cnpj!);
    }
  }
  const cnpjOf = (ticker: string) => {
    const [cnpj, ...others] = byCode.get(ticker) ?? byRoot.get(ticker.slice(0, 4)) ?? [];
    return others.length > 0 ? undefined : cnpj;
  };

  const group = groupBy(files.group, (a) => a.cnpj);
  const own = groupBy(files.own, (a) => a.cnpj);
  const counts = latest(files.shares, ["CNPJ_CIA", "DT_REFER", "VERSAO", "QT_ACAO_TOTAL_CAP_INTEGR", "QT_ACAO_TOTAL_TESOURO"], ([cnpj, refer, version, total, treasury]) => [`${cnpj}|${refer}`, pad(version!), [total!, treasury!] as const]);
  const registered = latest(files.capital, ["CNPJ_Companhia", "Data_Referencia", "Versao", "Tipo_Capital", "Data_Autorizacao_Aprovacao", "Quantidade_Total_Acoes"],
    ([cnpj, refer, version, kind, date, total]) => [`${cnpj}|${kind}`, `${refer}|${pad(version!)}|${date}`, total!]);

  // Ações em circulação na data do balanço. O arquivo não diz se está em unidades ou em milhares, nem se o total já exclui as
  // que a empresa guarda (tesouraria), e um desdobramento posterior muda o número: só vale a leitura que bate com o capital
  // registrado. A folga de 1% é escolha nossa.
  const outstanding = (cnpj: string, until: string): Decimal | null => {
    const listed = counts.get(`${cnpj}|${until}`);
    const capital = registered.get(`${cnpj}|Capital Emitido`) ?? registered.get(`${cnpj}|Capital Integralizado`);
    if (!listed || capital === undefined || ![...listed, capital].every((v) => /^\d+$/.test(v)) || Number(capital) === 0) return null;
    const [total, treasury] = [new Decimal(listed[0]), new Decimal(listed[1])];
    const readings = [1, 1000].flatMap((scale) => [{ all: total.times(scale), left: total.minus(treasury).times(scale) }, { all: total.plus(treasury).times(scale), left: total.times(scale) }])
      .map((r) => ({ ...r, gap: r.all.div(capital).minus(1).abs() })).sort((x, y) => x.gap.cmp(y.gap));
    const best = readings[0]!;
    return best.gap.lte("0.01") && best.left.gt(0) ? best.left : null;
  };

  const known = new Map<string, { balance: Balance | null; shares: Decimal | null }>();
  const balanceOf = (cnpj: string) => {
    let k = known.get(cnpj);
    if (!k) {
      // O individual também traz só a parte dos acionistas: vale quando o consolidado falta, não fecha ou é mais velho.
      const [first, second] = [lastBalance(group.get(cnpj) ?? []), lastBalance(own.get(cnpj) ?? [])];
      const balance = first === null || (second !== null && second.until > first.until) ? second : first;
      known.set(cnpj, (k = { balance, shares: balance && outstanding(cnpj, balance.until) }));
    }
    return k;
  };

  const analyze = (ticker: string, quote: B3Quote): StockData => {
    const cnpj = cnpjOf(ticker);
    const company = cnpj === undefined ? undefined : companies.get(cnpj);
    const base: StockData = {
      ticker, company: company?.name ?? null, sector: company?.sector ?? null, price: quote.price, priceDate: quote.date,
      until: null, issue: null, equity: null, profit: null, pvp: null, pl: null, roe: null, dividends: null, yield: null, payout: null, peers: null,
    };
    if (cnpj === undefined || !company) return { ...base, issue: "register" };
    const { balance, shares } = balanceOf(cnpj);
    if (balance === null) return { ...base, issue: "report" };
    // Entre o balanço de setembro e o anual passam seis meses. Com mais de oito, a empresa parou de entregar.
    if (days(balance.until, quote.date) > 245) return { ...base, until: balance.until, issue: "old" };
    const { equity, profit, until, dividends } = balance;
    const value = shares && new Decimal(quote.price).times(shares);
    return { ...base, until, ...ratios(equity, profit, dividends, value) };
  };

  // Uma ação por empresa, a mais negociada do dia, para uma empresa com duas não contar em dobro.
  const traded = new Map<string, [string, B3Quote]>();
  for (const [ticker, quote] of prices) {
    const cnpj = SHARE.test(ticker) && new Decimal(quote.volume).gte(MIN_VOLUME) ? cnpjOf(ticker) : undefined;
    if (cnpj !== undefined && new Decimal(quote.volume).gt(traded.get(cnpj)?.[1].volume ?? 0)) traded.set(cnpj, [ticker, quote]);
  }
  const sectors = groupBy([...traded.values()].map(([ticker, quote]) => analyze(ticker, quote)).filter((d) => d.sector !== null && d.pvp !== null), (d) => d.sector!);
  const median = (list: readonly StockData[], key: "pvp" | "pl" | "roe", places: number) => {
    const values = list.flatMap((d) => (d[key] === null ? [] : [new Decimal(d[key])]));
    return values.length < MIN_PEERS - 1 ? null : middle(values).toFixed(places);
  };

  const result = new Map<string, StockData>();
  for (const ticker of tickers) {
    const quote = prices.get(ticker);
    if (!quote) continue;
    const data = analyze(ticker, quote);
    // As outras do setor: num setor pequeno, a do meio seria a própria empresa. Cinco contando com ela.
    const peers = data.sector === null ? [] : (sectors.get(data.sector) ?? []).filter((d) => cnpjOf(d.ticker) !== cnpjOf(ticker));
    const pvp = median(peers, "pvp", 2);
    result.set(ticker, { ...data, peers: pvp === null ? null : { count: peers.length, pvp, pl: median(peers, "pl", 2), roe: median(peers, "roe", 1) } });
  }
  return result;
}
