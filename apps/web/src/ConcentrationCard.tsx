import { useEffect, useState } from "react";
import { Decimal } from "decimal.js";
import { today } from "@finapp/core";
import { send, useSave } from "./api";
import { concentration, type Share, type StockRow, type UsRow } from "./concentration";
import { LoadError } from "./connection";
import { brl, comma, formatBRL, list } from "./format";
import type { AccountPosition } from "./netWorth";
import { day } from "./StockCard";
import type { BudgetResponse } from "./grid";
import { latestInvested, type Part } from "./summary";
import { read } from "./WealthCards";

// O peso de cada empresa e de cada setor no que está investido hoje, qualquer que seja o ano da tela.
export function ConcentrationCard({ version, saved }: { version: unknown; saved: number }) {
  const [loaded, setLoaded] = useState<[AccountPosition[], Part[], StockRow[], UsRow[]] | null>(null);
  const [payers, setPayers] = useState<string[]>([]);
  const { busy, error, setError, save } = useSave();
  useEffect(() => {
    const year = Number(today().slice(0, 4));
    Promise.all([read<AccountPosition[]>("/positions"), read<BudgetResponse>(`/budget/${year - 1}`), read<BudgetResponse>(`/budget/${year}`), read<StockRow[]>("/stocks"), read<UsRow[]>("/stocks/us"), read<string[]>("/stocks/payers")]).then(([p, before, current, s, u, pays]) => {
      setLoaded([p, latestInvested([before, current]), s, u]);
      setPayers(pays);
    }, () => setError("Não consegui calcular a concentração."));
  }, [version, saved, setError]);
  if (loaded === null) return error ? <LoadError>{error}</LoadError> : null;
  const [positions, balances, stocks, us] = loaded;
  const c = concentration(positions, balances, stocks, us);
  if (c.companies.length === 0) return null;

  const mark = (company: string, pays: boolean) => save(async () => setPayers((await send("/stocks/payers", { company, pays })) as string[]));
  const paying = c.companies.filter((s) => payers.includes(s.key));
  const all = new Decimal(c.stocks).div(c.total).times(100).toFixed(1);
  const unknown = us.filter((u) => u.cik === null).map((u) => u.ticker);
  const dates = [...new Set(positions.filter((p) => p.brl !== null).map((p) => p.asOf))].sort().map(day);
  const cells = (s: Share) => (<><td className="num">{formatBRL(s.value.toFixed(2))}</td><td className="num">{comma(s.ofTotal)}%</td><td className="num">{comma(s.ofStocks)}%</td></>);
  const head = <><th scope="col" className="num">Valor (R$)</th><th scope="col" className="num">Do investido</th><th scope="col" className="num">Das ações</th></>;
  return (
    <section className="card">
      <h2>Concentração em empresas e setores</h2>
      <p className="card-sub">As ações somam {brl(c.stocks.toFixed(2))}, {comma(all)}% do que está investido. A maior empresa é {c.companies[0]!.label}, com {comma(c.companies[0]!.ofTotal)}%, e o maior setor, {c.sectors[0]!.label}, com {comma(c.sectors[0]!.ofTotal)}%.</p>
      <div className="scroll-x">
        <table className="mini">
          <thead><tr><th scope="col">Empresa</th>{head}<th scope="col">Paga você?</th></tr></thead>
          <tbody>{c.companies.map((s) => (
            <tr key={s.key}><th scope="row">{s.label}</th>{cells(s)}
              <td><input type="checkbox" aria-label={`${s.label} também paga você`} checked={payers.includes(s.key)} disabled={busy} onChange={(e) => void mark(s.key, e.target.checked)} /></td></tr>
          ))}</tbody>
        </table>
      </div>
      {error && <p role="alert">{error}</p>}
      {paying.length > 0 && <p>Também paga você: {list(paying.map((s) => `${s.label}, ${comma(s.ofTotal)}% do investido`))}. Se a empresa for mal, a sua renda e este investimento podem cair juntos.</p>}
      <div className="scroll-x">
        <table className="mini">
          <thead><tr><th scope="col">Setor</th>{head}</tr></thead>
          <tbody>{c.sectors.map((s) => <tr key={s.key}><th scope="row">{s.label}</th>{cells(s)}</tr>)}</tbody>
        </table>
      </div>
      <p className="small">
        Não conta as empresas que estão dentro de fundos e ETFs, nem códigos de final 11: o peso real pode ser maior.
        {unknown.length > 0 && ` Também ficam de fora, por não terem número da SEC: ${list(unknown)}.`}
        {c.noRate.length > 0 && ` Sem o dólar do mês, ficou fora do total: ${list(c.noRate)}.`} Valores dos extratos de {list(dates)}.
        {c.typed.length > 0 && ` Entram no investido pelo último saldo lançado: ${list(c.typed)}.`}
      </p>
    </section>
  );
}
