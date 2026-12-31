import { Decimal } from "decimal.js";

// Fundos imobiliários por dois números que não repetem um ao outro: a renda sobre o patrimônio (o que o fundo paga ÷ o que
// ele tem, sem o preço) e o P/VP (o preço ÷ o que ele tem). O dividend yield mistura os dois: é a renda sobre o patrimônio
// dividida pelo P/VP, então olhar yield alto e P/VP baixo juntos conta o mesmo desconto duas vezes.
// Cada número é comparado com os fundos do mesmo tipo. É só a conta: não diz se vale comprar ou vender.

export type FiiKind = "brick" | "paper" | "funds" | "mixed";
export const FII_KIND_LABEL: Record<FiiKind, string> = { brick: "imóveis", paper: "papel", funds: "fundos de fundos", mixed: "misto" };

// O que os informes da CVM dizem do fundo e dos parecidos com ele. null = o fundo não informou, ou o número não serve.
export interface FiiMarket {
  kind: FiiKind | null;
  peers: { count: number; pvp: string; income: string | null } | null; // medianas; income em % do patrimônio em 12 meses
  debt: string | null; // % do que o fundo tem: compra de imóvel a prazo e securitização
  vacancy: { percent: string; month: string; reversed: boolean } | null; // área vaga dos imóveis prontos para renda
  paidOut: { percent: string; until: string } | null; // rendimento declarado ÷ resultado de caixa, em quatro trimestres
}

