import { useEffect, useState } from "react";
import { type Objective, type RetirementPlan, retirementProblem } from "@finapp/core";
import { Decimal } from "decimal.js";
import { LoadError } from "./connection";
import { typed } from "./Debts";
import { brl, formatBRL, typedBRL } from "./format";
import { type LifeView, lifeView } from "./lifeCycle";
import type { AccountBalance, AccountPosition } from "./netWorth";
import { objectivesView, outsideReserve } from "./objectives";
import { type MonthlySpending, type Reserve, reserveOptions } from "./reserve";
import { ageText, type Measured, NO_PLAN, type RetirementView, typedMonth } from "./retirement";
import type { Part } from "./summary";
import { Unsaved } from "./Unsaved";
import { read } from "./WealthCards";

const EMPTY = { name: "", reason: "", cost: "", saved: "", by: "" };
const up = (v: Decimal) => formatBRL(v.toFixed(2, Decimal.ROUND_UP)); // com o valor mostrado, o dinheiro dá
const monthText = (by: string) => by.split("-").reverse().join("/");

// Viagem, reforma, faculdade: quanto falta, quanto guardar por mês e o que isso muda no longo prazo. É uma conta, não um conselho.
export function ObjectivesCard({ plan, known, view, spending, invested, on, version, busy, unsaved, saved, error, onEdit, onSave }: {
  plan: RetirementPlan; known: Measured; view: RetirementView; spending: MonthlySpending | null; invested: readonly Part[]; on: string; version: unknown; busy: boolean; unsaved: boolean; saved: boolean; error: string | null; onEdit: (objectives: Objective[]) => void; onSave: () => void;
}) {
  const [draft, setDraft] = useState(EMPTY);
  const [editing, setEditing] = useState<number | null>(null); // posição do objetivo aberto no formulário
  const [problem, setProblem] = useState<string | null>(null);
  const [funds, setFunds] = useState<{ accounts: AccountBalance[]; positions: AccountPosition[]; reserve: Reserve } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    Promise.all([read<AccountBalance[]>("/accounts"), read<AccountPosition[]>("/positions"), read<Reserve>("/reserve")])
      .then(([accounts, positions, reserve]) => { setFunds({ accounts, positions, reserve }); setFailed(false); }, () => setFailed(true));
  }, [version]);

  const { names, rows, total, saved: separated } = objectivesView(plan, known, on);
  const free = funds && outsideReserve(reserveOptions(funds.accounts, funds.positions, invested), funds.reserve);
  const active = rows.filter((r) => !r.past);
  const main = names.includes("Médio") ? names.indexOf("Médio") : 0;
  const monthly = plan.monthly !== null && retirementProblem(plan) === null ? new Decimal(plan.monthly) : known.monthly?.amount.gt(0) ? known.monthly.amount : null;
  const life = (objectives: Objective[]) => (view.status === "ok" && spending ? lifeView({ ...plan, objectives }, view, spending, on) : null);
  const [withThem, without] = [life(plan.objectives), life([])];
  const ending = (v: LifeView) => {
    if (v.status !== "ok") return null;
    const s = v.scenarios.find((x) => x.name === "Médio")!;
    return s.out === null ? `sobram ${brl(s.left.toFixed(2))} aos ${plan.untilAge} anos` : `o dinheiro acaba aos ${ageText(s.out)}`;
  };
  const typing = Object.values(draft).some((v) => v.trim() !== ""); // preenchido, mas ainda não acrescentado
  const clear = () => { setDraft(EMPTY); setEditing(null); setProblem(null); };
  const add = () => {
    const value = (t: string) => typed(t) ?? (/^0*(,0+)?$/.test(t.trim()) ? "0" : "?"); // vazio = nada separado
    const objective: Objective = { name: draft.name.trim(), reason: draft.reason.trim(), by: typedMonth(draft.by), cost: value(draft.cost), saved: value(draft.saved) };
    const message = retirementProblem({ ...NO_PLAN, objectives: [objective] }) ?? (objective.by < on.slice(0, 7) ? `${objective.name}: use um mês a partir de agora.` : null);
    if (message !== null) return setProblem(message);
    clear();
    onEdit([...plan.objectives.filter((_, i) => i !== editing), objective].sort((a, b) => a.by.localeCompare(b.by)));
  };
  const open = (i: number) => {
    const o = plan.objectives[i]!;
    setEditing(i);
    setProblem(null);
    setDraft({ name: o.name, reason: o.reason, cost: typedBRL(o.cost), saved: Number(o.saved) === 0 ? "" : typedBRL(o.saved), by: monthText(o.by) });
  };
  const field = (key: keyof typeof EMPTY, label: string, size: number, max = 20, placeholder = "") => (
    <label>{label} <input inputMode={key === "cost" || key === "saved" ? "decimal" : "text"} size={size} maxLength={max} value={draft[key]} placeholder={placeholder} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} /></label>
  );

  return (
    <section className="card">
      <h2>Objetivos com valor e prazo</h2>
      <p className="card-sub">Viagem, reforma, faculdade: quanto falta e quanto guardar por mês até a data, em dinheiro de hoje. É uma conta, não uma recomendação.</p>
      {rows.length === 0 && <p>Nenhum objetivo ainda. Acrescente o primeiro abaixo.</p>}
      {active.length > 0 && (
        <p>
          <strong>Para cumprir tudo no prazo, no rendimento {names[main]!.toLowerCase()}: {brl(total[main]!.toFixed(2))} por mês.</strong>
          {monthly && ` Você aplica ${brl(monthly.toFixed(2))} por mês${total[main]!.gt(monthly) ? `: faltam ${brl(total[main]!.minus(monthly).toFixed(2))}.` : ", e isso cobre os objetivos."}`}
        </p>
      )}
      {rows.length > 0 && <p className="card-sub">Quanto guardar por mês (R$), em cada rendimento:</p>}
      {rows.length > 0 && (
        <div className="scroll-x">
          <table className="mini">
            <thead>
              <tr>
                <th scope="col">Objetivo</th><th scope="col" className="num">Falta (R$)</th>
                {names.map((n) => <th key={n} scope="col" className="num">{n}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ objective: o, past, missing, perMonth }, i) => (
                <tr key={i}>
                  <th scope="row">
                    {o.name}
                    {o.reason !== "" && <div className="card-sub">{o.reason}</div>}
                    <div className="card-sub">Até {monthText(o.by)}. Custa {formatBRL(o.cost)}{Number(o.saved) > 0 && `, com ${formatBRL(o.saved)} já separados`}.</div>
                    <button type="button" className="link" aria-label={`Alterar ${o.name}`} onClick={() => open(i)}>Alterar</button>{" "}
                    <button type="button" className="link" aria-label={`Remover ${o.name}`} onClick={() => { clear(); onEdit(plan.objectives.filter((_, k) => k !== i)); }}>Remover</button>
                  </th>
                  <td className="num">{formatBRL(missing.toFixed(2))}</td>
                  {past ? <td colSpan={names.length}>já passou, não entra na conta</td> : perMonth.map((v, k) => <td key={k} className="num wrap">{v === null ? "é para este mês" : up(v)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {free && separated.gt(Decimal.max(0, free)) && (
        <p role="alert">Você separou {brl(separated.toFixed(2))} para os objetivos, mas fora da reserva de emergência há {brl(free.toFixed(2))}, somando contas e investimentos. O mesmo dinheiro não pode contar duas vezes: diminua o separado ou a reserva.</p>
      )}
      {failed && <LoadError>Não consegui conferir se o dinheiro separado também está na reserva de emergência.</LoadError>}
      {active.length > 0 && (
        <>
          <p>
            {withThem && without && ending(withThem) && ending(without)
              ? `No ciclo financeiro de vida, no rendimento médio: com os objetivos, ${ending(withThem)}; sem eles, ${ending(without)}.`
              : "Para ver o efeito no ciclo financeiro de vida, complete os campos de Quanto dá para retirar, em Aposentadoria."}
          </p>
          <details>
            <summary>Como ler</summary>
            <p className="card-sub">
              Os rendimentos são os de Aposentadoria, acima da inflação; baixo vazio é 0. Para um prazo curto, olhe o baixo: não há tempo para recuperar uma perda. A aplicação precisa subir com a inflação, e termina quando chega a data de cada um.
              {" "}O ciclo tira dos investimentos o custo inteiro no mês marcado e não muda a sua aplicação. Quanto dá para retirar não desconta os objetivos.
            </p>
          </details>
        </>
      )}
      <form className="subform" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <div className="fields">
          {field("name", "Objetivo", 20, 60)}
          {field("reason", "Por que importa", 28, 200)}
          {field("cost", "Quanto custa hoje (R$)", 10)}
          {field("saved", "Já separado (R$)", 10)}
          {field("by", "Para quando (mês/ano)", 8, 7, "ex.: 05/2035")}
        </div>
        <div className="actions">
          <button>{editing === null ? "Acrescentar objetivo" : "Trocar objetivo"}</button>
          {editing !== null && <button type="button" onClick={clear}>Cancelar</button>}
        </div>
      </form>
      {problem && <p role="alert">{problem}</p>}
      <div className="actions"><button type="button" className="primary" disabled={busy} onClick={onSave}>Gravar objetivos</button><Unsaved card="Objetivos com valor e prazo" when={unsaved || typing} /></div>
      {error && <p role="alert">{error}</p>}
      {saved && !typing && <p role="status">Objetivos gravados.</p>}
    </section>
  );
}
