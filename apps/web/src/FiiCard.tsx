import { type FormEvent, Fragment, useEffect, useState } from "react";
import { Decimal } from "decimal.js";
import { analyzeFii, FII_KIND_LABEL, type FiiAnalysis, type FiiData, type FiiMarket } from "@finapp/core";
import { send, useSave } from "./api";
import { LoadError } from "./connection";
import { yearlyCdi } from "./Debts";
import { comma, formatBRL, list } from "./format";
import type { MonthRates } from "./netWorth";
import { read } from "./WealthCards";

type FiiRow = { ticker: string; held: boolean; data: FiiData | null };
const value = (v: string | null, unit = "") => (v === null ? "—" : `${comma(v)}${unit}`);
const day = (d: string) => d.split("-").reverse().join("/");

const monthYear = (m: string) => m.split("-").reverse().join("/");

// CDI de 12 meses e o que ele rendeu acima do IPCA, nos mesmos meses fechados.
export function yearlyInterest(rates: readonly MonthRates[], on: string): { cdi: string; real: string } | null {
  const both = rates.filter((r) => r.cdi !== null && r.ipca !== null);
  const factor = (percent: string) => new Decimal(percent).div(100).plus(1);
  const cdi = yearlyCdi(both, on);
  const real = yearlyCdi(both.map((r) => ({ ...r, cdi: factor(r.cdi!).div(factor(r.ipca!)).minus(1).times(100).toString() })), on); // a mesma conta, sem a inflação
  return cdi && real && { cdi: cdi.percent, real: real.percent };
}

// Aluguel costuma subir com a inflação: fundo de imóveis se compara com o juro real. Os outros distribuem
// a correção monetária junto com o rendimento: com o CDI inteiro.
function aboveInterest(dy: string | null, market: FiiMarket | undefined, interest: { cdi: string; real: string } | null) {
  if (dy === null || !market?.kind || interest === null) return null;
  const [name, rate] = market.kind === "brick" ? ["juro real", interest.real] : ["CDI", interest.cdi];
  const points = new Decimal(dy).minus(rate);
  return { points: `${points.isNegative() ? "−" : "+"}${comma(points.abs().toFixed(2))}`, against: `${name} ${comma(rate)}%` };
}

const INCOME = { more: "rende mais", same: "rende parecido", less: "rende menos" };
const PRICE = { more: "custa mais", same: "custa parecido", less: "custa menos" };
// O que se lê do fundo: a posição entre os pares e o que a CVM informa sobre dívida e vacância.
function summary(a: FiiAnalysis, m: FiiMarket | undefined): string {
  if (!m) return "Clique em “Atualizar da B3 e da CVM” para comparar com fundos do mesmo tipo.";
  const parts: string[] = [];
  if (a.reading && m.kind && m.peers) parts.push(`Comparado a ${m.peers.count} do mesmo tipo (${FII_KIND_LABEL[m.kind]}): ${INCOME[a.reading.income]} e ${PRICE[a.reading.price]}, sobre o patrimônio.`);
  if (m.debt !== null) parts.push(new Decimal(m.debt).isZero() ? "Não informa dívida de compra de imóvel ou securitização." : `Dívida: ${comma(m.debt)}% do que tem.`);
  if (m.vacancy && !m.vacancy.reversed) parts.push(`Área vaga: ${comma(m.vacancy.percent)}% (${monthYear(m.vacancy.month)}).`);
  return parts.join(" ");
}

