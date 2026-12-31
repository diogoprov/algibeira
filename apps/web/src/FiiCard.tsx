import { type FormEvent, Fragment, useEffect, useState } from "react";
import { analyzeFii, FII_BAND_LABEL, type FiiData, formatBRL } from "@finapp/core";
import { send, useSave } from "./api";
import { yearlyCdi } from "./Debts";
import { Fold } from "./Fold";
import type { MonthRates } from "./netWorth";
import { read } from "./WealthCards";

type FiiRow = { ticker: string; held: boolean; data: FiiData | null };
const comma = (v: string | null, unit = "") => (v === null ? "—" : `${v.replace(".", ",").replace("-", "−")}${unit}`);
const day = (d: string) => d.split("-").reverse().join("/");

// Fundos imobiliários pelo método 2 em 1. Classifica pelos números; não recomenda.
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
  if (rows === null) return error ? <p role="alert">{error}</p> : null;

  const list = rows.map((r) => ({ ...r, a: r.data && analyzeFii(r.data) })).sort((x, y) => Number(y.held) - Number(x.held) || x.ticker.localeCompare(y.ticker));
  const dates = [...new Set(rows.flatMap((r) => r.data?.priceDate ?? []))].sort();
  const cdi = dates.length > 0 ? yearlyCdi(rates, dates.at(-1)!) : null;
  return (
    <Fold card title="Fundos imobiliários" hint={rows.length === 0 ? "nenhum fundo" : rows.length === 1 ? "1 fundo" : `${rows.length} fundos`} open={rows.some((r) => r.held)}>
      <p className="card-sub">
        Método 2 em 1: olha juntos o dividend yield (rendimentos de 12 meses ÷ preço) e o P/VP (preço ÷ valor patrimonial da cota).
        {cdi && ` Para comparar, o CDI de ${cdi.months} ${cdi.months === 1 ? "mês" : "meses"} equivale a ${comma(cdi.percent, "%")} ao ano, antes do Imposto de Renda.`}
      </p>
      {rows.length > 0 && (
        <div className="scroll-x">
          <table className="mini">
            <thead>
              <tr>
                <th scope="col">Fundo</th><th scope="col" className="num">Preço (R$)</th><th scope="col" className="num">Em 12 meses</th><th scope="col" className="num">Dividend yield</th>
                <th scope="col" className="num">P/VP</th><th scope="col">Faixa do método</th><th scope="col" aria-label="Ação"></th>
              </tr>
            </thead>
            <tbody>
              {list.map(({ ticker: t, held, data, a }) => (
                <Fragment key={t}>
                  <tr>
                    <th scope="row">{t} <span className="muted">{held ? "na carteira" : "acompanhando"}</span></th>
                    <td className="num">{data ? formatBRL(data.price) : "—"}</td>
                    <td className="num">{comma(a?.change ?? null, "%")}</td>
                    <td className="num">{comma(a?.yield ?? null, "%")}</td>
                    <td className="num">{comma(a?.pvp ?? null)}</td>
                    <td>{a?.band ? FII_BAND_LABEL[a.band] : <span className="muted">Sem dados</span>}{a && a.notes.length > 0 && " ⚠"}</td>
                    <td>{!held && <button className="link" disabled={busy} aria-label={`Deixar de acompanhar ${t}`} onClick={() => void follow(t, false)}>Remover</button>}</td>
                  </tr>
                  {a && a.notes.length > 0 && <tr><td colSpan={7} className="fii-notes">{a.notes.join(" ")}</td></tr>}
                </Fragment>
              ))}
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
      {missing.length > 0 && <p role="alert">Não encontrei na B3 ou na CVM: {missing.join(", ")}. Confira o código.</p>}
      <details>
        <summary>Como ler as faixas</summary>
        <ul className="small">
          <li><strong>Renda + desconto:</strong> dividend yield de 9% ou mais e P/VP até 1,00.</li>
          <li><strong>Preço justo:</strong> dividend yield de 8,5% ou mais e P/VP até 1,05.</li>
          <li><strong>Sobrevalorizado:</strong> P/VP acima de 1,15.</li>
          <li><strong>Fora do método:</strong> o resto.</li>
        </ul>
        <p className="small">
          A faixa é só a conta: não considera a qualidade dos imóveis ou dos devedores, a vacância, a dívida do fundo nem os seus objetivos, e não é recomendação de compra ou venda.
          {dates.length > 0 && ` Preços do fechamento de ${dates.map(day).join(" e ")}.`} O app não envia quantidades nem valores, mas pede os avisos de rendimento fundo a fundo no site da B3.
        </p>
      </details>
    </Fold>
  );
}
