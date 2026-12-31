import { type FormEvent, useState } from "react";
import { Decimal } from "decimal.js";
import { type BudgetCell, formatBRL, kindOf, MONTH_ABBR, type RecurringRule, today } from "@finapp/core";
import { send } from "./api";
import { allCategories, categoryById, CategoryOptions } from "./categoryList";
import { typed } from "./Debts";
import { Fold } from "./Fold";
import { MonthSelect } from "./MonthSelect";

export type StoredRule = RecurringRule & { id: number; priceBase: string };

// Média mensal de uma categoria nos meses fechados que têm algum lançamento (até 12). Mês sem a categoria
// conta como zero. null se ela não aparece em nenhum.
export function monthlyAverage(cells: readonly BudgetCell[], categoryId: string, current: string): { amount: string; months: number } | null {
  const closed = cells
    .filter((c) => c.status === "realized" && ["income", "expense"].includes(kindOf(c.categoryId) ?? ""))
    .map((c) => ({ ...c, key: `${c.year}-${String(c.month).padStart(2, "0")}` }))
    .filter((c) => c.key < current);
  const months = [...new Set(closed.map((c) => c.key))].sort().slice(-12);
  const own = closed.filter((c) => c.categoryId === categoryId && months.includes(c.key));
  if (own.length === 0) return null;
  return { amount: own.reduce((s, c) => s.plus(c.amount.amount), new Decimal(0)).div(months.length).toFixed(2), months: months.length };
}

type Draft = { id: number | null; categoryId: string; amount: string; from: string; to: string; variable: boolean; adjusts: boolean };
const label = (m: string) => `${MONTH_ABBR[Number(m.slice(5)) - 1]}/${m.slice(0, 4)}`;

