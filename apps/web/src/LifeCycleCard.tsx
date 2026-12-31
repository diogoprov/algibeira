import { useState } from "react";
import { type LifeChange, type RetirementPlan, retirementProblem } from "@finapp/core";
import type { Decimal } from "decimal.js";
import { LineChart } from "./chart";
import { typed } from "./Debts";
import { compactBRL } from "./figures";
import { brl, formatBRL } from "./format";
import { lifeView } from "./lifeCycle";
import type { MonthlySpending } from "./reserve";
import { ageText, monthsOf, NO_PLAN, type RetirementView, type Scenario, typedMonth } from "./retirement";
import { Unsaved } from "./Unsaved";

const WHAT: readonly (readonly [string, LifeChange["kind"], "" | "-"])[] = [
  ["Despesa por mês diminui", "expense", "-"], ["Despesa por mês aumenta", "expense", ""], ["Outra renda por mês começa", "other", ""],
  ["Renda do trabalho aumenta", "work", ""], ["Renda do trabalho diminui", "work", "-"], ["Dinheiro entra uma vez", "once", ""], ["Dinheiro sai uma vez", "once", "-"],
];
const whatOf = (c: LifeChange) => WHAT.find(([, kind, sign]) => kind === c.kind && (sign === "-") === c.amount.startsWith("-"))![0];
const EMPTY = { name: "", from: "", what: 0, amount: "" };
const point = (v: Decimal) => v.toFixed(2);
const compact = (v: string) => compactBRL(v).replace(/,00?$/, "").replace(/,0 /, " ");

