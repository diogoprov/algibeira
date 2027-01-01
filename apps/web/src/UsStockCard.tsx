import { type FormEvent, Fragment, useEffect, useState } from "react";
import type { UsRow } from "./concentration";
import { send, useSave } from "./api";
import { LoadError } from "./connection";
import { formatBRL, list } from "./format";
import { day, notes, value } from "./StockCard";
import { read } from "./WealthCards";

const ISSUE = {
  register: "Este número da SEC não é desta empresa. Confira e grave de novo.",
  report: "Não achei na SEC um balanço completo para somar 12 meses.",
  old: "O último balanço na SEC tem mais de oito meses.",
  shares: "O número de ações do balanço falta ou não confere, como depois de um desdobramento. Sem ele, não dá para calcular P/VP, P/L e os dividendos sobre o preço.",
};
const REIT = "Real Estate Investment Trusts";

// Ações americanas do último extrato em dólar. Mostra a conta; não recomenda.
export function UsStockCard({ version, onSaved }: { version: unknown; onSaved: () => void }) {
  const [rows, setRows] = useState<UsRow[] | null>(null);
  const [ticker, setTicker] = useState("");
  const [cik, setCik] = useState("");
  const { busy, error, setError, save } = useSave();
  useEffect(() => {
    read<UsRow[]>("/stocks/us").then(setRows, () => setError("Não consegui ler as ações americanas."));
  }, [version, setError]);
  if (rows === null) return error ? <LoadError>{error}</LoadError> : null;
  if (rows.length === 0) return null;

  const store = (path: string, body?: unknown) => save(async () => {
    setRows((await send(path, body)) as UsRow[]);
    setCik("");
    onSaved();
  });
  const stocks = rows.filter((r) => r.cik !== null);
  const others = rows.filter((r) => r.cik === null).map((r) => r.ticker);
  const chosen = ticker || rows[0]!.ticker;
  return (
    <section className="card">
      <h2>Ações americanas</h2>
      <p className="card-sub">Os mesmos números, pelo balanço entregue à SEC, a CVM americana. O preço é o do último extrato. Sem comparação com o setor: a SEC não entrega um arquivo com o preço de todas as empresas.</p>
      {stocks.length > 0 && (
        <div className="scroll-x fii-table">
          <table className="mini">
            <thead>
              <tr>
                <th scope="col">Ação</th><th scope="col" className="num">Preço (US$)</th><th scope="col" className="num">P/VP</th><th scope="col" className="num">P/L</th>
                <th scope="col" className="num">Lucro sobre o patrimônio</th><th scope="col" className="num">Dividendos em 12 meses</th><th scope="col" className="num">Parte do lucro paga</th><th scope="col" className="num">Balanço</th>
              </tr>
            </thead>
            <tbody>
              {stocks.map(({ ticker: t, name, data: d }) => (<Fragment key={t}>
                <tr>
                  <th scope="row">{t}</th>
                  <td className="num">{d ? formatBRL(d.price) : "—"}{d && <small>em {day(d.priceDate)}</small>}</td>
                  <td className="num">{value(d?.pvp ?? null)}</td>
                  <td className="num">{value(d?.pl ?? null)}</td>
                  <td className="num">{value(d?.roe ?? null, "%")}</td>
                  <td className="num">{value(d?.yield ?? null, "%")}</td>
                  <td className="num">{value(d?.payout ?? null, "%")}</td>
                  <td className="num">{d?.until ? day(d.until) : "—"}</td>
                </tr>
                <tr><td colSpan={8} className="fii-notes"><div>
                  <strong>{(d?.company ?? name).replace(/\.$/, "")}.</strong> {d ? <>{d.sector && `Setor na SEC: ${d.sector}.`}{notes(d, ISSUE, "Os dividendos ficam sem dado: o balanço não os informa em 12 meses, ou não separa os das ações preferenciais.").map((n) => <span key={n}> ⚠ {n}</span>)}
                    {d.sector === REIT && " É um fundo imobiliário americano (REIT): a depreciação dos imóveis reduz o lucro sem gastar dinheiro, e por isso é comum distribuir mais do que lucra."}</> : "Clique em “Buscar na SEC” para buscar os dados."}
                </div></td></tr>
              </Fragment>))}
            </tbody>
          </table>
        </div>
      )}
      <form className="filters wrap fii-follow" onSubmit={(e: FormEvent) => { e.preventDefault(); void store("/stocks/us", { ticker: chosen, cik }); }}>
        <label>Ativo <select value={chosen} onChange={(e) => setTicker(e.target.value)}>{rows.map((r) => <option key={r.ticker} value={r.ticker}>{r.ticker}{r.cik !== null ? ` (CIK ${r.cik})` : ""}</option>)}</select></label>
        <label>Número na SEC (CIK) <input size={12} maxLength={10} inputMode="numeric" placeholder="ex.: 123456" value={cik} onChange={(e) => setCik(e.target.value)} /></label>
        <button disabled={busy}>Gravar número</button>
        {stocks.length > 0 && <button type="button" className="primary" disabled={busy} onClick={() => void store("/stocks/us/refresh")}>{busy ? "Buscando…" : "Buscar na SEC"}</button>}
      </form>
      {error && <p role="alert">{error}</p>}
      {others.length > 0 && <p className="small">Sem número: {list(others)}. Se for ETF, deixe assim. Se for ação, busque a empresa pelo nome em sec.gov: o número aparece como CIK. Gravar vazio tira a ação daqui.</p>}
      <details>
        <summary>Como ler estes números</summary>
        <ul className="small">
          <li><strong>Dividendos em 12 meses:</strong> os pagos, como estão no fluxo de caixa do balanço, sem descontar o imposto retido nos Estados Unidos.</li>
          <li><strong>Número de ações:</strong> o da capa do balanço ou, em empresa com mais de um tipo de ação, a média do último trimestre, que inclui as que ainda podem ser emitidas. Todas as ações da empresa contam igual. Se ela desdobrou as ações depois do balanço, o app só percebe quando os extratos mostram a quantidade mudar.</li>
          <li><strong>Ações preferenciais:</strong> o lucro é o que sobra às ações comuns. O patrimônio inclui as preferenciais, o que pesa mais em bancos.</li>
          <li><strong>O que sai do computador:</strong> o app pede à SEC empresa por empresa. Ela pode saber quais você consultou, mas não quantas ações você tem.</li>
        </ul>
        <p className="small">Os outros números seguem a mesma conta das ações brasileiras. Não é recomendação de compra ou venda.</p>
      </details>
    </section>
  );
}
