import { type FormEvent, useEffect, useState } from "react";
import { MONTH_ABBR, today } from "@finapp/core";
import { send, useSave } from "./api";
import { LoadError } from "./connection";
import { brl, comma, formatBRL, list } from "./format";
import type { BudgetResponse } from "./grid";
import { bandOf, type LiquidityRow, termText, WITHIN_MONTH } from "./liquidity";
import { monthlySpending, type Reserve, type ReserveSource, reserveStatus, sameSource } from "./reserve";
import { Unsaved } from "./Unsaved";
import { typicalNote } from "./spreads";
import { read } from "./WealthCards";

const label = (s: ReserveSource) => (s.asset === null ? s.account : `${s.asset} (${s.account})`);
const monthsText = (n: string) => `${comma(n)} ${Number(n) >= 2 ? "meses" : "mês"}`;
const short = (key: string) => `${MONTH_ABBR[Number(key.slice(5)) - 1]}/${key.slice(0, 4)}`;

export function ReserveCard({ options, years, version }: { options: LiquidityRow[]; years: BudgetResponse[]; version: unknown }) {
  const [sources, setSources] = useState<ReserveSource[] | null>(null);
  const [months, setMonths] = useState("");
  const [edited, setEdited] = useState(false);
  const [saved, setSaved] = useState(false);
  const { busy, error, setError, save } = useSave();
  const show = (r: Reserve) => {
    setEdited(false);
    setSources(r.sources);
    setMonths(r.months === null ? "" : String(r.months));
  };
  useEffect(() => {
    read<Reserve>("/reserve").then(show, () => setError("Não consegui ler a reserva de emergência."));
  }, [version]);
  if (!sources) return error ? <LoadError>{error}</LoadError> : null;

  const spending = monthlySpending(years, today().slice(0, 7));
  const goal = /^\d{1,3}$/.test(months.trim()) ? Number(months) : null;
  const s = reserveStatus({ months: goal, sources }, options, spending);
  const slow = options.filter((o) => bandOf(o.term) > WITHIN_MONTH && sources.some((x) => sameSource(x, o)));
  const reached = s.gap !== null && s.gap.lte(0);
  const edit = (change: () => void) => {
    setEdited(true);
    setSaved(false);
    setError(null);
    change();
  };
  const toggle = (o: ReserveSource, on: boolean) => edit(() => setSources([...sources.filter((x) => !sameSource(x, o)), ...(on ? [{ account: o.account, asset: o.asset }] : [])]));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    if (months.trim() !== "" && goal === null) return setError("Use um número inteiro de meses, de 1 a 120, ou deixe vazio.");
    void save(async () => {
      show((await send("/reserve", { months: goal, sources: sources.filter((x) => !s.missing.some((m) => sameSource(m, x))) })) as Reserve);
      setSaved(true);
    });
  };

  return (
    <section className="card">
      <h2>Reserva de emergência</h2>
      <p className="card-sub">Por quantos meses o dinheiro que você separou paga as suas despesas. É só a conta: o app não diz quanto guardar nem onde.</p>
      {sources.length === 0 ? <p>Abra a lista abaixo e marque o que conta como reserva.</p> : (
        <>
          <div className="stat-value">{s.covers === null ? brl(s.saved.toFixed(2)) : monthsText(s.covers)}</div>
          {s.target && (
            <div className="freedom" role="img" aria-label={`${comma(s.covers!)} de ${goal} meses da meta`}>
              <span style={{ width: `${Math.max(0, Math.min(100, s.saved.div(s.target).times(100).toNumber()))}%` }} />
            </div>
          )}
          {s.gap && <p><strong>{reached ? "Meta atingida." : `Faltam ${brl(s.gap.toFixed(2))} para ${goal} ${goal === 1 ? "mês" : "meses"}.`}</strong></p>}
        </>
      )}
      {spending ? (
        <p className="card-sub">
          {sources.length > 0 && `${brl(s.saved.toFixed(2))} separados. `}Despesa de um mês típico: {brl(spending.total.toFixed(2))}. É a mediana de {spending.months.length === 1 ? "um mês fechado" : `${spending.months.length} meses fechados`}, de {short(spending.months[0]!)} a {short(spending.months.at(-1)!)}: uma compra grande isolada quase não a muda. {typicalNote(spending, years[0]!.spreads ?? [])}
          {sources.length > 0 && s.coversFixed !== null && ` Só com os custos fixos, de ${brl(spending.fixed.toFixed(2))}, a reserva dura ${monthsText(s.coversFixed)}.`}
        </p>
      ) : <p className="card-sub">Ainda não há um mês fechado, com todas as despesas realizadas, para comparar.</p>}
      {slow.length > 0 && <p><strong>{brl(slow.reduce((sum, o) => sum.plus(o.value), slow[0]!.value.times(0)).toFixed(2))} da reserva {slow.length === 1 ? "não chega" : "não chegam"} em até um mês, ou {slow.length === 1 ? "está" : "estão"} sem prazo:</strong> {list(slow.map(label))}.</p>}
      {s.missing.length > 0 && <p role="alert">Não está mais nos seus saldos e não conta: {list(s.missing.map(label))}. Ao gravar, sai da lista.</p>}
      <form onSubmit={submit}>
        <details>
          <summary>O que conta como reserva ({sources.length - s.missing.length})</summary>
          <p className="card-sub">Do mais rápido ao mais lento. Pense também no que dá para resgatar sem perda. Previdência e investimento travado não servem para uma emergência.</p>
          <div className="scroll-x">
            <table className="mini">
              <thead><tr><th scope="col">Conta ou ativo</th><th scope="col">Chega em</th><th scope="col" className="num">Valor (R$)</th></tr></thead>
              <tbody>
                {options.map((o) => (
                  <tr key={JSON.stringify([o.account, o.asset])}>
                    <th scope="row"><label><input type="checkbox" checked={sources.some((x) => sameSource(x, o))} onChange={(e) => toggle(o, e.target.checked)} /> {label(o)}</label></th>
                    <td>{termText(o.term, o.asset)}</td>
                    <td className="num">{formatBRL(o.value.toFixed(2))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
        <div className="filters wrap reserve-goal">
          <label>Sua meta, em meses de despesa <input inputMode="numeric" size={3} maxLength={3} value={months} onChange={(e) => edit(() => setMonths(e.target.value))} /></label>
          <button className="primary" disabled={busy}>Gravar reserva</button>
          <Unsaved card="Reserva de emergência" when={edited} />
        </div>
        {error && <p role="alert">{error}</p>}
        {saved && <p role="status">Reserva gravada.</p>}
      </form>
    </section>
  );
}