// Renda, despesa e patrimônio por idade, ao lado da curva da hipótese do ciclo de vida. É uma conta, não um conselho.
// Usa o que está preenchido na calculadora de retirada, mesmo antes de gravar.
export function LifeCycleCard({ plan, view, spending, on, busy, unsaved, saved, error, onEdit, onSave }: {
  plan: RetirementPlan; view: RetirementView; spending: MonthlySpending | null; on: string; busy: boolean; unsaved: boolean; saved: boolean; error: string | null; onEdit: (changes: LifeChange[]) => void; onSave: () => void;
}) {
  const [draft, setDraft] = useState(EMPTY);
  const [problem, setProblem] = useState<string | null>(null);
  const [shown, setShown] = useState<Scenario["name"]>("Médio");
  const life = view.status === "ok" && spending ? lifeView(plan, view, spending, on) : null;
  const main = life?.status === "ok" ? (life.scenarios.find((s) => s.name === shown) ?? life.scenarios.find((s) => s.name === "Médio")!) : null;
  const typing = [draft.name, draft.from, draft.amount].some((v) => v.trim() !== ""); // preenchido, mas ainda não acrescentado
  const add = () => {
    const [, kind, sign] = WHAT[draft.what]!;
    const change: LifeChange = { name: draft.name.trim(), from: typedMonth(draft.from), kind, amount: `${sign}${typed(draft.amount) ?? "?"}` };
    const message = retirementProblem({ ...NO_PLAN, changes: [change] }) ?? (change.from < on.slice(0, 7) ? `${change.name}: use um mês a partir de agora. O que já mudou está na despesa medida.` : null);
    setProblem(message);
    if (message !== null) return;
    setDraft(EMPTY);
    onEdit([...plan.changes, change].sort((a, b) => a.from.localeCompare(b.from)));
  };
  const series = (name: string, of: (p: NonNullable<typeof main>["points"][number]) => Decimal, goalOf?: string) => ({ name, points: main!.points.map((p) => point(of(p))), ...(goalOf ? { goalOf } : {}) });
  const axis = main && {
    // A cada 5 anos, ou 10 se não couber: há um ponto por ano.
    tick: (i: number, room: number) => { const m = main.points[i]!.months; return m % (room * 5 < 22 ? 120 : 60) === 0 ? String(m / 12) : ""; },
    title: (i: number) => ageText(main.points[i]!.months),
  };
  const end = `${plan.untilAge} anos`;

  return (
    <section className="card">
      <h2>Ciclo financeiro de vida</h2>
      <p className="card-sub">Renda, despesa e patrimônio por idade, em dinheiro de hoje, com o que está preenchido em Aposentadoria. É uma conta, não uma recomendação.</p>
      {view.status !== "ok" && <p>Para ver o gráfico, complete os campos de Quanto dá para retirar, em Aposentadoria.</p>}
      {view.status === "ok" && !spending && <p>Para ver o gráfico, digite a despesa por mês em Aposentadoria: ainda não há um mês fechado para medi-la.</p>}
      {life?.status === "problem" && <p role="alert">{life.message}</p>}
      {life?.status === "ok" && main && axis && view.status === "ok" && spending && (
        <>
          <p>
            <strong>
              No rendimento {main.name.toLowerCase()}, {main.out === null ? `o dinheiro dura até os ${end} e sobram ${brl(point(main.left))}.` : `o dinheiro acaba aos ${ageText(main.out)}.`}
            </strong>
          </p>
          <div className="filters wrap">
            <label>Cenário do gráfico{" "}
              <select value={main.name} onChange={(e) => setShown(e.target.value as Scenario["name"])}>{life.scenarios.map((s) => <option key={s.name}>{s.name}</option>)}</select>
            </label>
          </div>
          <h3>Patrimônio (R$)</h3>
          <LineChart series={[series("Patrimônio", (p) => p.wealth), series("Teoria", (p) => p.theory, "Patrimônio")]} year={0} axis={axis} label={`Patrimônio por idade, até os ${end}`} format={compact} />
          <h3>Renda e despesa por mês (R$)</h3>
          <LineChart series={[series("Renda", (p) => p.income), series("Despesa", (p) => p.expense), series("Teoria", () => main.expense, "Despesa")]} year={0} axis={axis} label={`Renda e despesa por mês, por idade, até os ${end}`} format={compact} />
          <p className="card-sub">Tracejado: a teoria do ciclo de vida.</p>
          <div className="scroll-x">
            <table className="mini">
              <thead><tr><th scope="col">Cenário</th>{life.scenarios.map((s) => <th key={s.name} scope="col" className="num">{s.name}</th>)}</tr></thead>
              <tbody>
                <tr><th scope="row">O dinheiro acaba aos</th>{life.scenarios.map((s) => <td key={s.name} className="num wrap">{s.out === null ? `não até os ${plan.untilAge}` : ageText(s.out)}</td>)}</tr>
                <tr><th scope="row">Sobra aos {end} (R$)</th>{life.scenarios.map((s) => <td key={s.name} className="num wrap">{formatBRL(point(s.left))}</td>)}</tr>
                <tr><th scope="row">Despesa por mês na teoria (R$)</th>{life.scenarios.map((s) => <td key={s.name} className="num wrap">{formatBRL(point(s.expense))}</td>)}</tr>
              </tbody>
            </table>
          </div>
          <details>
            <summary>Como ler</summary>
            <p className="card-sub">
              A linha tracejada é a hipótese do ciclo de vida, de Franco Modigliani. A pessoa gasta o mesmo valor todo mês, junta enquanto trabalha e usa tudo até a idade final.
              {main.debt && " Abaixo de zero, a teoria supõe que dá para tomar emprestado ao mesmo juro, o que na prática não acontece."}
            </p>
            <p className="card-sub">
              A despesa começa em {brl(point(spending.total))}{plan.spending === null && ", a de um mês típico,"} e só muda com o que você acrescentar abaixo. A renda do trabalho, de {brl(point(life.work))}, é essa despesa mais a aplicação por mês, e vai até {view.start === view.age ? "hoje" : `os ${ageText(view.start)}`}.
              {" "}O rendimento dos investimentos entra no patrimônio, não na renda. Ele é igual todo mês nesta conta, e na vida real não é: perder dinheiro logo depois de parar pesa mais.
            </p>
          </details>
          <details>
            <summary>Ver como tabela</summary>
            <div className="scroll-x">
              <table className="mini">
                <thead><tr><th scope="col">Idade</th><th scope="col" className="num">Renda</th><th scope="col" className="num">Despesa</th><th scope="col" className="num">Patrimônio</th><th scope="col" className="num">Patrimônio na teoria</th></tr></thead>
                <tbody>{main.points.map((p) => <tr key={p.months}><th scope="row">{ageText(p.months)}</th>{[p.income, p.expense, p.wealth, p.theory].map((v, i) => <td key={i} className="num">{formatBRL(point(v))}</td>)}</tr>)}</tbody>
              </table>
            </div>
          </details>
        </>
      )}
      <h3>O que vai mudar</h3>
      <p className="card-sub">Fim de um financiamento, filho que sai de casa, previdência complementar, venda de um bem. Valores em dinheiro de hoje. Valem só neste cartão. A aposentadoria já vem de Aposentadoria, e o custo de cada objetivo, de Objetivos.</p>
      {plan.changes.length > 0 && (
        <ul className="changes">
          {plan.changes.map((c, i) => (
            <li key={i}>
              {c.from.split("-").reverse().join("/")}{plan.birth !== null && view.status === "ok" && ` (${ageText(monthsOf(c.from) - monthsOf(plan.birth))})`}: {c.name}. {whatOf(c)}: {brl(c.amount.replace("-", ""))}.
              {c.from < on.slice(0, 7) && " Já passou e não entra na conta."}{" "}
              <button type="button" className="link" aria-label={`Remover ${c.name}`} onClick={() => onEdit(plan.changes.filter((_, k) => k !== i))}>Remover</button>
            </li>
          ))}
        </ul>
      )}
      <form className="subform" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <div className="fields">
          <label>Nome <input size={20} maxLength={60} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
          <label>O que muda{" "}
            <select value={draft.what} onChange={(e) => setDraft({ ...draft, what: Number(e.target.value) })}>{WHAT.map(([label], i) => <option key={label} value={i}>{label}</option>)}</select>
          </label>
          <label>Valor (R$) <input inputMode="decimal" size={10} value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} /></label>
          <label>A partir de (mês/ano) <input size={8} value={draft.from} placeholder="ex.: 05/2035" onChange={(e) => setDraft({ ...draft, from: e.target.value })} /></label>
        </div>
        <div className="actions"><button>Acrescentar</button></div>
      </form>
      {problem && <p role="alert">{problem}</p>}
      <div className="actions"><button type="button" className="primary" disabled={busy} onClick={onSave}>Gravar mudanças</button><Unsaved card="Ciclo financeiro de vida" when={unsaved || typing} /></div>
      {error && <p role="alert">{error}</p>}
      {saved && !typing && <p role="status">Mudanças gravadas.</p>}
    </section>
  );
}
