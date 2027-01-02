import { type FormEvent, useEffect, useState } from "react";
import { Decimal } from "decimal.js";
import { calendarFile, type Debt, today, upcoming, type UpcomingItem } from "@finapp/core";
import { send, useSave } from "./api";
import { categoryById } from "./categoryList";
import { LoadError } from "./connection";
import { Card } from "./figures";
import { brl, formatBRL, list, typedBRL } from "./format";
import type { BudgetResponse } from "./grid";
import { calendarEvents, DAYS, expectedOf, importReminder, typedBalance, type UpcomingData, upcomingYears } from "./upcomingData";
import { read } from "./WealthCards";
import { loadYear } from "./yearData";

export const dayMonth = (d: string) => d.split("-").reverse().slice(0, 2).join("/");
const nameOf = (i: UpcomingItem) => i.name ?? categoryById(i.categoryId ?? "")?.name ?? "Sem nome";
const signed = (v: string) => `${v.startsWith("-") ? "" : "+"}${formatBRL(v)}`;

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/calendar" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000); // a janela do Mac pergunta onde salvar antes de ler
}

function BalanceForm({ balance, onSave, onClose }: { balance: UpcomingData["balances"][number]; onSave: (body: unknown) => Promise<void>; onClose: () => void }) {
  const [text, setText] = useState(typedBRL(balance.amount));
  const { busy, error, setError, save } = useSave();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const amount = typedBalance(text);
    if (amount === null) return setError("Use um valor como 1.234,00.");
    void save(() => onSave({ account: balance.account, amount }));
  };
  return (
    <form className="filters wrap" onSubmit={submit}>
      <label>Saldo de hoje em {balance.account} (R$) <input autoFocus required inputMode="decimal" size={10} value={text} onChange={(e) => setText(e.target.value)} /></label>
      <button className="primary" disabled={busy}>Gravar</button>
      <button type="button" onClick={onClose}>Cancelar</button>
      {balance.typed && <button type="button" disabled={busy} onClick={() => void save(() => onSave({ account: balance.account, amount: null }))}>Usar o do extrato</button>}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

function DayForm({ item, data, onSave, onClose }: { item: UpcomingItem; data: UpcomingData; onSave: (body: unknown) => Promise<void>; onClose: () => void }) {
  const now = data.due.find((d) => d.categoryId === item.categoryId);
  const [day, setDay] = useState(now?.day ? String(now.day) : "");
  const [account, setAccount] = useState(now?.account ?? "");
  const { busy, error, save } = useSave();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save(() => onSave({ categoryId: item.categoryId, day: day === "" ? null : Number(day), account: account === "" ? null : account }));
  };
  return (
    <form className="filters wrap" onSubmit={submit}>
      {item.kind === "expected" && (
        <label>
          Dia de {nameOf(item)}{" "}
          <select autoFocus value={day} onChange={(e) => setDay(e.target.value)}>
            <option value="">Sem dia</option>
            {Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i === 30 ? "Último dia do mês" : i + 1}</option>)}
          </select>
        </label>
      )}
      <label>
        Conta{" "}
        <select value={account} onChange={(e) => setAccount(e.target.value)}>
          <option value="">Não informar</option>
          {data.balances.map((b) => <option key={b.account}>{b.account}</option>)}
        </select>
      </label>
      <button className="primary" disabled={busy}>Gravar</button>
      <button type="button" onClick={onClose}>Cancelar</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