// Renda e gastos esperados por mês: a base da projeção.
export function Expected({ cells, rules, until, onChange }: { cells: BudgetCell[]; rules: StoredRule[]; until: string; onChange: (rules: StoredRule[]) => void }) {
  const current = today().slice(0, 7);
  const [empty] = useState(rules.length === 0); // aberto só se a tela começou vazia
  const [draft, setDraft] = useState<Draft | null>(null);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false); // pergunta antes de apagar
  const set = (patch: Partial<Draft>) => setDraft((d) => d && { ...d, ...patch });
  const edit = (d: Draft | null) => { setRemoving(false); setMessage(null); setDraft(d); };
  const start = (kind: "income" | "expense") => {
    edit({ id: null, categoryId: `${kind}/`, amount: "", from: current, to: until, variable: false, adjusts: kind === "expense" });
  };

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    setMessage(null);
    try {
      onChange((await action()) as StoredRule[]);
      setDraft(null);
      setMessage({ error: false, text: done });
    } catch (e) {
      setMessage({ error: true, text: e instanceof Error ? e.message : "Nada foi gravado." });
    } finally {
      setBusy(false);
    }
  }
  const name = draft && (categoryById(draft.categoryId)?.name ?? "");
  const save = (e: FormEvent) => {
    e.preventDefault();
    const amount = typed(draft!.amount);
    if (!amount) return setMessage({ error: true, text: "Use um valor como 1.234,00." });
    void run(() => send("/rules", { ...draft, amount: new Decimal(amount).toFixed(2) }), `Gravado: ${name}.`);
  };

  const order = new Map(allCategories().map((c, i) => [c.id, i]));
  const sorted = [...rules].sort((a, b) => (order.get(a.categoryId) ?? 0) - (order.get(b.categoryId) ?? 0) || a.from.localeCompare(b.from));
  const kind = draft && (kindOf(draft.categoryId) as "income" | "expense");
  const average = draft && monthlyAverage(cells, draft.categoryId, current);
  const form = draft && kind && (
    <form className="filters wrap" onSubmit={save}>
      <label>
        {kind === "income" ? "Renda" : "Gasto"}{" "}
        <select autoFocus required value={name === "" ? "" : draft.categoryId} onChange={(e) => set({ categoryId: e.target.value || `${kind}/` })}>
          <option value="">Escolha a categoria</option>
          <CategoryOptions kind={kind} keep={draft.categoryId} />
        </select>
      </label>
      <label>Valor por mês (R$) <input required inputMode="decimal" size={12} placeholder="ex.: 1.234,00" value={draft.amount} onChange={(e) => set({ amount: e.target.value })} /></label>
      <label>De <MonthSelect from={current} to={until} value={draft.from} onChange={(from) => set({ from })} /></label>
      <label>até <MonthSelect from={current} to={until} value={draft.to} onChange={(to) => set({ to })} /></label>
      <label><input type="checkbox" checked={draft.adjusts} onChange={(e) => set({ adjusts: e.target.checked })} /> Sobe com a inflação</label>
      {kind === "expense" && <label><input type="checkbox" checked={draft.variable} onChange={(e) => set({ variable: e.target.checked })} /> Dá para reduzir</label>}
      {average && new Decimal(average.amount).gt(0) && (
        <span>
          Média de {average.months} {average.months === 1 ? "mês fechado" : "meses fechados"}: R$ {formatBRL(average.amount)}.{" "}
          <button type="button" onClick={() => set({ amount: formatBRL(average.amount) })}>Usar</button>
        </span>
      )}
      <div className="actions">
        <button className="primary" disabled={busy}>Gravar</button>
        <button type="button" onClick={() => edit(null)}>Cancelar</button>
        {draft.id !== null && (
          removing ? (
            <>
              <span className="ask">Remover {name} da projeção? Não dá para desfazer.</span>
              <button type="button" className="danger" disabled={busy} onClick={() => void run(() => send(`/rules/${draft.id}`, undefined, "DELETE"), `Removido: ${name}.`)}>Sim, remover</button>
              <button type="button" autoFocus onClick={() => setRemoving(false)}>Não</button>
            </>
          ) : <button type="button" disabled={busy} onClick={() => setRemoving(true)}>Remover</button>
        )}
      </div>
      {message?.error && <p role="alert">{message.text}</p>}
    </form>
  );

  return (
    <Fold card title="Renda e gastos esperados" hint={rules.length === 0 ? "comece por aqui" : rules.length === 1 ? "1 valor" : `${rules.length} valores`} open={empty}>
      <p className="card-sub">
        A projeção usa estes valores nos meses que ainda não aconteceram. Para algo de uma vez só, como o IPVA, escolha o mesmo mês no começo e no fim.
      </p>
        {draft?.id === null ? form : (
          <div className="actions"><button onClick={() => start("income")}>Nova renda</button><button onClick={() => start("expense")}>Novo gasto</button></div>
        )}
        {message && !message.error && <p role="status">{message.text}</p>}
        {rules.length > 0 && (
          <div className="scroll-x">
            <table className="mini">
              <thead><tr><th scope="col">Categoria</th><th scope="col" className="num">Por mês (R$)</th><th scope="col">Período</th><th scope="col" aria-label="Ação"></th></tr></thead>
              <tbody>
                {sorted.map((r) => draft?.id === r.id ? <tr key={r.id}><td colSpan={4}>{form}</td></tr> : (
                  <tr key={r.id}>
                    <th scope="row">
                      {categoryById(r.categoryId)?.name}
                      <span className="muted">{kindOf(r.categoryId) === "income" ? " (renda)" : ""}{r.variable ? " (dá para reduzir)" : ""}{r.adjusts ? `, com inflação desde ${label(r.priceBase)}` : ""}</span>
                    </th>
                    <td className="num">{formatBRL(r.amount)}</td>
                    <td>{r.from === r.to ? label(r.from) : `${label(r.from)} a ${label(r.to)}`}</td>
                    <td>
                      <button className="link" aria-label={`Editar ${categoryById(r.categoryId)?.name}, ${label(r.from)}`} onClick={() => edit({ ...r, amount: formatBRL(r.amount) })}>Editar</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
    </Fold>
  );
}
