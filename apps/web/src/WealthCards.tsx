import { useEffect, useState } from "react";
import { type Debt, MONTH_ABBR, MONTH_NAME, today } from "@finapp/core";
import { LineChart } from "./chart";
import { LoadError, reach } from "./connection";
import { brl, comma, formatBRL, inCurrency, list } from "./format";
import { financialFreedom } from "./freedom";
import type { BudgetResponse } from "./grid";
import { againstGoal, type AccountBalance, type AccountPosition, type AccountReturn, assetsAndDebts, type AssetValue, type MonthRates, netWorth, type OpenInvoice, returnSeries } from "./netWorth";

const percent = (v: string) => `${comma(v)}%`;
const day = (iso: string) => iso.split("-").reverse().join("/");

export async function read<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await reach(`/api${path}`, init);
  const body = (await r.json()) as T & { error?: string };
  if (!r.ok) throw new Error(body.error ?? "erro no servidor local");
  return body;
}

// Lê `path` e relê quando `version` muda ou a pessoa volta ao app, que é quando pode haver novidade.
export function useFresh<T>(path: string, version?: unknown): { value: T | null; error: boolean } {
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    const load = () =>
      void read<T>(path).then((next) => {
        if (!active) return;
        setValue(next);
        setError(false);
      }, () => active && setError(true));
    load();
    window.addEventListener("focus", load);
    return () => {
      active = false;
      window.removeEventListener("focus", load);
    };
  }, [path, version]);
  return { value, error };
}

// Patrimônio = investimentos + contas correntes + bens − dívidas, no último mês com saldo investido completo.
// `version` muda quando os dados do ano mudam: relê os saldos.
export function useNetWorth({ invested, year, month, version }: { invested: string; year: number; month: number; version: unknown }) {
  const [balances, setBalances] = useState<AccountBalance[] | null>(null);
  const [owned, setOwned] = useState<{ assets: AssetValue[]; debts: Debt[]; invoices: OpenInvoice[] } | null>(null);
  const [error, setError] = useState(false);
  // Mês corrente: posição de hoje. Mês fechado: último dia dele.
  const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  const on = end < today() ? end : today();
  useEffect(() => {
    Promise.all([read<AccountBalance[]>("/accounts"), read<AssetValue[]>("/assets"), read<Debt[]>("/debts"), read<OpenInvoice[]>(`/invoices/open?on=${on}`)]).then(([b, assets, debts, invoices]) => {
      setBalances(b);
      setOwned({ assets, debts, invoices });
      setError(false);
    }, () => setError(true));
  }, [version, on]);

  const key = `${year}-${String(month).padStart(2, "0")}`;
  const n = balances && owned && netWorth(invested, key, balances, assetsAndDebts(owned.assets, owned.debts, on, owned.invoices));
  return { n, on, key, balances, owned, error };
}