// Fundos imobiliários comparados com os do mesmo tipo. Mostra a conta; não recomenda.
export function FiiCard({ version }: { version: unknown }) {
  const [rows, setRows] = useState<FiiRow[] | null>(null);
  const [rates, setRates] = useState<MonthRates[]>([]);
  const [ticker, setTicker] = useState("");
  const [missing, setMissing] = useState<string[]>([]);
  const { busy, error, setError, save } = useSave();
  useEffect(() => {
    Promise.all([read<FiiRow[]>("/fiis"), read<MonthRates[]>("/rates")]).then(([f, r]) => { setRows(f); setRates(r); }, () => setError("Não consegui ler os fundos imobiliários."));
  }, [version, setError]);

  const follow = (code: string, on: boolean) => save(async () => {
    setRows((await send("/fiis", { ticker: code, follow: on })) as FiiRow[]);
    if (on) setTicker("");
  });
  const refresh = () => save(async () => {
    const r = (await send("/fiis/refresh")) as { rows: FiiRow[]; missing: string[] };
    setRows(r.rows);
    setMissing(r.missing);
  });
  if (rows === null) return error ? <LoadError>{error}</LoadError> : null;

  const funds = rows.map((r) => ({ ...r, a: r.data && analyzeFii(r.data) })).sort((x, y) => Number(y.held) - Number(x.held) || x.ticker.localeCompare(y.ticker));
  const dates = [...new Set(rows.flatMap((r) => r.data?.priceDate ?? []))].sort();
  const interest = dates.length > 0 ? yearlyInterest(rates, dates.at(-1)!) : null;
  return (
    <section className="card">
      <h2>Renda e preço dos fundos</h2>
      <p className="card-sub">
        Compara cada fundo com os do mesmo tipo em dois números: quanto ele paga e quanto custa, os dois sobre o patrimônio.
        {dates.length > 0 && interest === null && " Para comparar também com os juros, atualize as taxas do Banco Central em Rentabilidade."}
      </p>
      {rows.length > 0 && (
        <div className="scroll-x fii-table">
          <table className="mini">
            <thead>
              <tr>
                <th scope="col">Fundo</th><th scope="col" className="num">Preço (R$)</th><th scope="col" className="num">Renda sobre o patrimônio</th><th scope="col" className="num">P/VP</th>
                <th scope="col" className="num">Dividend yield</th><th scope="col" className="num">Acima dos juros</th><th scope="col" aria-label="Ação"></th>
              </tr>
            </thead>
            <tbody>
              {funds.map(({ ticker: t, held, data, a }) => {
                const peers = data?.market?.peers;
                const above = aboveInterest(a?.yield ?? null, data?.market, interest);
                return (<Fragment key={t}>
                  <tr>
                    <th scope="row">{t} <span className="muted">{held ? "na carteira" : "acompanhando"}</span></th>
                    <td className="num">{data ? formatBRL(data.price) : "—"}{a?.change && <small>{comma(a.change)}% em 12 meses</small>}</td>
                    <td className="num">{value(a?.income ?? null, "%")}{peers?.income && <small>pares {comma(peers.income)}%</small>}</td>
                    <td className="num">{value(a?.pvp ?? null)}{peers && <small>pares {comma(peers.pvp)}</small>}{a?.pvpYearAgo && <small>há um ano {comma(a.pvpYearAgo)}</small>}</td>
                    <td className="num">{value(a?.yield ?? null, "%")}</td>
                    <td className="num">{above ? <>{above.points}<small>{above.against}</small></> : "—"}</td>
                    <td>{!held && <button className="link" disabled={busy} aria-label={`Deixar de acompanhar ${t}`} onClick={() => void follow(t, false)}>Remover</button>}</td>
                  </tr>
                  {a && <tr><td colSpan={7} className="fii-notes"><div>{summary(a, data!.market)}{a.notes.map((n) => <span key={n}> ⚠ {n}</span>)}</div></td></tr>}
                </Fragment>);
              })}
            </tbody>
          </table>
        </div>
      )}
      <form className="filters wrap fii-follow" onSubmit={(e: FormEvent) => { e.preventDefault(); void follow(ticker, true); }}>
        <label>Acompanhar outro fundo <input required size={12} maxLength={8} placeholder="ex.: ABCD11" value={ticker} onChange={(e) => setTicker(e.target.value)} /></label>
        <button disabled={busy}>Acompanhar</button>
        {rows.length > 0 && <button type="button" className="primary" disabled={busy} onClick={() => void refresh()}>{busy ? "Buscando…" : "Atualizar da B3 e da CVM"}</button>}
      </form>
      {error && <p role="alert">{error}</p>}
      {missing.length > 0 && <p role="alert">Não encontrei na B3 ou na CVM: {list(missing)}. Confira o código.</p>}
      <details>
        <summary>Como ler estes números</summary>
        <ul className="small">
          <li><strong>Renda sobre o patrimônio:</strong> rendimentos de 12 meses ÷ valor patrimonial da cota. Diz quanto o fundo tira do que tem, sem o preço no meio.</li>
          <li><strong>P/VP:</strong> preço ÷ valor patrimonial da cota. Abaixo de 1, o preço é menor que o patrimônio.</li>
          <li><strong>Dividend yield:</strong> a renda sobre o patrimônio dividida pelo P/VP. Quando o preço cai, ele sobe sozinho. Por isso, yield alto e P/VP baixo não são dois sinais: são o mesmo desconto visto duas vezes.</li>
          <li><strong>Pares:</strong> o valor do meio entre os fundos do mesmo tipo (imóveis, papel, fundos de fundos ou misto) que negociaram ao menos R$ 100 mil no último dia. O tipo vem do que o fundo tem: dois terços ou mais num tipo só. Até 5% de diferença conta como parecido.</li>
          <li><strong>Acima dos juros:</strong> dividend yield menos o juro, em pontos percentuais. Fundo de imóveis se compara com o juro real (CDI menos inflação), porque o aluguel costuma subir com ela. Os outros, com o CDI inteiro, antes do Imposto de Renda.</li>
        </ul>
        <p className="small">
          Renda maior com preço menor pode ser oportunidade ou um risco que o mercado já viu: os números não dizem qual. A conta não vê a qualidade dos imóveis ou dos devedores nem os seus objetivos, e não é recomendação de compra ou venda.
          {dates.length > 0 && ` Preços do fechamento de ${list(dates.map(day))}.`} O app não envia quantidades nem valores, mas pede os avisos de rendimento fundo a fundo no site da B3.
        </p>
      </details>
    </section>
  );
}
