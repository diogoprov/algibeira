import { type FormEvent, Fragment, useEffect, useState } from "react";
import { Decimal } from "decimal.js";
import { level, SHARE, type StockData } from "@finapp/core";
import { send, useSave } from "./api";
import type { StockRow } from "./concentration";
import { LoadError } from "./connection";
import { comma, formatBRL, list } from "./format";
import { read } from "./WealthCards";

export const value = (v: string | null, unit = "") => (v === null ? "—" : `${comma(v)}${unit}`);
export const day = (d: string) => d.split("-").reverse().join("/");

const PRICE = { more: "custa mais", same: "custa parecido", less: "custa menos" };
const PROFIT = { more: "lucra mais", same: "lucra parecido", less: "lucra menos" };
// A posição entre as empresas do setor.
function summary(d: StockData): string {
  if (d.sector === null) return d.issue === "register" ? "" : "A CVM não informa um setor para esta empresa: fica sem comparação.";
  if (d.peers === null) return `Setor na CVM: ${d.sector}. Menos de cinco empresas com dados e negociação: fica sem comparação.`;
  const parts = [d.pvp && `${PRICE[level(new Decimal(d.pvp), d.peers.pvp)]} sobre o patrimônio`, d.pl && d.peers.pl && `${PRICE[level(new Decimal(d.pl), d.peers.pl)]} sobre o lucro`,
    d.roe && d.peers.roe && new Decimal(d.peers.roe).gt(0) && `${PROFIT[level(new Decimal(d.roe), d.peers.roe)]} sobre o patrimônio`].filter((p) => typeof p === "string");
  return `Setor na CVM: ${d.sector}, ao lado de outras ${d.peers.count} empresas.${parts.length > 0 ? ` Contra a do meio, ${list(parts)}.` : ""}`;
}
const ISSUE = {
  register: "Não encontrei esta ação no cadastro da CVM.",
  report: "O balanço na CVM não está completo, ou não fecha, para somar 12 meses.",
  old: "O último balanço na CVM tem mais de oito meses.",
  shares: "O número de ações do balanço falta ou não bate com o capital registrado na CVM, como depois de uma recompra ou de um desdobramento. Sem ele, não dá para calcular P/VP, P/L e os dividendos sobre o preço.",
};
export function notes(d: StockData, issues = ISSUE, noDividends = "Os dividendos ficam sem dado: o balanço não os traz completos, ou nenhum outro demonstrativo confirma o valor."): string[] {
  const result: string[] = d.issue === null ? [] : [issues[d.issue]];
  if (d.profit !== null && new Decimal(d.profit).lte(0)) result.push("Prejuízo em 12 meses: não há P/L.");
  if (d.dividends === undefined) result.push("Clique em “Atualizar da B3 e da CVM” para buscar os dividendos.");
  else if (d.dividends === null) {
    if (d.equity !== null) result.push(noDividends);
  } else if (d.profit !== null && new Decimal(d.dividends).gt(Decimal.max(d.profit, 0))) result.push(new Decimal(d.profit).gt(0) ? "Distribuiu mais do que lucrou em 12 meses." : "Mesmo assim, distribuiu dividendos.");
  if (d.equity !== null && new Decimal(d.equity).lte(0)) result.push("Patrimônio negativo: deve mais do que tem. Não há P/VP nem lucro sobre o patrimônio.");
  return result;
}