export function NetWorthCard(props: { invested: string; year: number; month: number; version: unknown }) {
  const { year, month } = props;
  const { n, on, key, balances, owned, error } = useNetWorth(props);
  const asOf = [...new Set(balances?.filter((b) => b.month === key).map((b) => day(b.asOf)))];
  return (
    <section className="card">
      <h2>Patrimônio</h2>
      <p className="card-sub">
        O que você tem menos o que deve, em {MONTH_NAME[month - 1]} de {year}.
        {owned?.assets.length === 0 && " Para contar carro ou imóvel, cadastre em Bens."}
      </p>
      {error && <LoadError>Não consegui ler as contas, os bens e as dívidas.</LoadError>}
      {n && (
        <>
          <div className={`stat-value${n.total === null ? " empty" : ""}`}>{n.total === null ? "—" : `${brl(n.total)}`}</div>
          {n.total === null && (
            <p className="card-sub">Falta o extrato do mês: {n.missing.length > 0 ? list(n.missing) : "nenhuma conta importada"}.</p>
          )}
          <table className="mini">
            <tbody>
              {n.parts.map((p) => (
                <tr key={p.name}>
                  <th scope="row">{p.name}</th>
                  <td className="num">{formatBRL(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {asOf.length > 0 && <p className="card-sub">Contas em {list(asOf)}, pelos extratos. Dívidas pelo custo de quitar em {day(on)}, e as faturas de cartão ainda não pagas.</p>}
        </>
      )}
    </section>
  );
}

const SYMBOL = { BRL: "R$", USD: "US$" };

// Ativos de cada conta, na última posição importada.
export function PositionsCard({ version }: { version: unknown }) {
  const [positions, setPositions] = useState<AccountPosition[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    read<AccountPosition[]>("/positions").then((p) => {
      setPositions(p);
      setError(false);
    }, () => setError(true));
  }, [version]);

  if (error) return <LoadError>Não consegui ler os ativos.</LoadError>;
  if (positions.length === 0) return null;
  return (
    <section className="card">
      <h2>Ativos por conta</h2>
      <p className="card-sub">Última posição importada de cada conta. “—” = o arquivo não informa.</p>
      {positions.map((p) => (
        <div key={p.account}>
          <h3 className="row-title">
            {p.account}: {inCurrency(SYMBOL[p.currency], p.total)}
          </h3>
          <p className="card-sub">
            Em {day(p.asOf)}.{" "}
            {p.currency === "USD" &&
              (p.brl === null ? "Atualize o dólar para ver em reais." : `${brl(p.brl)} pelo dólar do Banco Central no fim do mês.`)}
          </p>
          <div className="scroll-x">
            <table className="mini assets">
              <thead>
                <tr>
                  <th>Ativo</th>
                  <th className="num">Quantidade</th>
                  <th className="num">Preço ({SYMBOL[p.currency]})</th>
                  <th className="num">Valor ({SYMBOL[p.currency]})</th>
                  <th className="num">% da conta</th>
                </tr>
              </thead>
              <tbody>
                {p.assets.map((a) => (
                  <tr key={a.name}>
                    <th scope="row">{a.name}</th>
                    <td className="num">{a.name === "Caixa" ? "" : a.quantity === null ? "—" : comma(a.quantity)}</td>
                    <td className="num">{a.name === "Caixa" ? "" : a.price === null ? "—" : formatBRL(a.price)}</td>
                    <td className="num">{formatBRL(a.value)}</td>
                    <td className="num">{comma(a.percent)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </section>
  );
}

// Grau de independência financeira do Cerbasi: quanto das despesas fixas a renda dos investimentos paga.
export function FreedomCard({ data }: { data: BudgetResponse }) {
  const [returns, setReturns] = useState<AccountReturn[]>([]);
  const [previous, setPrevious] = useState<BudgetResponse | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    Promise.all([read<AccountReturn[]>(`/returns/${data.year}`), read<BudgetResponse>(`/budget/${data.year - 1}`)]).then(([r, p]) => {
      setReturns(r);
      setPrevious(p);
      setError(false);
    }, () => setError(true));
  }, [data]);

  const { months, total } = financialFreedom(data, today().slice(0, 7), returns, previous);
  if (error) return <LoadError>Não consegui ler a rentabilidade.</LoadError>;
  if (total === null) return null;
  const accounts = list(returns.map((r) => r.account));
  return (
    <section className="card">
      <h2>Liberdade financeira</h2>
      <p className="card-sub">Quanto das despesas fixas a renda dos investimentos paga. Em 100%, ela cobre todas.</p>
      <div className="stat-value">{percent(total.degree)}</div>
      <div className="freedom" role="img" aria-label={`${percent(total.degree)} do caminho até 100%`}>
        <span style={{ width: `${Math.min(100, Number(total.degree))}%` }} />
      </div>
      <p className="card-sub">
        De {MONTH_NAME[total.from - 1]} a {MONTH_NAME[total.to - 1]} de {data.year}: {brl(total.income)} de renda para {brl(total.fixed)} de
        despesas fixas.
      </p>
      <LineChart
        series={[
          { name: "No ano", points: months.map((m) => m.toDate) },
          { name: "No mês", points: months.map((m) => m.degree) },
        ]}
        year={data.year}
        label={`Grau de independência financeira em ${data.year}, em %`}
        format={percent}
      />
      <details>
        <summary>Como ler</summary>
        <p className="card-sub">
          Índice da planilha do Cerbasi. Renda = saldo do mês anterior × rentabilidade do mês ({accounts}); as outras contas não têm rentabilidade medida. Mês com
          perda vale 0% no mês, mas é descontado no ano.{total.from > 1 && " Mês sem saldo anterior, rentabilidade ou despesa completa fica vazio."}
        </p>
      </details>
      <details>
        <summary>Ver como tabela</summary>
        <div className="scroll-x">
          <table className="mini">
            <thead>
              <tr>
                <th>Mês</th>
                <th className="num">Renda</th>
                <th className="num">Despesas fixas</th>
                <th className="num">No mês</th>
                <th className="num">No ano</th>
              </tr>
            </thead>
            <tbody>
              {months.map((m) => (
                <tr key={m.month}>
                  <th scope="row">{MONTH_ABBR[m.month - 1]}</th>
                  <td className="num">{m.income === null ? "—" : formatBRL(m.income)}</td>
                  <td className="num">{m.fixed === null ? "—" : formatBRL(m.fixed)}</td>
                  <td className="num">{m.degree === null ? "—" : percent(m.degree)}</td>
                  <td className="num">{m.toDate === null ? "—" : percent(m.toDate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

// CDI, IPCA e dólar do Banco Central. Só vai à internet quando o usuário clica.
export function RatesCard({ year, version, onRefresh }: { year: number; version: unknown; onRefresh: () => void }) {
  const [returns, setReturns] = useState<AccountReturn[]>([]);
  const [rates, setRates] = useState<MonthRates[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    read<MonthRates[]>("/rates").then(setRates, () => setError("Não consegui ler as taxas gravadas."));
  }, []);

  // As taxas entram na conta da rentabilidade: relê quando elas ou os dados do ano mudam.
  useEffect(() => {
    read<AccountReturn[]>(`/returns/${year}`).then(setReturns, () => setError("Não consegui ler a rentabilidade."));
  }, [year, version, rates]);

  async function refresh() {
    setBusy(true);
    setError(null);
    try {
      setRates(await read<MonthRates[]>("/rates/refresh", { method: "POST", headers: { "x-finapp": "1" } }));
      onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "erro ao atualizar");
    } finally {
      setBusy(false);
    }
  }

  const current = today().slice(0, 7);
  const inYear = rates.filter((r) => r.month.startsWith(`${year}-`));
  const series = returnSeries(year, current, returns, rates);
  const usd = MONTH_ABBR.map((_, i) => inYear.find((r) => Number(r.month.slice(5)) === i + 1)?.usd ?? null);
  return (
    <section className="card">
      <h2>Rentabilidade, inflação e dólar</h2>
      {returns.map((r) => {
        const goal = againstGoal(series, r.account);
        return r.goal !== null && goal ? (
          <div key={r.account}>
            <div className="stat-value">
              {comma(goal.difference.replace("-", ""))} p.p. {goal.difference.startsWith("-") ? "abaixo" : "acima"} da meta
            </div>
            <p className="card-sub">
              {r.account}, de janeiro a {MONTH_NAME[goal.month - 1]}: {percent(goal.percent)}. Meta: IPCA +{" "}
              {percent(r.goal)} ao ano: {percent(goal.goal)}.
            </p>
          </div>
        ) : (
          <div key={r.account}>
            <div className="stat-value">{r.ofCdi === null ? percent(r.percent) : `${r.ofCdi}% do CDI`}</div>
            <p className="card-sub">
              {r.account}, de {day(r.from)} a {day(r.to)}: {percent(r.percent)}.{" "}
              {r.cdi === null ? "Atualize o CDI para comparar." : `CDI no mesmo período: ${percent(r.cdi)}.`}
            </p>
          </div>
        );
      })}
      {inYear.length === 0 && <p className="muted">Sem taxas gravadas para {year}.</p>}
      {series.length > 0 && (
        <>
          <h3 className="row-title">Acumulado no ano</h3>
          <LineChart series={series} year={year} label={`Rentabilidade acumulada em ${year}, em %`} format={percent} />
        </>
      )}
      {usd.some((v) => v !== null) && (
        <>
          <h3 className="row-title">Dólar no fim do mês</h3>
          <LineChart series={[{ name: "Dólar", points: usd }]} year={year} label={`Dólar no fim de cada mês de ${year}, em reais`} format={brl} />
        </>
      )}
      <p className="card-sub">
        Meses fechados. CDI, IPCA e dólar: Banco Central. {returns.length > 0 && "Rentabilidade antes do Imposto de Renda."}{" "}
        {returns.filter((r) => r.byShare).map((r) => `${r.account}: pela cota, na data do depósito seguinte.`).join(" ")}
      </p>
      {inYear.length > 0 && (
        <details>
          <summary>Ver como tabela</summary>
          <div className="scroll-x">
            <table className="mini">
              <thead>
                <tr>
                  <th>Mês</th>
                  <th className="num">CDI no mês</th>
                  <th className="num">IPCA no mês</th>
                  {series.map((s) => (
                    <th key={s.name} className="num">{s.name} no ano</th>
                  ))}
                  <th className="num">Dólar</th>
                </tr>
              </thead>
              <tbody>
                {inYear.map((r) => (
                  <tr key={r.month}>
                    <th scope="row">
                      {MONTH_ABBR[Number(r.month.slice(5)) - 1]}
                      {r.month === current && " (parcial)"}
                    </th>
                    <td className="num">{r.cdi === null ? "—" : percent(r.cdi)}</td>
                    <td className="num">{r.ipca === null ? "—" : percent(r.ipca)}</td>
                    {series.map((s) => {
                      const v = s.points[Number(r.month.slice(5)) - 1] ?? null;
                      return <td key={s.name} className="num">{v === null ? "—" : percent(v)}</td>;
                    })}
                    <td className="num">{r.usd === null ? "—" : `R$ ${comma(r.usd)}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {error && <LoadError>{error}</LoadError>}
      <div className="actions">
        <button disabled={busy} onClick={() => void refresh()}>
          {busy ? "Atualizando…" : "Atualizar do Banco Central"}
        </button>
      </div>
    </section>
  );
}
