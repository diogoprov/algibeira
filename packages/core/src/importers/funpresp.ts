import { Decimal } from "decimal.js";
import { money } from "../money.js";
import type { Holding, Position } from "../position.js";
import { isoDate, parseBRNumber } from "../statement.js";

// Extrato detalhado da FUNPRESP em PDF. Layout conferido em 28/12/2026. Cada contribuição traz a cota
// do dia em que foi recolhida, no começo do mês seguinte: antes desse depósito, as cotas valem o saldo
// do mês anterior. As cotas são contadas para trás, a partir do total oficial, e só até a última troca
// de perfil, que muda o número de cotas sem mostrar quanto.
// Os erros citam só o número da linha, nunca o conteúdo.
const N = String.raw`([\d.]+,\d{2})`;
const ROW = new RegExp(String.raw`^\d{2}/\d{4} (\d{2}/\d{2}/\d{4}) (\d+,\d{8}) \S+ \D+(13º )?${N} ${N} ${N} ${N} ${N} ${N} ${N} ([\d.]+,\d{5})$`);
const CHANGE = /^(\d{2})\/(\d{4}) Troca de Perfis de Investimentos$/;
const decimal = (s: string) => new Decimal(s.replaceAll(".", "").replace(",", "."));

export const isFunpresp = (rows: readonly string[]) =>
  rows.some((r) => r.includes("FUNPRESP-EXE")) && rows.includes("Contribuições Cotizadas Detalhado");

function previousMonth(iso: string): string {
  const [y, m] = iso.split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

export function parseFunpresp(rows: readonly string[]): Position {
  const start = rows.indexOf("Contribuições Cotizadas Detalhado");
  const end = rows.indexOf("Saldo da Conta");
  const quote = rows.map((r) => /^Atualizado até (\d{2}\/\d{2}\/\d{4}) \| Cota - R\$ (\d+,\d{8})$/.exec(r)).find((m) => m);
  const total = rows.slice(end).map((r) => /^Total ([\d.]+,\d{2}) ([\d.]+,\d{5}) ([\d.]+,\d{2})$/.exec(r)).find((m) => m);
  if (start === -1 || end === -1 || !quote || !total) throw new Error("extrato da FUNPRESP fora do formato conhecido");

  let lastChange = ""; // AAAA-MM
  const sponsors = new Map<string, Decimal>();
  const deposits: { date: string; price: Decimal; reserve: Decimal; units: Decimal }[] = [];
  for (let i = start + 1; i < end; i++) {
    const change = CHANGE.exec(rows[i]!);
    if (change) {
      const month = `${change[2]}-${change[1]}`;
      if (month > lastChange) lastChange = month;
      continue;
    }
    const m = ROW.exec(rows[i]!);
    if (!m) {
      if (/^\d{2}\/\d{4} /.test(rows[i]!)) throw new Error(`linha ${i + 1} fora do formato`);
      continue; // cabeçalho da tabela
    }
    const [own, sponsor, sum, risk, extra, fee, reserve] = m.slice(4, 11).map(parseBRNumber) as [Decimal, Decimal, Decimal, Decimal, Decimal, Decimal, Decimal];
    const [price, units] = [decimal(m[2]!), decimal(m[11]!)];
    const closes = own.plus(sponsor).equals(sum) && risk.plus(extra).plus(fee).plus(reserve).equals(sum);
    if (!closes || units.times(price).minus(reserve).abs().gt("0.02")) throw new Error(`linha ${i + 1} não fecha`);
    // O 13º fica fora: o imposto dele é à parte.
    const paid = isoDate(m[1]!).slice(0, 7);
    if (!m[3]) sponsors.set(paid, sponsor.plus(sponsors.get(paid) ?? 0));
    deposits.push({ date: isoDate(m[1]!), price, reserve, units });
  }

  const [saved, units, balance] = [parseBRNumber(total[1]!), decimal(total[2]!), parseBRNumber(total[3]!)];
  const [asOf, price] = [isoDate(quote[1]!), decimal(quote[2]!)];
  if (!deposits.reduce((s, d) => s.plus(d.reserve), new Decimal(0)).equals(saved)) throw new Error("a soma da reserva não fecha com o total");
  if (!units.times(price).toDecimalPlaces(2).equals(balance)) throw new Error("o saldo não fecha com as cotas");

  const holding = (month: string, day: string, quantity: Decimal, p: Decimal): Holding => ({
    month, asOf: day, name: "Cotas do plano", quantity, price: p, value: money(quantity.times(p).toDecimalPlaces(2), "BRL"),
  });
  const priced = deposits.filter((d) => !d.price.isZero() && d.date.slice(0, 7) > lastChange);
  const days = [...new Set(priced.map((d) => d.date))].sort();
  const byMonth = new Map<string, Holding>();
  for (const day of days) {
    const prices = priced.filter((d) => d.date === day).map((d) => d.price);
    if (prices.some((p) => !p.equals(prices[0]!))) throw new Error("duas cotas diferentes no mesmo dia");
    const month = previousMonth(day);
    if (byMonth.has(month)) continue; // segundo depósito do mês: vale o primeiro, mais perto da virada
    const later = deposits.filter((d) => d.date >= day).reduce((s, d) => s.plus(d.units), new Decimal(0));
    byMonth.set(month, holding(month, day, units.minus(later), prices[0]!));
  }
  byMonth.set(asOf.slice(0, 7), holding(asOf.slice(0, 7), asOf, units, price));
  return { account: "FUNPRESP", holdings: [...byMonth.values()], sponsors: [...sponsors].map(([month, amount]) => ({ month, amount })) };
}