// Próximos vencimentos: o que entra e sai nos próximos 30 dias e se o saldo cobre cada um.
export function UpcomingCard({ version }: { version: unknown }) {
  const [data, setData] = useState<UpcomingData | null>(null);
  const [years, setYears] = useState<BudgetResponse[]>([]);
  const [debts, setDebts] = useState<Debt[]>([]);
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState<string | null>(null); // conta, ou lista e posição do item
  useEffect(() => {
    let active = true;
    Promise.all([read<UpcomingData>("/upcoming"), read<Debt[]>("/debts"), ...upcomingYears(today()).map(loadYear)]).then(([u, d, ...y]) => {
      if (!active) return;
      setYears((y as Awaited<ReturnType<typeof loadYear>>[]).map((x) => x.expected));
      setDebts(d);
      setData(u);
      setError(false);
    }, () => active && setError(true));
    return () => {
      active = false;
    };
  }, [version]);
  if (error) return <LoadError>Não consegui ler os próximos vencimentos.</LoadError>;
  if (!data) return null;

  const r = upcoming({ on: data.on, days: DAYS, balances: data.balances, invoices: data.invoices, debts, expected: expectedOf(years), due: data.due });
  if (r.items.length + r.undated.length + r.unconfirmed.length === 0) return null;
  const post = (path: string) => async (body: unknown) => {
    setData((await send(path, body)) as UpcomingData);
    setEditing(null);
  };
  const row = (list: string, withBalance: boolean) => (i: UpcomingItem, n: number) => {
    const key = `${list}/${n}`;
    // Fatura já traz dia e conta; parcela que não está no orçamento não tem categoria para guardar a conta.
    const editable = i.categoryId !== null && data.balances.length > 0 || i.kind === "expected";
    if (editing === key) return <tr key={key}><td colSpan={withBalance ? 5 : 4}><DayForm item={i} data={data} onSave={post("/upcoming/day")} onClose={() => setEditing(null)} /></td></tr>;
    return (
      <tr key={key}>
        <td>{i.date ? dayMonth(i.date) : `${i.month.slice(5)}/${i.month.slice(0, 4)}`}</td>
        <th scope="row">{nameOf(i)}{i.account && <span className="muted"> · {i.account}</span>}</th>
        <td className={`num${i.amount.startsWith("-") ? "" : " good"}`}>{signed(i.amount)}</td>
        {withBalance && <td className={`num${i.balance?.startsWith("-") ? " bad" : ""}`}>{i.balance === null ? "—" : formatBRL(i.balance)}</td>}
        <td>{editable && <button className="link" aria-label={`Editar ${nameOf(i)}`} onClick={() => setEditing(key)}>{i.date === null && i.kind === "expected" ? "Definir dia" : "Editar"}</button>}</td>
      </tr>
    );
  };
  const table = (rows: UpcomingItem[], list: string, withBalance = false) => (
    <div className="scroll-x">
      <table className="mini">
        <thead><tr><th scope="col">{list === "sem-dia" ? "Mês" : "Dia"}</th><th scope="col">O quê</th><th scope="col" className="num">Valor (R$)</th>{withBalance && <th scope="col" className="num">Saldo depois</th>}<th scope="col" aria-label="Ação"></th></tr></thead>
        <tbody>{rows.map(row(list, withBalance))}</tbody>
      </table>
    </div>
  );
  const events = calendarEvents(r.items, data.on, nameOf);
  const loose = (out: boolean) => r.undated.filter((i) => i.amount.startsWith("-") === out).reduce((s, i) => s.plus(i.amount), new Decimal(0)).abs();
  const [owe, get] = [loose(true), loose(false)];
  const parts = list([...(get.isZero() ? [] : [`${brl(get.toString())} a receber`]), ...(owe.isZero() ? [] : [`${brl(owe.toString())} a pagar`])]);

  return (
    <Card title="Próximos vencimentos" sub={`O que entra e sai até ${dayMonth(r.until)}, em ordem de data. O saldo soma as contas abaixo, sem os investimentos.`}>
      {r.short ? (
        <p><strong className="bad">Falta dinheiro em {dayMonth(r.short.date)}: {brl(r.short.missing)}.</strong>{r.lowest && r.lowest.date !== r.short.date && ` O pior dia é ${dayMonth(r.lowest.date)}, com ${brl(r.lowest.balance)}.`}</p>
      ) : r.lowest ? (
        <p><strong className="good">O saldo cobre tudo o que tem dia marcado.</strong> O menor saldo é {brl(r.lowest.balance)}, em {dayMonth(r.lowest.date)}.</p>
      ) : (
        <p>Importe um extrato para ver se o saldo cobre estes pagamentos.</p>
      )}
      {r.undated.length > 0 && <p>Esta conta ainda não inclui {r.undated.length} {r.undated.length === 1 ? "item" : "itens"} sem dia: {parts}. Defina o dia deles para o aviso ficar certo.</p>}
      {!r.short && r.transfers.map((t) => <p key={t.account}>Em {dayMonth(t.date)}, faltam {brl(t.missing)} em {t.account}, mesmo com a soma das contas positiva.</p>)}
      {data.balances.length > 0 && (
        <ul className="queue">
          {data.balances.map((b) => (
            <li key={b.account}>
              {editing === b.account ? <BalanceForm balance={b} onSave={post("/upcoming/balance")} onClose={() => setEditing(null)} /> : (
                <>{b.account}: {brl(b.amount)} <span className="muted">({b.typed ? "digitado" : "extrato"}, {dayMonth(b.asOf)})</span> <button className="link" aria-label={`Atualizar saldo de ${b.account}`} onClick={() => setEditing(b.account)}>Atualizar</button></>
              )}
            </li>
          ))}
        </ul>
      )}
      {r.items.length > 0 && table(r.items, "com-dia", true)}
      <div className="actions">
        {events.length > 0 && <button onClick={() => download(calendarFile(events), "vencimentos.ics")}>Levar {events.length === 1 ? "1 pagamento" : `${events.length} pagamentos`} ao calendário</button>}
        <button onClick={() => download(calendarFile([importReminder(data.on)]), "lembrete-semanal.ics")}>Lembrar de importar toda semana</button>
      </div>
      <p className="card-sub">
        Cada botão baixa um arquivo para abrir no calendário. O aviso dos pagamentos toca às 9h da véspera; o de importar faturas e extratos, toda segunda às 9h.
        {events.length > 0 && " Nome e valor de cada pagamento vão no arquivo: se o seu calendário sincroniza, eles saem deste computador."}
      </p>
      {r.undated.length > 0 && <details open={r.items.length === 0}><summary>Sem dia ({r.undated.length})</summary>{table(r.undated, "sem-dia")}</details>}
      {r.unconfirmed.length > 0 && (
        <details>
          <summary>Para conferir ({r.unconfirmed.length})</summary>
          <p className="card-sub">O dia já passou e o extrato não confirma. Se foi pago, o saldo já conta; se não foi, falta descontar.</p>
          {table(r.unconfirmed, "conferir")}
        </details>
      )}
    </Card>
  );
}
