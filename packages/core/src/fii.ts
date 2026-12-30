import { Decimal } from "decimal.js";

// Fundos imobiliários pelo método 2 em 1: renda (dividend yield de 12 meses) e preço (P/VP) olhados juntos.
// O método classifica pelos números; não sabe da qualidade do fundo nem do que serve para cada pessoa.

export type FiiBand = "discount" | "fair" | "expensive" | "outside";
export const FII_BAND_LABEL: Record<FiiBand, string> = {
  discount: "Renda + desconto", fair: "Preço justo", expensive: "Sobrevalorizado", outside: "Fora do método",
};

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
}
export interface FiiAnalysis {
  yearly: string | null; // R$ por cota em 12 meses
  yield: string | null; // %, 2 casas
  pvp: string | null; // 2 casas
  change: string | null; // variação do preço em 12 meses, %, 1 casa
  nav: FiiNav | null;
  payingMonths: number;
  band: FiiBand | null; // null = faltam dados para classificar
  notes: string[];
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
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
  const change = d.priceYearAgo === null || split ? null : price.div(d.priceYearAgo).minus(1).times(100).toDecimalPlaces(1);

  const notes: string[] = [];
  if (split) notes.push("O valor da cota mudou demais de um mês para o outro, como num desdobramento. O rendimento de 12 meses pode estar errado, por isso o fundo fica sem faixa.");
  if (nav === null) notes.push("Sem valor patrimonial na CVM.");
  else if (monthsBetween(nav.month, d.priceDate) > 2) notes.push(`O último valor patrimonial na CVM é de ${label(nav.month)}: o P/VP pode estar defasado.`);
  if (yearly === null) notes.push("Nenhum rendimento avisado em 12 meses.");
  else if (payingMonths < 11) notes.push(`Só ${payingMonths} ${payingMonths === 1 ? "mês" : "meses"} com rendimento em 12: o dividend yield pode não representar um ano.`);
  if (change?.lte(-20)) notes.push("O preço caiu muito em 12 meses. Isso sozinho aumenta o dividend yield e baixa o P/VP: veja o motivo da queda.");

  return {
    yearly: yearly?.toString() ?? null, yield: dy?.toFixed(2) ?? null, pvp: pvp?.toFixed(2) ?? null, change: change?.toFixed(1) ?? null,
    nav, payingMonths, band: dy === null || pvp === null || split ? null : fiiBand(dy, pvp), notes,
  };
}

// Limites do método, nesta ordem.
export function fiiBand(dy: Decimal.Value, pvp: Decimal.Value): FiiBand {
  const [y, p] = [new Decimal(dy), new Decimal(pvp)];
  if (y.gte(9) && p.lte(1)) return "discount";
  if (y.gte("8.5") && p.lte("1.05")) return "fair";
  return p.gt("1.15") ? "expensive" : "outside";
}

// Arquivo diário de cotações da B3 (COTAHIST, posições fixas). Só o mercado à vista. Código → fechamento.
export function parseB3Prices(text: string): Map<string, { price: string; isin: string; name: string; date: string }> {
  if (!text.startsWith("00COTAHIST")) throw new Error("arquivo de cotações da B3 fora do formato");
  const prices = new Map<string, { price: string; isin: string; name: string; date: string }>();
  for (const l of text.split(/\r?\n/)) {
    if (!l.startsWith("01") || l.slice(24, 27) !== "010") continue;
    const [day, cents, isin] = [l.slice(2, 10), l.slice(108, 121), l.slice(230, 242)];
    if (!/^\d{8}$/.test(day) || !/^\d{13}$/.test(cents) || !/^[A-Z0-9]{12}$/.test(isin)) throw new Error("arquivo de cotações da B3 fora do formato");
    prices.set(l.slice(12, 24).trim(), {
      price: new Decimal(cents).div(100).toFixed(2), isin, name: l.slice(27, 39).trim(), date: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`,
    });
  }
  return prices;
}

// Informe mensal da CVM (CSV): ISIN → CNPJs que o usam, cada um com o valor patrimonial da cota por mês.
// Um fundo pode informar o ISIN de outro, por engano: quem chama decide qual CNPJ é o certo.
export function parseCvmNavs(general: string, complement: string, isins: ReadonlySet<string>): Map<string, Map<string, FiiNav[]>> {
  const rows = (text: string, names: string[]) => {
    const [head, ...lines] = text.split(/\r?\n/).map((l) => l.split(";"));
    const at = names.map((n) => head!.indexOf(n));
    if (at.includes(-1)) throw new Error("informe mensal da CVM fora do formato");
    return lines.filter((l) => l.length === head!.length).map((l) => at.map((i) => l[i]!.trim()));
  };
  const isinOf = new Map<string, string>();
  for (const [cnpj, isin] of rows(general, ["CNPJ_Fundo_Classe", "Codigo_ISIN"])) if (isins.has(isin!)) isinOf.set(cnpj!, isin!);
  // A maior versão corrige as anteriores do mesmo mês.
  const latest = new Map<string, { version: number; value: string }>();
  for (const [cnpj, date, version, value] of rows(complement, ["CNPJ_Fundo_Classe", "Data_Referencia", "Versao", "Valor_Patrimonial_Cotas"])) {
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
