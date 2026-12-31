import { type FormEvent, useState } from "react";
import { addMonths, type Category, formatBRL, today } from "@finapp/core";
import { send } from "./api";
import { allCategories, setCategories } from "./categoryList";
import { MonthSelect } from "./MonthSelect";

// Contas de investimento: criar, renomear, esconder, dizer as regras e digitar o saldo do mês.
const accounts = (list: readonly Category[]) => list.filter((c) => c.kind === "investBalance");
const monthLabel = (m: string) => m.split("-").reverse().join("/");
const comma = (v: string) => v.replace(".", ",");
const thisYear = Number(today().slice(0, 4));

interface Draft { id: string | null; name: string; hidden: boolean; locked: boolean; goals: Record<string, string> }
const NEW: Draft = { id: null, name: "", hidden: false, locked: false, goals: {} };
const toDraft = (c: Category): Draft => ({
  id: c.id, name: c.name, hidden: c.hidden === true, locked: c.locked === true,
  goals: Object.fromEntries(Object.entries(c.goals ?? {}).map(([y, rate]) => [y, comma(rate)])),
});
const ruleText = (c: Category) =>
  [...Object.entries(c.goals ?? {}).map(([y, rate]) => `meta de ${y}: IPCA + ${comma(rate)}%`), c.locked && "sem resgate agora"].filter(Boolean).join(" · ");

export function Accounts({ onChanged }: { onChanged: () => void }) {
  const [list, setList] = useState(() => accounts(allCategories()));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [goalYear, setGoalYear] = useState(String(thisYear));
  const [balance, setBalance] = useState({ id: "", month: today().slice(0, 7), amount: "" });
  const [current, setCurrent] = useState<string | null>(null); // saldo que já existe no mês, à espera de confirmação
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<string | null>) {
    setBusy(true);
    setMessage(null);
    try {
      const text = await action();
      if (text !== null) {
        setMessage({ error: false, text });
        onChanged();
      }
    } catch (e) {
      setMessage({ error: true, text: e instanceof Error ? e.message : "Nada foi gravado." });
    } finally {
      setBusy(false);
    }
  }
  const saveAccount = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const next = (await send("/investments", draft)) as Category[];
      setCategories(next);
      setList(accounts(next));
      setDraft(null);
      return `Conta gravada: ${draft!.name.trim()}.`;
    });
  };
  const saveBalance = (replace: boolean) =>
    run(async () => {
      const r = (await send("/investments/balance", { ...balance, replace })) as { saved: boolean; current: string | null };
      setCurrent(r.saved ? null : r.current);
      if (!r.saved) return null;
      setBalance({ ...balance, amount: "" });
      return `Saldo de ${monthLabel(balance.month)} gravado.`;
    });
  const change = (patch: Partial<typeof balance>) => {
    setBalance({ ...balance, ...patch });
    setCurrent(null);
  };
  const open = list.filter((c) => !c.hidden);

  return (
    <section className="card">
      <h2>Contas de investimento</h2>
      <p className="card-sub">
        Onde seu dinheiro está investido. Se a conta tiver um extrato que o app lê, o saldo vem na importação e ela aparece aqui sozinha. Nas outras, digite o saldo
        no fim de cada mês, em reais.
      </p>
      <p className="card-sub">
        A meta é comparada com a rentabilidade em Investimentos. Conta sem resgate não entra na conta de amortizar ou investir, em Dívidas e bens.
      </p>
      {list.length === 0 && <p>Nenhuma conta ainda.</p>}
      {list.length > 0 && (
        <table className="mini">
          <tbody>
            {list.map((c) => (
              <tr key={c.id}>
                <th scope="row">{c.name}{c.hidden && <span className="muted"> (escondida)</span>}</th>
                <td className="muted">{ruleText(c)}</td>
                <td><button className="link" aria-label={`Editar ${c.name}`} onClick={() => setDraft(toDraft(c))}>Editar</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {draft ? (
        <form className="filters wrap" onSubmit={saveAccount}>
          <label>Nome da conta <input autoFocus required maxLength={60} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
          <label>
            Ano da meta{" "}
            <select aria-label="Ano da meta" value={goalYear} onChange={(e) => setGoalYear(e.target.value)}>
              {[thisYear - 1, thisYear, thisYear + 1].map((y) => <option key={y}>{y}</option>)}
            </select>
          </label>
          <label>
            Meta: IPCA + (% ao ano){" "}
            <input inputMode="decimal" size={10} placeholder="sem meta" aria-label={`Meta de ${goalYear}, em % ao ano acima do IPCA`} value={draft.goals[goalYear] ?? ""}
              onChange={(e) => setDraft({ ...draft, goals: { ...draft.goals, [goalYear]: e.target.value } })} />
          </label>
          <label><input type="checkbox" checked={draft.locked} onChange={(e) => setDraft({ ...draft, locked: e.target.checked })} /> Não dá para resgatar agora</label>
          {draft.id !== null && <label><input type="checkbox" checked={draft.hidden} onChange={(e) => setDraft({ ...draft, hidden: e.target.checked })} /> Esconder das listas</label>}
          <div className="actions">
            <button className="primary" disabled={busy}>Gravar conta</button>
            <button type="button" onClick={() => setDraft(null)}>Cancelar</button>
          </div>
        </form>
      ) : (
        <div className="actions"><button onClick={() => setDraft(NEW)}>Nova conta</button></div>
      )}
      {open.length > 0 && (
        <>
          <h3 className="row-title">Digitar um saldo</h3>
          <form className="filters wrap" onSubmit={(e) => { e.preventDefault(); void saveBalance(false); }}>
            <label>
              Conta{" "}
              <select required value={balance.id} onChange={(e) => change({ id: e.target.value })}>
                <option value="">Escolha</option>
                {open.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label>Mês <MonthSelect from={addMonths(today().slice(0, 7), -35)} to={today().slice(0, 7)} value={balance.month} onChange={(month) => change({ month })} /></label>
            <label>Saldo (R$) <input required inputMode="decimal" size={12} placeholder="ex.: 1.234,00" value={balance.amount} onChange={(e) => change({ amount: e.target.value })} /></label>
            {current === null && <button className="primary" disabled={busy}>Gravar saldo</button>}
          </form>
          {current !== null && (
            <div role="alert">
              <p>{monthLabel(balance.month)} já tem saldo de R$ {formatBRL(current)}. O valor digitado passa a valer sempre, mesmo que você importe um extrato depois.</p>
              <div className="actions">
                <button className="primary" disabled={busy} onClick={() => void saveBalance(true)}>Trocar pelo digitado</button>
                <button onClick={() => setCurrent(null)}>Manter</button>
              </div>
            </div>
          )}
        </>
      )}
      {message && <p role={message.error ? "alert" : "status"}>{message.text}</p>}
    </section>
  );
}
