import { Decimal } from "decimal.js";
import { SHARE, type StockData } from "@finapp/core";
import type { AccountPosition } from "./netWorth";
import type { Part } from "./summary";

// Quanto do dinheiro investido está em cada empresa e em cada setor. Só conta: não diz se é muito.
export type StockRow = { ticker: string; held: boolean; data: StockData | null };
export type UsRow = { ticker: string; name: string; cik: string | null; data: StockData | null };
export interface Share { key: string; label: string; value: Decimal; ofTotal: string; ofStocks: string }
export interface Concentration {
  total: Decimal; // tudo o que está investido, em reais
  stocks: Decimal; // só ações
  companies: Share[]; // da maior para a menor
  sectors: Share[];
  typed: string[]; // contas sem extrato: entram pelo saldo lançado
  noRate: string[]; // contas em dólar sem a taxa do mês: ficam fora do total
}

export function concentration(positions: readonly AccountPosition[], balances: readonly Part[], stocks: readonly StockRow[], us: readonly UsRow[]): Concentration {
  const known = positions.filter((p) => p.brl !== null);
  // Conta só com saldo digitado entra no total; o app não sabe o que há nela.
  const typed = balances.filter((b) => !positions.some((p) => p.account === b.name));
  const total = [...known.map((p) => p.brl!), ...typed.map((b) => b.amount)].reduce((s, v) => s.plus(v), new Decimal(0));

  const held = known.flatMap((p) => p.assets.flatMap((a) => {
    const [code, ...rest] = a.name.split(" · ");
    const value = new Decimal(p.total).isZero() ? new Decimal(0) : new Decimal(a.value).times(p.brl!).div(p.total);
    if (value.isZero()) return [];
    if (p.currency === "BRL") {
      // Ordinária e preferencial são a mesma empresa: as quatro letras.
      if (!SHARE.test(code!) || rest.join() !== "Ações") return [];
      return [{ key: code!.slice(0, 4), label: code!, value, sector: stocks.find((s) => s.ticker === code)?.data?.sector ?? null }];
    }
    const row = us.find((u) => u.ticker === code && u.cik !== null);
    // Dois tipos de ação com o mesmo número da SEC são a mesma empresa.
    return row ? [{ key: `${us.find((u) => u.cik === row.cik)!.ticker} EUA`, label: `${code} (EUA)`, value, sector: row.data?.sector ? `${row.data.sector} (EUA)` : null }] : [];
  }));
  const sum = held.reduce((s, h) => s.plus(h.value), new Decimal(0));
  const percent = (v: Decimal, of: Decimal) => (of.gt(0) ? v.div(of).times(100).toFixed(1) : "0.0");
  const by = (key: (h: (typeof held)[number]) => string, label: (list: typeof held) => string): Share[] =>
    [...new Set(held.map(key))].map((k) => {
      const list = held.filter((h) => key(h) === k);
      const value = list.reduce((s, h) => s.plus(h.value), new Decimal(0));
      return { key: k, label: label(list), value, ofTotal: percent(value, total), ofStocks: percent(value, sum) };
    }).sort((a, b) => b.value.cmp(a.value) || a.key.localeCompare(b.key));
  return {
    total, stocks: sum, typed: typed.filter((b) => !new Decimal(b.amount).isZero()).map((b) => b.name), noRate: positions.filter((p) => p.brl === null).map((p) => p.account),
    companies: by((h) => h.key, (list) => [...new Set(list.map((h) => h.label))].sort().join(" e ")),
    sectors: by((h) => h.sector ?? "Setor não informado", (list) => list[0]!.sector ?? "Setor não informado"),
  };
}
