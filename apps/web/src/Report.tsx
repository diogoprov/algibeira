import { useEffect, useState } from "react";
import { type Debt, debtBalance, MONTH_ABBR, MONTH_NAME, today } from "@finapp/core";
import { send, useSave } from "./api";
import { LoadError } from "./connection";
import { Empty, type Go } from "./Empty";
import { FlowChart, FlowLegend } from "./figures";
import { brl, comma, formatBRL, list } from "./format";
import type { BudgetResponse } from "./grid";
import type { AccountPosition } from "./netWorth";
import { annualReport, type CategoryTotal, taxSummary } from "./annualReport";
import type { View } from "./menu";
import { MonthSelect } from "./MonthSelect";
import { StatementTable } from "./MonthStatement";
import { evened, leftOut, yearSpan } from "./spreads";
import { TaxReturnCard } from "./TaxReturnCard";
import { ALERT_FACTOR, expenseAlerts, lastBalanceMonth, type MonthSummary, monthStatement, monthSummaries, yearSummary } from "./summary";
import { NetWorthCard, read } from "./WealthCards";

const day = (iso: string) => iso.split("-").reverse().join("/");
const names = (months: number[]) => list(months.map((m) => MONTH_NAME[m - 1]!));

// No app do Mac quem imprime é a janela nativa; no navegador, a página.
function print() {
  const app = (window as { webkit?: { messageHandlers?: { print?: { postMessage(v: null): void } } } }).webkit?.messageHandlers?.print;
  if (app) app.postMessage(null);
  else window.print();
}

