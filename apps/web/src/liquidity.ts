import { Decimal } from "decimal.js";
import { type AssetClass, defaultClass } from "./allocation";
import type { ReserveOption } from "./reserve";

// Em quanto tempo cada investimento vira dinheiro na conta, contado do pedido.
export interface LiquidityTerm {
  account: string;
  asset: string;
  term: string; // "31c" = dias corridos, "2u" = dias úteis, "maturity" = só no vencimento, "locked" = sem resgate agora
}

// Padrão por classe. Só entram regras gerais; fundo e previdência mudam de um para outro, e o app não chuta.
// Bolsa: a venda liquida em 2 dias úteis (gov.br/investidor, "Liquidação e custódia"; B3, página de FII).
// Tesouro Direto: no mesmo dia para pedido até as 13h; depois disso, no dia útil seguinte (gov.br/tesouronacional).
// Renda fixa: o arquivo da corretora não diz se há resgate antes, então vale o pior caso, o vencimento.
const BY_CLASS: Record<string, string> = { Caixa: "0u", Ações: "2u", "Fundos Imobiliários": "2u", "Tesouro Direto": "1u", "Renda Fixa": "maturity", COE: "maturity" };

export interface LiquidityRow extends ReserveOption {
  standard: string | null; // prazo padrão; null = o app não sabe
  own: string | null; // o que o usuário informou
  term: string | null; // o que vale
}
export function liquidityRows(options: readonly ReserveOption[], classes: readonly AssetClass[], locked: readonly string[], terms: readonly LiquidityTerm[]): LiquidityRow[] {
  return options.map((o) => {
    const { account, asset } = o;
    if (asset === null) return { ...o, standard: "0u", own: null, term: "0u" }; // conta de banco
    const className = classes.find((c) => c.account === account && c.asset === asset)?.className ?? defaultClass(asset);
    const standard = locked.includes(account) ? "locked" : asset === "Proventos a receber" ? "maturity" : (BY_CLASS[className ?? ""] ?? null);
    const own = terms.find((t) => t.account === account && t.asset === asset)?.term ?? null;
    return { ...o, standard, own, term: own ?? standard };
  });
}

// Dias corridos, para comparar; 5 dias úteis = 1 semana. null = não depende de pedir.
function days(term: string | null): number | null {
  const [, n, unit] = /^(\d+)([cu])$/.exec(term ?? "") ?? [];
  return n === undefined ? null : unit === "c" ? Number(n) : Number(n) <= 1 ? Number(n) : Math.ceil((Number(n) * 7) / 5);
}

export const BANDS = ["Até 1 dia útil", "Até 1 semana", "Até 1 mês", "Mais de 1 mês", "Só no vencimento", "Sem resgate agora", "Falta informar"] as const;
const TIMED = 4; // as faixas com prazo, que se acumulam
export function bandOf(term: string | null): number {
  const n = days(term);
  if (n !== null) return n <= 1 ? 0 : n <= 7 ? 1 : n <= 31 ? 2 : 3;
  return term === "maturity" ? 4 : term === "locked" ? 5 : 6;
}
export const WITHIN_MONTH = 2;

export interface BandRow {
  name: string;
  value: Decimal;
  upTo: Decimal | null; // esta faixa e as mais rápidas; null = faixa sem prazo
}
export function bandRows(rows: readonly LiquidityRow[]): BandRow[] {
  const total = (test: (band: number) => boolean) => rows.filter((r) => test(bandOf(r.term))).reduce((s, r) => s.plus(r.value), new Decimal(0));
  return BANDS.map((name, i) => ({ name, value: total((b) => b === i), upTo: i < TIMED ? total((b) => b <= i) : null })).filter((b) => !b.value.isZero());
}

// Do mais rápido ao mais lento; na mesma rapidez, o maior primeiro.
export const byLiquidity = (a: LiquidityRow, b: LiquidityRow) =>
  bandOf(a.term) - bandOf(b.term) || (days(a.term) ?? 0) - (days(b.term) ?? 0) || b.value.comparedTo(a.value);

// O nome do título traz o mês do vencimento: "CDB BANCO X - JUN/2028 · Renda Fixa".
const maturity = (asset: string | null) => /\b[a-z]{3}\/\d{4}\b/i.exec(asset ?? "")?.[0].toLowerCase();
export function termText(term: string | null, asset: string | null): string {
  if (term === null) return "falta informar";
  if (term === "locked") return "sem resgate agora";
  if (term === "maturity") return asset === "Proventos a receber" ? "na data do pagamento" : maturity(asset) ? `no vencimento, ${maturity(asset)}` : "no vencimento";
  const n = Number.parseInt(term, 10);
  if (n === 0) return "no mesmo dia";
  return `${n} ${n === 1 ? "dia" : "dias"} ${term.endsWith("u") ? (n === 1 ? "útil" : "úteis") : n === 1 ? "corrido" : "corridos"}`;
}