export interface FiiNav {
  month: string; // AAAA-MM
  value: string; // valor patrimonial por cota
}
export interface FiiPayment {
  id: number; // número do aviso: o maior corrige os anteriores da mesma data
  date: string; // data-base: quem tinha a cota nesse dia recebe
  amount: string; // R$ por cota
}
export interface FiiData {
  ticker: string;
  name: string;
  priceDate: string;
  price: string;
  priceYearAgo: string | null;
  navs: FiiNav[];
  payments: FiiPayment[];
  market?: FiiMarket; // falta em quem foi buscado antes de o app ler estes dados
}
export type FiiLevel = "more" | "same" | "less";
export interface FiiAnalysis {
  yearly: string | null; // R$ por cota em 12 meses
  yield: string | null; // %, 2 casas
  pvp: string | null; // 2 casas
  change: string | null; // variação do preço em 12 meses, %, 1 casa
  nav: FiiNav | null;
  payingMonths: number;
  income: string | null; // rendimento de 12 meses ÷ valor patrimonial, %, 2 casas
  pvpYearAgo: string | null;
  reading: { income: FiiLevel; price: FiiLevel } | null; // contra os pares; null = faltam dados
  notes: string[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
export const middle = (values: Decimal[]): Decimal => {
  const v = [...values].sort((a, b) => a.cmp(b));
  const half = v.length >> 1;
  return v.length % 2 === 1 ? v[half]! : v[half - 1]!.plus(v[half]!).div(2);
};
// Até 5% de distância da mediana dos pares é "parecido": escolha nossa.
export const level = (v: Decimal, peer: string): FiiLevel => {
  const ratio = v.div(peer);
  return ratio.gt("1.05") ? "more" : ratio.lt("0.95") ? "less" : "same";
};
const label = (month: string) => `${month.slice(5, 7)}/${month.slice(0, 4)}`;

export function analyzeFii(d: FiiData): FiiAnalysis {
  const yearAgo = `${Number(d.priceDate.slice(0, 4)) - 1}${d.priceDate.slice(4)}`;
  const byDate = new Map<string, FiiPayment>();
  for (const p of d.payments) if (p.date > yearAgo && p.date <= d.priceDate && p.id >= (byDate.get(p.date)?.id ?? 0)) byDate.set(p.date, p);
  const payments = [...byDate.values()];
  const payingMonths = new Set(payments.map((p) => p.date.slice(0, 7))).size;
  const yearly = payments.length === 0 ? null : payments.reduce((s, p) => s.plus(p.amount), new Decimal(0));
  const navs = [...d.navs].sort((a, b) => a.month.localeCompare(b.month));
  const nav = navs.at(-1) ?? null;
  const price = new Decimal(d.price);

  // Cota dividida ou agrupada: os rendimentos e os preços de antes não se comparam com os de hoje.
  const recent = navs.filter((n) => n.month >= yearAgo.slice(0, 7));
  const split = recent.some((n, i) => i > 0 && (new Decimal(n.value).div(recent[i - 1]!.value).gt(1.5) || new Decimal(recent[i - 1]!.value).div(n.value).gt(1.5)));

  // Duas casas, como na tela: a faixa nunca contradiz o número mostrado.
  const dy = yearly?.div(price).times(100).toDecimalPlaces(2) ?? null;
  const pvp = nav === null ? null : price.div(nav.value).toDecimalPlaces(2);
  const income = yearly !== null && nav !== null && !split ? yearly.div(nav.value).times(100).toDecimalPlaces(2) : null;
  const oldNav = navs.filter((n) => n.month <= yearAgo.slice(0, 7)).at(-1);
  const pvpYearAgo = d.priceYearAgo === null || oldNav === undefined || split || monthsBetween(oldNav.month, yearAgo) > 2 ? null : new Decimal(d.priceYearAgo).div(oldNav.value).toDecimalPlaces(2);
  const change = d.priceYearAgo === null || split ? null : price.div(d.priceYearAgo).minus(1).times(100).toDecimalPlaces(1);

  const notes: string[] = [];
  if (split) notes.push("O valor da cota mudou demais de um mês para o outro, como num desdobramento. O rendimento de 12 meses pode estar errado, por isso o fundo fica sem comparação.");
  if (nav === null) notes.push("Sem valor patrimonial na CVM.");
  else if (monthsBetween(nav.month, d.priceDate) > 2) notes.push(`O último valor patrimonial na CVM é de ${label(nav.month)}: o P/VP pode estar defasado.`);
  if (yearly === null) notes.push("Nenhum rendimento avisado em 12 meses.");
  else if (payingMonths < 11) notes.push(`Só ${payingMonths} ${payingMonths === 1 ? "mês" : "meses"} com rendimento em 12: o dividend yield pode não representar um ano.`);
  if (change?.lte(-20)) notes.push("O preço caiu muito em 12 meses. Isso sozinho aumenta o dividend yield e baixa o P/VP: veja o motivo da queda.");
  // Mês bem acima do comum costuma ser lucro de uma venda, que não se repete. E a soma de 12 meses esconde um corte recente.
  if (yearly !== null && !split && payingMonths >= 6) {
    const byMonth = new Map<string, Decimal>();
    for (const p of payments) byMonth.set(p.date.slice(0, 7), (byMonth.get(p.date.slice(0, 7)) ?? new Decimal(0)).plus(p.amount));
    const usual = middle([...byMonth.values()]);
    const high = [...byMonth.values()].filter((v) => v.gt(usual.times("1.5")));
    if (high.length > 0) {
      const without = high.reduce((sum, v) => sum.minus(v).plus(usual), yearly).div(price).times(100).toFixed(2).replace(".", ",");
      notes.push(`Em ${high.length} ${high.length === 1 ? "mês" : "meses"}, o fundo pagou mais de 1,5 vez o mês comum, o que pode não se repetir. Com o valor comum, o dividend yield seria de ${without}%.`);
    }
    const last = byMonth.get([...byMonth.keys()].sort().at(-1)!)!;
    if (last.lt(usual.times("0.8"))) notes.push(`O último rendimento foi ${new Decimal(1).minus(last.div(usual)).times(100).toFixed(0)}% menor que o do mês comum: a renda de 12 meses pode não se repetir.`);
  }
  const m = d.market;
  if (m?.paidOut && new Decimal(m.paidOut.percent).gt(105)) notes.push(`Em 12 meses até ${label(m.paidOut.until)}, declarou de rendimento ${m.paidOut.percent.replace(".", ",")}% do resultado de caixa: pagou mais do que gerou.`);
  if (m?.vacancy?.reversed) notes.push(`A vacância informada à CVM, de ${m.vacancy.percent.replace(".", ",")}%, parece ser a ocupação: confira no relatório do fundo.`);
  if (m && m.kind === null) notes.push("A CVM não traz os ativos deste fundo: fica sem pares para comparar.");

  return {
    yearly: yearly?.toString() ?? null, yield: dy?.toFixed(2) ?? null, pvp: pvp?.toFixed(2) ?? null, change: change?.toFixed(1) ?? null,
    nav, payingMonths, income: income?.toFixed(2) ?? null, pvpYearAgo: pvpYearAgo?.toFixed(2) ?? null, notes,
    reading: income === null || pvp === null || !m?.peers?.income ? null : { income: level(income, m.peers.income), price: level(pvp, m.peers.pvp) },
  };
}

export interface B3Quote {
  price: string;
  isin: string;
  name: string;
  date: string;
  volume: string; // R$ negociados no dia
}
// Arquivo diário de cotações da B3 (COTAHIST, posições fixas). Só o mercado à vista. Código → fechamento.
export function parseB3Prices(text: string): Map<string, B3Quote> {
  if (!text.startsWith("00COTAHIST")) throw new Error("arquivo de cotações da B3 fora do formato");
  const prices = new Map<string, B3Quote>();
  for (const l of text.split(/\r?\n/)) {
    if (!l.startsWith("01") || l.slice(24, 27) !== "010") continue;
    const [day, cents, volume, isin] = [l.slice(2, 10), l.slice(108, 121), l.slice(170, 188), l.slice(230, 242)];
    if (!/^\d{8}$/.test(day) || !/^\d{13}$/.test(cents) || !/^\d{18}$/.test(volume) || !/^[A-Z0-9]{12}$/.test(isin)) throw new Error("arquivo de cotações da B3 fora do formato");
    const lot = Number(l.slice(210, 217)) || 1; // alguns papéis são cotados por 100 ou 1.000
    prices.set(l.slice(12, 24).trim(), {
      price: lot === 1 ? new Decimal(cents).div(100).toFixed(2) : new Decimal(cents).div(100).div(lot).toString(), isin, volume: new Decimal(volume).div(100).toFixed(2), name: l.slice(27, 39).trim(), date: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`,
    });
  }
  return prices;
}

// Colunas pedidas de um CSV da CVM, pelo nome.
export function cvmRows(text: string, names: readonly string[]): string[][] {
  const [head, ...lines] = text.split(/\r?\n/).map((l) => l.split(";"));
  const at = names.map((n) => head!.indexOf(n));
  if (at.includes(-1)) throw new Error("informe da CVM fora do formato");
  return lines.filter((l) => l.length === head!.length).map((l) => at.map((i) => l[i]!.trim()));
}

// Informe mensal da CVM (CSV): ISIN → CNPJs que o usam, cada um com o valor patrimonial da cota por mês.
// Um fundo pode informar o ISIN de outro, por engano: quem chama decide qual CNPJ é o certo.
export function parseCvmNavs(general: string, complement: string, isins: ReadonlySet<string>): Map<string, Map<string, FiiNav[]>> {
  const isinOf = new Map<string, string>();
  for (const [cnpj, isin] of cvmRows(general, ["CNPJ_Fundo_Classe", "Codigo_ISIN"])) if (isins.has(isin!)) isinOf.set(cnpj!, isin!);
  // A maior versão corrige as anteriores do mesmo mês.
  const latest = new Map<string, { version: number; value: string }>();
  for (const [cnpj, date, version, value] of cvmRows(complement, ["CNPJ_Fundo_Classe", "Data_Referencia", "Versao", "Valor_Patrimonial_Cotas"])) {
    const key = `${cnpj}|${date!.slice(0, 7)}`;
    if (isinOf.has(cnpj!) && Number(version) >= (latest.get(key)?.version ?? 0)) latest.set(key, { version: Number(version), value: value!.replace(",", ".") });
  }
  const result = new Map<string, Map<string, FiiNav[]>>();
  for (const [cnpj, isin] of isinOf) result.set(isin, (result.get(isin) ?? new Map<string, FiiNav[]>()).set(cnpj.replace(/\D/g, ""), []));
  for (const [key, { value }] of latest) {
    const [cnpj, month] = key.split("|") as [string, string];
    // Vazio, zero ou negativo não serve para o P/VP: fica sem dado.
    if (/^\d+(\.\d+)?$/.test(value) && new Decimal(value).gt(0)) result.get(isinOf.get(cnpj)!)!.get(cnpj.replace(/\D/g, ""))!.push({ month, value });
  }
  return result;
}

// Aviso de rendimento (XML estruturado). Só a cota pedida: recibos de subscrição têm código próprio.
// Amortização devolve capital e não conta como rendimento.
export function parseFiiPayment(xml: string, id: number, ticker: string): FiiPayment | null {
  if (!xml.includes("<InformeRendimentos>")) throw new Error("aviso de rendimento fora do formato");
  const tag = (text: string, name: string) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(text)?.[1]?.trim();
  // Da primeira abertura até o fim do texto: uma passada, mesmo num aviso quebrado.
  const from = (text: string, open: string) => (text.includes(open) ? text.slice(text.indexOf(open) + open.length) : null);
  for (const part of xml.split("</Provento>").slice(0, -1)) {
    const block = from(part, "<Provento>");
    if (block === null) continue;
    const [income, closed] = from(block, "<Rendimento>")?.split("</Rendimento>", 2) ?? [];
    if (tag(block, "CodNegociacao") !== ticker || income === undefined || closed === undefined) continue;
    const [date, amount] = [tag(income, "DataBase"), tag(income, "ValorProvento")?.replace(",", ".")];
    if (date === undefined || amount === undefined || !DAY.test(date) || !/^\d+(\.\d+)?$/.test(amount)) throw new Error("aviso de rendimento fora do formato");
    return { id, date, amount };
  }
  return null;
}

const digits = (cnpj: string) => cnpj.replace(/\D/g, "");
const num = (v: string) => new Decimal(/^-?\d+([.,]\d+)?$/.test(v) ? v.replace(",", ".") : 0); // vazio soma zero
const KEY = ["CNPJ_Fundo_Classe", "Data_Referencia", "Versao"] as const;
const PAPER = ["CRI", "CRI_CRA", "LCI", "LCI_LCA", "LIG", "Letras_Hipotecarias"];
const BRICK = ["Direitos_Bens_Imoveis", "Acoes_Sociedades_Atividades_FII", "Cotas_Sociedades_Atividades_FII"]; // e empresas donas de imóvel
const DEBT = ["Obrigacoes_Aquisicao_Imoveis", "Obrigacoes_Securitizacao_Recebiveis"];

// Uma linha por fundo e mês, com a versão mais nova. Colunas depois de KEY.
function latestRows(texts: readonly string[], names: readonly string[]): Map<string, Map<string, string[]>> {
  const kept = new Map<string, Map<string, { version: number; row: string[] }>>();
  for (const text of texts) {
    for (const [cnpj, date, version, ...row] of cvmRows(text, [...KEY, ...names])) {
      const months = kept.get(digits(cnpj!)) ?? new Map<string, { version: number; row: string[] }>();
      if (Number(version) >= (months.get(date!.slice(0, 7))?.version ?? 0)) months.set(date!.slice(0, 7), { version: Number(version), row });
      kept.set(digits(cnpj!), months);
    }
  }
  return new Map([...kept].map(([cnpj, months]) => [cnpj, new Map([...months].map(([m, k]) => [m, k.row]))]));
}
const newest = <T>(months: Map<string, T> | undefined): { month: string; row: T } | null => {
  const month = months && [...months.keys()].sort().at(-1);
  return month === undefined ? null : { month, row: months!.get(month)! };
};

// Quatro trimestres até o último informado. A CVM recebe o acumulado do semestre: em março e setembro só há um trimestre nele.
function fourQuarters(months: Map<string, string[]>): { until: string; declared: Decimal; result: Decimal } | null {
  const until = [...months.keys()].filter((m) => /-(03|06|09|12)$/.test(m)).sort().at(-1);
  if (until === undefined) return null;
  const [year, quarter] = [Number(until.slice(0, 4)), Number(until.slice(5)) / 3];
  const at = (back: number) => {
    const q = year * 4 + quarter - 1 - back;
    return months.get(`${Math.floor(q / 4)}-${String(((q % 4) + 1) * 3).padStart(2, "0")}`);
  };
  // Semestre fechado: ele e o anterior. No meio dele: o trimestre, o semestre anterior e o que falta do outro.
  const parts: [number, 1 | -1][] = quarter % 2 === 0 ? [[0, 1], [2, 1]] : [[0, 1], [1, 1], [3, 1], [4, -1]];
  let [declared, result] = [new Decimal(0), new Decimal(0)];
  for (const [back, sign] of parts) {
    const row = at(back);
    if (row === undefined || row[0] === "" || row[1] === "") return null;
    declared = declared.plus(num(row[0]!).times(sign));
    result = result.plus(num(row[1]!).times(sign));
  }
  return { until, declared, result };
}

export interface CvmReports {
  general: string[]; // informe mensal
  complement: string[];
  assets: string[];
  results: string[]; // informe trimestral
  properties: string[];
}
export const MIN_VOLUME = 100_000; // R$ no dia: fundo ou ação que quase não negocia tem preço que diz pouco
export const MIN_PEERS = 5;

// CNPJ → tipo, pares e alertas. Os pares são os fundos do mesmo tipo negociados no último pregão.
export function fiiMarket(reports: CvmReports, prices: ReadonlyMap<string, B3Quote>): Map<string, FiiMarket> {
  const assets = latestRows(reports.assets, ["Total_Investido", ...PAPER, ...BRICK, "FII", ...DEBT]);
  const sizes = latestRows(reports.complement, ["Valor_Patrimonial_Cotas", "Patrimonio_Liquido", "Valor_Ativo"]);
  const results = latestRows(reports.results, ["Rendimentos_Declarados", "Resultado_Financeiro_Liquido_Acumulado"]);

  // Vacância pela área, só dos imóveis prontos para renda. Um fundo tem várias linhas por trimestre: soma as da versão mais nova.
  const areas = new Map<string, { month: string; version: number; vacant: Decimal; total: Decimal }>();
  for (const text of reports.properties) {
    for (const [cnpj, date, version, kind, area, vacancy] of cvmRows(text, [...KEY, "Classe", "Area", "Percentual_Vacancia"])) {
      if (kind !== "Imóveis para renda acabados" || vacancy === "" || num(area!).lte(0)) continue;
      const [id, month, v] = [digits(cnpj!), date!.slice(0, 7), Number(version)];
      let a = areas.get(id);
      if (!a || month > a.month || (month === a.month && v > a.version)) areas.set(id, (a = { month, version: v, vacant: new Decimal(0), total: new Decimal(0) }));
      if (month !== a.month || v !== a.version) continue;
      a.vacant = a.vacant.plus(num(area!).times(num(vacancy!)));
      a.total = a.total.plus(num(area!));
    }
  }

  const result = new Map<string, FiiMarket>();
  const incomes = new Map<string, Decimal>();
  for (const [cnpj, months] of sizes) {
    const [size, own] = [newest(months)!.row, newest(assets.get(cnpj))?.row.map(num)];
    const sum = (from: number, count: number) => own!.slice(from, from + count).reduce((s, v) => s.plus(v), new Decimal(0));
    let kind: FiiKind | null = null;
    if (own?.[0]!.gt(0)) {
      const shares: [FiiKind, Decimal][] = [["paper", sum(1, PAPER.length)], ["brick", sum(1 + PAPER.length, BRICK.length)], ["funds", sum(1 + PAPER.length + BRICK.length, 1)]];
      kind = shares.find(([, v]) => v.times(3).gte(own[0]!.times(2)))?.[0] ?? "mixed"; // dois terços num tipo só
    }
    const total = num(size[2]!);
    const debt = own && total.gt(0) ? sum(2 + PAPER.length + BRICK.length, DEBT.length).div(total).times(100) : null;
    const year = fourQuarters(results.get(cnpj) ?? new Map());
    if (year?.declared.gt(0) && num(size[1]!).gt(0)) incomes.set(cnpj, year.declared.div(num(size[1]!)).times(100));
    const area = areas.get(cnpj);
    const vacant = area?.vacant.div(area.total).times(100);
    result.set(cnpj, {
      kind, peers: null, debt: debt?.toFixed(1) ?? null,
      vacancy: vacant ? { percent: vacant.toFixed(1), month: area!.month, reversed: vacant.gt(80) } : null,
      paidOut: year?.declared.gt(0) && year.result.gt(0) ? { percent: year.declared.div(year.result).times(100).toFixed(1), until: year.until } : null,
    });
  }

  const cnpjs = new Map<string, Set<string>>(); // ISIN usado por dois fundos não entra: não se sabe de quem é o preço
  for (const text of reports.general) for (const [cnpj, isin] of cvmRows(text, ["CNPJ_Fundo_Classe", "Codigo_ISIN"])) cnpjs.set(isin!, (cnpjs.get(isin!) ?? new Set()).add(digits(cnpj!)));
  const groups = new Map<FiiKind, { pvp: Decimal[]; income: Decimal[] }>();
  for (const { isin, price, volume } of prices.values()) {
    const [cnpj, ...others] = cnpjs.get(isin) ?? [];
    const kind = cnpj === undefined || others.length > 0 ? null : result.get(cnpj)?.kind;
    if (!kind || new Decimal(volume).lt(MIN_VOLUME)) continue;
    const nav = num(newest(sizes.get(cnpj!))!.row[0]!);
    if (nav.lte(0)) continue;
    const group = groups.get(kind) ?? { pvp: [], income: [] };
    group.pvp.push(new Decimal(price).div(nav));
    const income = incomes.get(cnpj!);
    if (income) group.income.push(income);
    groups.set(kind, group);
  }
  for (const m of result.values()) {
    const g = m.kind && groups.get(m.kind);
    if (g && g.pvp.length >= MIN_PEERS) m.peers = { count: g.pvp.length, pvp: middle(g.pvp).toFixed(2), income: g.income.length >= MIN_PEERS ? middle(g.income).toFixed(2) : null };
  }
  return result;
}