// Ações brasileiras comparadas com as do mesmo setor. Mostra a conta; não recomenda.
export function StockCard({ version, onSaved }: { version: unknown; onSaved: () => void }) {
  const [rows, setRows] = useState<StockRow[] | null>(null);
  const [ticker, setTicker] = useState("");
  const [missing, setMissing] = useState<string[]>([]);
  const { busy, error, setError, save } = useSave();
  useEffect(() => {
    read<StockRow[]>("/stocks").then(setRows, () => setError("Não consegui ler as ações."));
  }, [version, setError]);

  const follow = (code: string, on: boolean) => save(async () => {
    setRows((await send("/stocks", { ticker: code, follow: on })) as StockRow[]);
    if (on) setTicker("");
  });
  const refresh = () => save(async () => {
    const r = (await send("/stocks/refresh")) as { rows: StockRow[]; missing: string[] };
    setRows(r.rows);
    setMissing(r.missing);
    onSaved();
  });
  if (rows === null) return error ? <LoadError>{error}</LoadError> : null;

  const stocks = rows.filter((r) => SHARE.test(r.ticker)).sort((x, y) => Number(y.held) - Number(x.held) || x.ticker.localeCompare(y.ticker));
  const others = rows.filter((r) => !SHARE.test(r.ticker)).map((r) => r.ticker);
  const dates = [...new Set(stocks.flatMap((r) => r.data?.priceDate ?? []))].sort();
  return (
    <section className="card">
      <h2>Ações brasileiras</h2>
      <p className="card-sub">Compara cada empresa com as do mesmo setor: quanto custa sobre o patrimônio e sobre o lucro, quanto lucra com o que tem e quanto distribui.</p>
      {stocks.length > 0 && (
        <div className="scroll-x fii-table">
          <table className="mini">
            <thead>
              <tr>
                <th scope="col">Ação</th><th scope="col" className="num">Preço (R$)</th><th scope="col" className="num">P/VP</th><th scope="col" className="num">P/L</th>
                <th scope="col" className="num">Lucro sobre o patrimônio</th><th scope="col" className="num">Dividendos em 12 meses</th><th scope="col" className="num">Parte do lucro paga</th><th scope="col" className="num">Balanço</th><th scope="col" aria-label="Remover"></th>
              </tr>
            </thead>
            <tbody>
              {stocks.map(({ ticker: t, held, data: d }) => (<Fragment key={t}>
                <tr>
                  <th scope="row">{t} <span className="muted">{held ? "na carteira" : "acompanhando"}</span></th>
                  <td className="num">{d ? formatBRL(d.price) : "—"}</td>
                  <td className="num">{value(d?.pvp ?? null)}{d?.peers && <small>setor {comma(d.peers.pvp)}</small>}</td>
                  <td className="num">{value(d?.pl ?? null)}{d?.peers?.pl && <small>setor {comma(d.peers.pl)}</small>}</td>
                  <td className="num">{value(d?.roe ?? null, "%")}{d?.peers?.roe && <small>setor {comma(d.peers.roe)}%</small>}</td>
                  <td className="num">{value(d?.yield ?? null, "%")}</td>
                  <td className="num">{value(d?.payout ?? null, "%")}</td>
                  <td className="num">{d?.until ? day(d.until) : "—"}</td>
                  <td>{!held && <button className="link" disabled={busy} aria-label={`Deixar de acompanhar ${t}`} onClick={() => void follow(t, false)}>Remover</button>}</td>
                </tr>
                <tr><td colSpan={9} className="fii-notes"><div>{d ? <>{summary(d)}{notes(d).map((n) => <span key={n}> ⚠ {n}</span>)}</> : "Clique em “Atualizar da B3 e da CVM” para buscar os dados."}</div></td></tr>
              </Fragment>))}
            </tbody>
          </table>
        </div>
      )}
      {others.length > 0 && <p className="small">Fora da comparação: {list(others)}. Esse código não é de uma ação, e sim de ETF, que segue um índice, de unit ou de BDR.</p>}
      <form className="filters wrap fii-follow" onSubmit={(e: FormEvent) => { e.preventDefault(); void follow(ticker, true); }}>
        <label>Acompanhar outra ação <input required size={12} maxLength={8} placeholder="ex.: ABCD3" value={ticker} onChange={(e) => setTicker(e.target.value)} /></label>
        <button disabled={busy}>Acompanhar</button>
        {stocks.length > 0 && <button type="button" className="primary" disabled={busy} onClick={() => void refresh()}>{busy ? "Buscando…" : "Atualizar da B3 e da CVM"}</button>}
      </form>
      {stocks.length > 0 && <p className="small">Baixa de 50 a 100 MB de balanços: numa conexão lenta, demora.</p>}
      {error && <p role="alert">{error}</p>}
      {missing.length > 0 && <p role="alert">Sem negociação no último pregão da B3: {list(missing)}. Confira o código.</p>}
      <details>
        <summary>Como ler estes números</summary>
        <ul className="small">
          <li><strong>P/VP:</strong> preço ÷ patrimônio por ação. Abaixo de 1, a empresa custa na bolsa menos do que o balanço diz que ela tem.</li>
          <li><strong>P/L:</strong> preço ÷ lucro por ação em 12 meses. Em 10, a empresa custa dez anos do lucro atual.</li>
          <li><strong>Lucro sobre o patrimônio:</strong> lucro de 12 meses ÷ patrimônio na data do balanço. Os três números são ligados: P/VP é o P/L vezes este. Uma empresa pode custar mais sobre o patrimônio só porque lucra mais com ele.</li>
          <li><strong>Dividendos em 12 meses:</strong> dividendos e juros sobre capital próprio declarados nos 12 meses até o balanço ÷ valor da empresa na bolsa hoje, sem descontar imposto. Não é promessa: um pagamento único, como o da venda de um negócio, aumenta o número. Se a empresa emitiu muitas ações no período, ele fica menor do que cada ação recebeu.</li>
          <li><strong>Parte do lucro paga:</strong> dividendos ÷ lucro dos mesmos 12 meses. Acima de 100%, distribuiu mais do que lucrou.</li>
          <li><strong>Setor:</strong> o valor do meio entre as outras empresas do mesmo setor no cadastro da CVM que negociaram ao menos R$ 100 mil no último dia. O setor precisa ter cinco, contando com ela. Quem tem prejuízo não entra no P/L, por isso um setor pode ficar só sem ele. O setor é amplo e pode juntar negócios diferentes: confira o nome. Até 5% de diferença conta como parecido.</li>
          <li><strong>Conta:</strong> só a parte dos acionistas da empresa, sem os minoritários das controladas e sem as ações em tesouraria. Todas as ações da empresa contam igual: se um tipo dá direito a mais lucro que outro, os números dele saem errados.</li>
        </ul>
        <p className="small">
          Preço baixo sobre o patrimônio ou o lucro não quer dizer barata: pode ser um risco que o mercado já viu, ou um lucro que não se repete. Os estudos que ligam esses números ao retorno tratam de carteiras com muitas ações, não de uma sozinha. Não é recomendação de compra ou venda.
          {dates.length > 0 && ` Preços do fechamento de ${list(dates.map(day))}.`} O app baixa arquivos com todas as empresas: ninguém fica sabendo quais são as suas.
        </p>
      </details>
    </section>
  );
}
