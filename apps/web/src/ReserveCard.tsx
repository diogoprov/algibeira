import { type FormEvent, useEffect, useState } from "react";
import { formatBRL, MONTH_ABBR, today } from "@finapp/core";
import { send, useSave } from "./api";
import { brl } from "./figures";
import type { BudgetResponse } from "./grid";
import type { AccountBalance, AccountPosition } from "./netWorth";
import { monthlySpending, type MonthlySpending, type Reserve, type ReserveOption, reserveOptions, type ReserveSource, reserveStatus, sameSource } from "./reserve";
import { lastBalanceMonth, monthSummaries, parts } from "./summary";
import { read } from "./WealthCards";

const label = (s: ReserveSource) => (s.asset === null ? s.account : `${s.asset} (${s.account})`);
const monthsText = (n: string) => `${n.replace(".", ",")} ${Number(n) >= 2 ? "meses" : "mês"}`;
const short = (key: string) => `${MONTH_ABBR[Number(key.slice(5)) - 1]}/${key.slice(0, 4)}`;

// Reserva de emergência: é sempre a de hoje, qualquer que seja o ano da tela.
export function ReserveCard({ version }: { version: unknown }) {
  const [options, setOptions] = useState<ReserveOption[] | null>(null);
  const [spending, setSpending] = useState<MonthlySpending | null>(null);
  const [sources, setSources] = useState<ReserveSource[]>([]);
  const [months, setMonths] = useState("");
  const [saved, setSaved] = useState(false);
  const { busy, error, setError, save } = useSave();
  const show = (r: Reserve) => {
    setSources(r.sources);
    setMonths(r.months === null ? "" : String(r.months));
  };
  useEffect(() => {
    const [now, year] = [today().slice(0, 7), Number(today().slice(0, 4))];
    Promise.all([
      read<Reserve>("/reserve"), read<AccountBalance[]>("/accounts"), read<AccountPosition[]>("/positions"), read<BudgetResponse>(`/budget/${year - 1}`), read<BudgetResponse>(`/budget/${year}`),
    ]).then(([reserve, accounts, positions, before, current]) => {
      // Em janeiro, o último saldo investido ainda é o do ano anterior.
      const invested = [current, before].flatMap((data) => {
        const latest = lastBalanceMonth(monthSummaries(data), 12);
        return latest ? [parts(data, "investBalance", "name", latest.month)] : [];
      })[0] ?? [];
      setOptions(reserveOptions(accounts, positions, invested));
      setSpending(monthlySpending([before, current], now));
      show(reserve);
    }, () => setError("Não consegui ler a reserva de emergência."));
  }, [version]);
  if (!options) return error ? <p role="alert">{error}</p> : null;
  if (options.length === 0) return null;

  const goal = /^\d{1,3}$/.test(months.trim()) ? Number(months) : null;
  const s = reserveStatus({ months: goal, sources }, options, spending);
  const reached = s.gap !== null && s.gap.lte(0);
  const edit = (change: () => void) => {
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
            <div className="freedom" role="img" aria-label={`${s.covers!.replace(".", ",")} de ${goal} meses da meta`}>
              <span style={{ width: `${Math.max(0, Math.min(100, s.saved.div(s.target).times(100).toNumber()))}%` }} />
            </div>
          )}
          {s.gap && <p><strong>{reached ? "Meta atingida." : `Faltam ${brl(s.gap.toFixed(2))} para ${goal} ${goal === 1 ? "mês" : "meses"}.`}</strong></p>}
        </>
      )}
      {spending ? (
        <p className="card-sub">
          {sources.length > 0 && `${brl(s.saved.toFixed(2))} separados. `}Despesa de um mês típico: {brl(spending.total.toFixed(2))}. É a mediana de {spending.months.length === 1 ? "um mês fechado" : `${spending.months.length} meses fechados`}, de {short(spending.months[0]!)} a {short(spending.months.at(-1)!)}: uma compra grande isolada quase não a muda.
          {sources.length > 0 && s.coversFixed !== null && ` Só com os custos fixos, de ${brl(spending.fixed.toFixed(2))}, a reserva dura ${monthsText(s.coversFixed)}.`}
        </p>
      ) : <p className="card-sub">Ainda não há um mês fechado, com todas as despesas realizadas, para comparar.</p>}
      {s.missing.length > 0 && <p role="alert">Não está mais nos seus saldos e não conta: {s.missing.map(label).join(", ")}. Ao gravar, sai da lista.</p>}
      <form onSubmit={submit}>
        <details>
          <summary>O que conta como reserva ({sources.length - s.missing.length})</summary>
          <p className="card-sub">Pense no que dá para resgatar rápido e sem perda. Previdência e investimento travado não servem para uma emergência.</p>
          <div className="scroll-x">
            <table className="mini">
              <thead><tr><th scope="col">Conta ou ativo</th><th scope="col" className="num">Valor (R$)</th></tr></thead>
              <tbody>
                {options.map((o) => (
                  <tr key={JSON.stringify([o.account, o.asset])}>
                    <th scope="row"><label><input type="checkbox" checked={sources.some((x) => sameSource(x, o))} onChange={(e) => toggle(o, e.target.checked)} /> {label(o)}</label></th>
                    <td className="num">{formatBRL(o.value.toFixed(2))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
        <div className="actions">
          <label>Sua meta, em meses de despesa <input inputMode="numeric" size={3} maxLength={3} value={months} onChange={(e) => edit(() => setMonths(e.target.value))} /></label>
          <button className="primary" disabled={busy}>Gravar reserva</button>
        </div>
        {error && <p role="alert">{error}</p>}
        {saved && <p role="status">Reserva gravada.</p>}
      </form>
    </section>
  );
}