function Totals({ title, rows, total }: { title: string; rows: CategoryTotal[]; total: string }) {
  return (
    <section className="card">
      <h2>{title}: {brl(total)}</h2>
      <div className="scroll-x">
        <table className="mini assets">
          <thead><tr><th scope="col">Categoria</th><th scope="col" className="num">No ano</th><th scope="col" className="num">%</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <th scope="row"><span className="group">{r.group} › </span>{r.name}</th>
                <td className="num">{formatBRL(r.amount)}</td>
                <td className="num">{comma(r.percent)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// Números do ano só com meses fechados, enquanto ainda há previsão.
function Realized({ data, summaries }: { data: BudgetResponse; summaries: MonthSummary[] }) {
  const y = yearSummary(summaries);
  if (y.months.length === 0) return null;
  const stats = [["Receita", brl(y.income)], ["Despesa", brl(y.expense)], ["Receita menos despesa", brl(y.net)], ["Taxa de poupança", y.savingsRate === null ? "—" : `${comma(y.savingsRate)}%`]];
  return (
    <section className="card">
      <h2>O que já aconteceu em {data.year}</h2>
      <p className="card-sub">Só meses com receita e despesa completas: {names(y.months)}.</p>
      <div className="stats">
        {stats.map(([label, value]) => <div key={label} className="stat"><div className="stat-label">{label}</div><div className="stat-value">{value}</div></div>)}
      </div>
    </section>
  );
}

// Gasto diluído conta aqui em 12 partes, ou não conta: a despesa pode ser menor que a do mês na Planilha.
function Unusual({ data, onMonth }: { data: BudgetResponse; onMonth: (month: number) => void }) {
  const even = evened(data, today().slice(0, 7));
  const alerts = expenseAlerts(even, monthSummaries(even));
  const out = leftOut(data.spreads ?? [], ...yearSpan(data.year));
  if (alerts.length === 0 && out === "") return null;
  return (
    <section className="card alerts">
      <h2>Meses atípicos</h2>
      <p className="card-sub">
        Despesa realizada acima de {comma(String(ALERT_FACTOR))}× a mediana dos meses realizados em {data.year}. Meses projetados ficam de fora.{(data.spreads ?? []).some((s) => s.kind === "yearly") && " Gastos anuais diluídos contam em 12 partes."} {out}
      </p>
      {alerts.length === 0 && <p>Nenhum mês atípico.</p>}
      <ul>
        {alerts.map((a) => (
          <li key={a.month}>
            <button className="link" onClick={() => onMonth(a.month)}>{MONTH_NAME[a.month - 1]}</button>: despesa de {brl(a.expense)}, {comma(a.ratio)}× a mediana ({brl(a.median)}). Maior item: {a.topItem.name} ({brl(a.topItem.amount)}).
          </li>
        ))}
      </ul>
    </section>
  );
}

// Meses com receita ou despesa muito baixa. "Está completo" encerra o aviso do mês, e dá para voltar atrás.
function Incomplete({ year, months }: { year: number; months: number[] }) {
  const [checked, setChecked] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const { busy, error, save } = useSave();
  useEffect(() => {
    let active = true;
    read<string[]>("/checked-months").then((list) => active && setChecked(list), () => active && setFailed(true));
    return () => {
      active = false;
    };
  }, []);
  if (!checked && !failed) return null; // sem saber o que já foi conferido, o aviso piscaria
  const key = (m: number) => `${year}-${String(m).padStart(2, "0")}`;
  const open = months.filter((m) => !checked?.includes(key(m)));
  const done = months.filter((m) => !open.includes(m));
  const mark = (m: number, value: boolean) => void save(async () => setChecked((await send("/checked-months", { month: key(m), checked: value })) as string[]));
  const list = (of: number[], label: string, value: boolean) => (
    <ul>
      {of.map((m) => (
        <li key={m}>
          {MONTH_NAME[m - 1]}
          {checked && <button className="link keep no-print" disabled={busy} aria-label={`${label}: ${MONTH_NAME[m - 1]}`} onClick={() => mark(m, value)}>{label}</button>}
        </li>
      ))}
    </ul>
  );
  return (
    <div className="incomplete">
      {open.length > 0 && (
        <>
          <p className="card-sub"><strong>Confira se falta algum lançamento.</strong> A receita ou a despesa ficou abaixo de um quarto do mês típico. Se faltar, o total do ano ainda muda.</p>
          {list(open, "está completo", true)}
        </>
      )}
      {done.length > 0 && (
        <>
          <p className="card-sub">Valores baixos que você já conferiu:</p>
          {list(done, "desfazer", false)}
        </>
      )}
      {failed && <LoadError>Não consegui ler os meses já conferidos.</LoadError>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function Annual({ data, onMonth }: { data: BudgetResponse; onMonth: (month: number) => void }) {
  const r = annualReport(data);
  const { year } = data;
  const open = r.projected.length > 0; // ainda há previsão: não afirmar que aconteceu
  const net = brl(r.net.replace("-", ""));
  const last = lastBalanceMonth(r.summaries, 12);
  const cell = (v: string | null) => (v === null ? "—" : formatBRL(v));
  return (
    <>
      <section className="card">
        <h2>Relatório de {year}</h2>
        <div className="stat-value sentence">{r.net.startsWith("-") ? `${open ? "Devem faltar" : "Faltaram"} ${net}` : `${open ? "Devem sobrar" : "Sobraram"} ${net}`}</div>
        <p className="card-sub">
          {open ? "Previsão do ano: receita de" : "Você recebeu"} {brl(r.income)} e {open ? "despesa de" : "gastou"} {brl(r.expense)}{r.savingsRate !== null && `. A sobra é ${comma(r.savingsRate)}% do que entrou`}.
          Os números somam a Planilha{data.cells.some((c) => c.provenance === "rule") && " e, nos meses ainda abertos, os valores esperados do Planejar"}, com empréstimos recebidos dentro da receita.
        </p>
        {r.projected.length > 0 && <p className="card-sub">Ainda com valores projetados: {names(r.projected)}.</p>}
        {r.suspicious.length > 0 && <Incomplete year={year} months={r.suspicious} />}
        <FlowLegend />
        <FlowChart summaries={r.summaries} year={year} selected={0} />
        <div className="scroll-x">
          <table className="mini">
            <thead><tr><th scope="col">Mês</th><th scope="col" className="num">Receita</th><th scope="col" className="num">Despesa</th><th scope="col" className="num">Sobra</th><th scope="col" className="num">Investido</th></tr></thead>
            <tbody>
              {r.summaries.map((m) => (
                <tr key={m.month}>
                  <th scope="row">{MONTH_ABBR[m.month - 1]}{r.projected.includes(m.month) ? " *" : ""}</th>
                  <td className="num">{cell(m.income.amount)}</td><td className="num">{cell(m.expense.amount)}</td>
                  <td className="num">{cell(m.net.amount)}</td><td className="num">{cell(m.balance.amount)}</td>
                </tr>
              ))}
              <tr className="total">
                <th scope="row">Ano</th>
                <td className="num">{formatBRL(r.income)}</td><td className="num">{formatBRL(r.expense)}</td>
                <td className="num">{formatBRL(r.net)}</td><td className="num">{last ? formatBRL(last.balance.amount!) : "—"}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      {open && <Realized data={data} summaries={r.summaries} />}
      <Unusual data={data} onMonth={onMonth} />
      {last && `${year}-01-01` <= today() && <NetWorthCard invested={last.balance.amount!} year={year} month={last.month} version={data} />}
      <Totals title="Receitas" rows={r.incomeRows} total={r.income} />
      <Totals title="Despesas" rows={r.expenseRows} total={r.expense} />
    </>
  );
}

function Tax({ data }: { data: BudgetResponse }) {
  const { year } = data;
  const [owned, setOwned] = useState<{ positions: AccountPosition[]; debts: Debt[] } | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    Promise.all([read<AccountPosition[]>("/positions"), read<Debt[]>("/debts")]).then(
      ([positions, debts]) => setOwned({ positions, debts }),
      () => setError(true),
    );
  }, [data]);
  const t = taxSummary(data);
  if (t.empty) return <p>Nada realizado em {year} ainda: o app só tem previsões. O resumo aparece quando houver um mês fechado.</p>;
  const end = `${year}-12-31`;
  const debtsOn = end < today() ? end : today(); // dívida em data futura seria previsão
  const positions = owned?.positions.filter((p) => p.asOf.startsWith(String(year))) ?? [];
  const debts = owned?.debts.map((d) => ({ name: d.name, ...debtBalance(d, debtsOn) })).filter((d) => d.open.length > 0) ?? [];
  return (
    <>
      <section className="card">
        <h2>Para a declaração de {year + 1}, sobre o ano de {year}</h2>
        <p className="card-sub">
          Serve para juntar documentos e conferir a declaração pré-preenchida. <strong>Não copie estes valores para a declaração:</strong> o app
          guarda o que caiu na conta e o valor de mercado, e a Receita pede o bruto e o custo de compra. Tire dúvidas com seu contador.
        </p>
        {t.pending.length > 0 && <p className="card-sub"><strong>Previsões ficaram de fora: {names(t.pending)}.</strong> Os valores entram quando forem realizados.</p>}
      </section>
      <section className="card">
        <h2>O que você recebeu</h2>
        <div className="scroll-x">
          <table className="mini wraps">
            <thead><tr><th scope="col">Origem</th><th scope="col" className="num">Líquido no ano</th><th scope="col">O que buscar</th></tr></thead>
            <tbody>
              {t.income.map((r) => (
                <tr key={r.id}><th scope="row">{r.name}</th><td className="num">{formatBRL(r.amount)}</td><td>{r.note}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="card">
        <h2>O que pode reduzir o imposto</h2>
        <table className="mini wraps">
          <tbody>
            <tr><th scope="row">Médicos, dentista e plano, menos reembolsos</th><td className="num">{formatBRL(t.health)}</td><td>Junte os recibos. Remédio de farmácia e óculos não entram.</td></tr>
            <tr><th scope="row">Escola</th><td className="num">{formatBRL(t.education)}</td><td>Há limite por pessoa: R$ 3.561,50 na declaração de 2026. Confira o de {year + 1}.</td></tr>
            <tr><th scope="row">Previdência</th><td className="num">—</td><td>Use o informe do INSS, do fundo de pensão ou do PGBL. O desconto em folha não passa pelo app: digite em Simplificada ou completa, abaixo.</td></tr>
          </tbody>
        </table>
        <p className="card-sub">Para ver cada pagamento, filtre a categoria em Lançamentos.</p>
      </section>
      {error && <LoadError>Não consegui ler os ativos e as dívidas.</LoadError>}
      <section className="card">
        <h2>O que você tinha</h2>
        <p className="card-sub">A Receita pede o custo de compra em 31/12, que está no informe da corretora. O valor de mercado abaixo só ajuda a ver se falta algum ativo.</p>
        <table className="mini wraps">
          <tbody>
            {Number(t.carPaid) !== 0 && <tr><th scope="row">Carro</th><td className="num">{formatBRL(t.carPaid)}</td><td>Entrada e parcelas pagas em {year}. Some o carro usado, se entrou na troca. Não use a FIPE.</td></tr>}
            <tr><th scope="row">Imóvel, se tiver</th><td className="num">—</td><td>O que você pagou, igual à declaração anterior. Não use a estimativa do app.</td></tr>
          </tbody>
        </table>
        {positions.map((p) => (
          <div key={p.account}>
            <h3 className="row-title">{p.account}, em {day(p.asOf)}</h3>
            {p.asOf !== end && <p className="card-sub">Ainda não é a posição de 31/12.</p>}
            <div className="scroll-x">
              <table className="mini assets">
                <thead><tr><th scope="col">Ativo</th><th scope="col" className="num">Quantidade</th><th scope="col" className="num">Mercado ({p.currency === "USD" ? "US$" : "R$"})</th></tr></thead>
                <tbody>
                  {p.assets.map((a) => (
                    <tr key={a.name}><th scope="row">{a.name}</th><td className="num">{a.name === "Caixa" ? "" : (a.quantity === null ? "—" : comma(a.quantity))}</td><td className="num">{formatBRL(a.value)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </section>
      <section className="card">
        <h2>O que você devia em {day(debtsOn)}</h2>
        {debtsOn !== end && <p className="card-sub">Ainda não é a situação de 31/12.</p>}
        <table className="mini">
          <tbody>
            {debts.map((d) => <tr key={d.name}><th scope="row">{d.name}</th><td className="num">{formatBRL(d.payoff)}</td></tr>)}
          </tbody>
        </table>
        <p className="card-sub">
          Empréstimo pessoal acima de R$ 5 mil vai na ficha de dívidas, mesmo quitado no ano, com saldo zero. Financiamento com o carro em garantia não vai: aparece só na ficha do carro.
        </p>
      </section>
    </>
  );
}

export function Report({ view, data, expected, month, onMonth, onGo }: { view: View; data: BudgetResponse; expected: BudgetResponse; month: number; onMonth: (month: number) => void; onGo: Go }) {
  const { year } = data;
  if (expected.cells.length === 0) {
    return (
      <Empty title={`Sem relatório de ${year}`} actions={[["Importar", () => onGo("importar")]]}>
        O relatório resume os meses fechados. Ele aparece quando houver faturas ou extratos desse ano.
      </Empty>
    );
  }
  return (
    <>
      <div className="filters wrap no-print">
        {view === "mes" && <MonthSelect from={`${year}-01`} to={`${year}-12`} value={`${year}-${String(month).padStart(2, "0")}`} onChange={(m) => onMonth(Number(m.slice(5)))} />}
        <button className="primary" onClick={print}>Imprimir ou salvar em PDF</button>
      </div>
      {view === "ano" && <Annual data={expected} onMonth={(m) => { onMonth(m); onGo("mes"); }} />}
      {view === "mes" && <StatementTable st={monthStatement(expected, month)} month={month} year={year} />}
      {view === "ir" && <Tax data={data} />}
      {/* Fica montado nas outras telas de Relatórios: trocar entre elas não pergunta antes e perderia o que foi digitado. */}
      <TaxReturnCard key={year} shown={view === "ir"} data={expected} />
    </>
  );
}
