import { Decimal } from "decimal.js";
import { money } from "../money.js";
import type { Holding, Position } from "../position.js";

// Extrato mensal da conta Global da XP (XP Investments US) em PDF, em português ou em inglês. Layout
// conferido em 28/12/2026 com os extratos de março a outubro de 2026. Os valores são em dólar.
// O layout anterior, da Apex (até fevereiro de 2026), não é lido.
// Os erros citam só o número da linha, nunca o conteúdo.
const LABELS = {
  en: { date: "Statement Date", cash: "Cash Balance", invested: "Securities Valuation", total: "Total Net Worth", portfolio: "PORTFOLIO" },
  pt: { date: "Data do extrato", cash: "Saldo disponível", invested: "Saldo investido", total: "Patrimônio Líquido Total", portfolio: "CARTEIRA" },
} as const;
const N = String.raw`(-?\d+(?:\.\d+)?)`;
// Descrição, símbolo, quantidade, alugados, preço, posição atual, posição anterior, variação %, % da carteira.
const ASSET = new RegExp(String.raw`^(.+) ([A-Z0-9.]+) ${Array(7).fill(N).join(" ")}$`);

export const isGlobalXp = (rows: readonly string[]) =>
  rows[0] === "XP Investments US LLC" && (rows.includes(LABELS.en.portfolio) || rows.includes(LABELS.pt.portfolio));

export function parseGlobalXp(rows: readonly string[]): Position {
  const lang = rows.includes(LABELS.pt.portfolio) ? "pt" : "en";
  const label = LABELS[lang];
  // "1.234,56" (pt) e "1,234.56" (en) viram "1234.56"; o resto da linha não muda.
  const plain = (row: string) =>
    row.split(" ").map((w) => {
      if (!/^-?\d[\d.,]*$/.test(w)) return w;
      return lang === "pt" ? w.replaceAll(".", "").replace(",", ".") : w.replaceAll(",", "");
    }).join(" ");
  const closing = (name: string) => {
    const m = rows.map((r) => new RegExp(`^${name} ${N} ${N}$`).exec(plain(r))).find((x) => x);
    if (!m) throw new Error("extrato da Global XP fora do formato conhecido");
    return new Decimal(m[2]!);
  };
  const [cash, invested, total] = [closing(label.cash), closing(label.invested), closing(label.total)];
  const asOf = rows.map((r) => new RegExp(String.raw`${label.date}: \d{4}-\d{2}-\d{2} - (\d{4}-\d{2}-\d{2})$`).exec(r)).find((x) => x)?.[1];
  if (!asOf) throw new Error("extrato da Global XP sem a data");

  const holding = (name: string, quantity: Decimal, price: Decimal, value: Decimal): Holding => ({
    month: asOf.slice(0, 7), asOf, name, quantity, price, value: money(value, "USD"),
  });
  const holdings: Holding[] = [];
  let pending: { name: string; quantity: Decimal; price: Decimal; value: Decimal } | null = null;
  let closed = false;
  // As duas linhas depois do título são o cabeçalho da tabela.
  for (let i = rows.indexOf(label.portfolio) + 3; i < rows.length && !closed; i++) {
    const row = plain(rows[i]!);
    if (pending) {
      // Segunda linha do ativo: o resto da descrição, se houver, e o CUSIP.
      const rest = /^(?:(.+) )?[A-Z0-9]{9}$/.exec(rows[i]!);
      if (!rest) throw new Error(`linha ${i + 1} fora do formato`);
      holdings.push(holding(rest[1] ? `${pending.name} ${rest[1]}` : pending.name, pending.quantity, pending.price, pending.value));
      pending = null;
      continue;
    }
    if (new RegExp(`^Total ${N} ${N}$`).test(row)) {
      closed = true;
      continue;
    }
    const m = ASSET.exec(row);
    if (!m) throw new Error(`linha ${i + 1} fora do formato`);
    const [quantity, price, value] = [new Decimal(m[3]!), new Decimal(m[5]!), new Decimal(m[6]!)];
    // O preço pode vir arredondado em centavos: a folga cresce com a quantidade.
    if (quantity.times(price).minus(value).abs().gt(quantity.abs().times("0.005").plus("0.01"))) throw new Error(`linha ${i + 1} não fecha`);
    pending = { name: `${m[2]} · ${m[1]}`, quantity, price, value };
  }
  const added = holdings.reduce((s, h) => s.plus(h.value.amount), new Decimal(0));
  if (!closed || !added.equals(invested)) throw new Error("a soma dos ativos não fecha com o saldo investido");
  if (!added.plus(cash).equals(total)) throw new Error("ativos e caixa não fecham com o patrimônio");
  return { account: "Global XP", holdings: [...holdings, holding("Caixa", cash, new Decimal(1), cash)] };
}
