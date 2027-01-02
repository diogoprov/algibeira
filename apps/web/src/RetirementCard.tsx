import { type FormEvent, useEffect, useState } from "react";
import { type LifeChange, lifeOutlook, type Objective, type RetirementPlan, retirementProblem, STATES, today } from "@finapp/core";
import { Decimal } from "decimal.js";
import { send, useSave } from "./api";
import { LoadError } from "./connection";
import { typed } from "./Debts";
import { Empty, type Go } from "./Empty";
import { brl, comma, formatBRL, list, typedBRL } from "./format";
import type { BudgetResponse } from "./grid";
import type { AccountReturn, MonthRates } from "./netWorth";
import { monthlySpending } from "./reserve";
import { ageText, measured, retirementView, savingsNeeded, SCENARIOS, type Scenario, typedMonth } from "./retirement";
import { latestInvested } from "./summary";
import type { View } from "./menu";
import { LifeCycleCard } from "./LifeCycleCard";
import { ObjectivesCard } from "./ObjectivesCard";
import { Unsaved } from "./Unsaved";
import { typicalNote } from "./spreads";
import { read } from "./WealthCards";

interface Loaded { years: BudgetResponse[]; returns: AccountReturn[]; rates: MonthRates[] }
interface Draft { birth: string; state: string | null; stopAge: string; untilAge: string; monthly: string; spending: string; income: string; pension: string; pensionAge: string; rates: string[]; excluded: string[]; changes: LifeChange[]; objectives: Objective[] }

const STATE_LIST = Object.entries(STATES).sort(([, a], [, b]) => a.localeCompare(b, "pt-BR"));
const years = (v: number) => `${v < -0.05 ? "−" : v > 0.05 ? "+" : ""}${comma(Math.abs(v).toFixed(1))} ano${Math.abs(v) >= 1.95 ? "s" : ""}`;
const show = (p: RetirementPlan): Draft => ({
  birth: p.birth === null ? "" : p.birth.split("-").reverse().join("/"), state: p.state, stopAge: String(p.stopAge ?? ""), untilAge: String(p.untilAge ?? ""), pensionAge: String(p.pensionAge ?? ""),
  monthly: p.monthly === null ? "" : typedBRL(p.monthly), spending: p.spending === null ? "" : typedBRL(p.spending), income: p.income === null ? "" : typedBRL(p.income), pension: p.pension === null ? "" : typedBRL(p.pension), rates: p.rates.map((r) => comma(r ?? "")), excluded: p.excluded, changes: p.changes, objectives: p.objectives,
});
// Texto que não dá para ler segue como está: a regra do plano explica o erro.
const orNull = <T,>(text: string, parse: (t: string) => T): T | null => (text.trim() === "" ? null : parse(text.trim()));
const amount = (text: string) => orNull(text, (t) => typed(t) ?? (/^0+(,0+)?$/.test(t) ? "0" : t));
const age = (text: string) => orNull(text, (t) => (/^\d{1,3}$/.test(t) ? Number(t) : 0));
const planOf = (d: Draft): RetirementPlan => ({
  birth: orNull(d.birth, typedMonth), state: d.state, stopAge: age(d.stopAge), untilAge: age(d.untilAge), pensionAge: age(d.pensionAge),
  monthly: amount(d.monthly), spending: amount(d.spending), income: amount(d.income), pension: amount(d.pension), rates: d.rates.map((r) => orNull(r, (t) => t.replace(",", "."))), excluded: d.excluded, changes: d.changes, objectives: d.objectives,
});

// As três telas de Vida: elas gravam o mesmo plano e ficam montadas juntas.
// Quanto dá para retirar por mês a partir de uma idade, e com que idade dá para viver de renda. É uma conta, não um conselho.
export function RetirementCard({ view: screen, version, onGo }: { view: View; version: unknown; onGo: Go }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [stored, setStored] = useState<Draft | null>(null); // o que está no banco, para saber o que falta gravar
  const [saved, setSaved] = useState(false);
  const [from, setFrom] = useState<"retirement" | "objectives" | "changes">("retirement"); // o cartão em que se gravou: a resposta aparece nele
  const { busy, error, setError, save } = useSave();
  const on = today();
  const load = (p: RetirementPlan) => { setDraft(show(p)); setStored(show(p)); };
  useEffect(() => {
    const year = Number(today().slice(0, 4));
    Promise.all([
      read<BudgetResponse>(`/budget/${year - 1}`), read<BudgetResponse>(`/budget/${year}`), read<AccountReturn[]>(`/returns/${year - 1}`), read<AccountReturn[]>(`/returns/${year}`), read<MonthRates[]>("/rates"),
    ]).then(([before, current, old, returns, rates]) => setLoaded({ years: [before, current], returns: [...old, ...returns], rates }), () => setError("Não consegui ler os dados da retirada."));
  }, [version]);
  useEffect(() => {
    read<RetirementPlan>("/retirement").then(load, () => setError("Não consegui ler os dados da retirada."));
  }, []);
  const elsewhere = screen === "riscos"; // essa tela tem o cartão e os avisos dela
  if (!loaded || !draft || !stored) return error && !elsewhere ? <LoadError>{error}</LoadError> : null;
  const invested = latestInvested(loaded.years);
  if (invested.length === 0) {
    return elsewhere ? null : (
      <Empty title="Nenhum saldo de investimento ainda" actions={[["Digitar saldo", () => onGo("contas")], ["Importar extrato", () => onGo("importar")]]}>
        As contas de aposentadoria, objetivos e ciclo de vida partem do que você já tem investido.
      </Empty>
    );
  }

  const plan = planOf(draft);
  const typical = monthlySpending(loaded.years, on.slice(0, 7));
  const spending = plan.spending !== null && retirementProblem(plan) === null ? { total: new Decimal(plan.spending), fixed: new Decimal(0), yearly: new Decimal(0), months: [] } : typical;
  const known = measured(loaded.years, loaded.returns, loaded.rates, invested, plan.excluded, on);
  const view = retirementView(plan, known, invested, spending, on);
  const closed = known.monthly?.months === 1 ? "um mês fechado" : `${known.monthly?.months} meses fechados`;
  const edit = (change: Partial<Draft>) => {
    setSaved(false);
    setError(null);
    setDraft({ ...draft, ...change });
  };
  const differs = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
  const unsaved = {
    retirement: differs({ ...draft, objectives: [], changes: [] }, { ...stored, objectives: [], changes: [] }),
    objectives: differs(draft.objectives, stored.objectives),
    changes: differs(draft.changes, stored.changes),
  };
  // Os três cartões gravam o mesmo plano.
  const submit = (card: typeof from) => {
    setFrom(card);
    setSaved(false);
    void save(async () => {
      load((await send("/retirement", plan)) as RetirementPlan);
      setSaved(true);
    });
  };
  const field = (key: "birth" | "stopAge" | "untilAge" | "monthly" | "spending" | "income" | "pension" | "pensionAge", label: string, size: number, placeholder = "") => (
    <label>{label} <input inputMode={key === "birth" ? "text" : "decimal"} size={size} value={draft[key]} placeholder={placeholder} onChange={(e) => edit({ [key]: e.target.value })} /></label>
  );
  // Só o ano do nascimento importa aqui, e ele vale mesmo com o resto por preencher.
  const birthYear = plan.birth !== null && retirementProblem({ ...plan, stopAge: null, untilAge: null, monthly: null, spending: null, income: null, pension: null, pensionAge: null, rates: [null, null, null] }) === null ? Number(plan.birth.slice(0, 4)) : null;
  const lives = birthYear === null ? [] : ([["Mulheres", "women"], ["Homens", "men"]] as const).flatMap(([label, sex]) => {
    const year = Number(on.slice(0, 4));
    const [o, country] = [lifeOutlook(sex, birthYear, year, plan.state), lifeOutlook(sex, birthYear, year)];
    return o && country ? [{ label, ...o, difference: o.average - country.average }] : [];
  });
  const main = view.status === "ok" ? view.scenarios.find((s) => s.name === "Médio")! : null;
  const needed = savingsNeeded(plan, known, invested, spending, on);
  const medium = needed?.scenarios.find((s) => s.name === "Médio");
  const target = medium?.until;
  // O centavo vai para cima: com o valor mostrado, o dinheiro dá.
  const up = (v: Decimal) => v.toFixed(2, Decimal.ROUND_UP);
  const now = view.status === "ok" ? view.monthly : null;
  const rows: [string, (s: Scenario) => string][] = view.status !== "ok" ? [] : [
    ["Rendimento acima da inflação, ao ano", (s) => `${comma(s.percent.toString())}%`],
    [`Patrimônio aos ${ageText(view.start)} (R$)`, (s) => formatBRL(s.wealth.toFixed(2))],
    ["Retirada por mês sem gastar o patrimônio (R$)", (s) => formatBRL(s.keep.toFixed(2))],
    [`Retirada por mês até os ${plan.untilAge} anos (R$)`, (s) => formatBRL(s.spend.toFixed(2))],
    ...(spending ? [
      ["Idade para viver de renda sem gastar o patrimônio", (s) => (s.ageKeep === null ? `não até os ${plan.untilAge}` : s.ageKeep === view.age ? "já dá hoje" : ageText(s.ageKeep))],
      [`Idade para viver de renda gastando até os ${plan.untilAge}`, (s) => (s.ageSpend === null ? `não até os ${plan.untilAge}` : s.ageSpend === view.age ? "já dá hoje" : ageText(s.ageSpend))],
    ] as [string, (s: Scenario) => string][] : []),
  ];

  return (
    <>
    <section className="card" hidden={screen !== "aposentadoria"}>
      <h2>Quanto dá para retirar</h2>
      <p className="card-sub">Quanto os investimentos pagam por mês a partir de uma idade, em dinheiro de hoje. É uma conta, não uma recomendação.</p>
      {view.status === "missing" && <p>Para calcular, preencha {list(view.fields)}.</p>}
      {view.status === "problem" && <p role="alert">{view.message}</p>}
      {view.status === "ok" && main && (
        <>
          <p>
            <strong>{view.start === view.age ? "Parando hoje" : `Parando aos ${ageText(view.start)}`}, no rendimento médio: {brl(main.keep.toFixed(2))} por mês sem gastar o patrimônio, ou {brl(main.spend.toFixed(2))} por mês até os {plan.untilAge} anos.</strong>
          </p>
          <div className="scroll-x">
            <table className="mini">
              <thead><tr><th scope="col">Cenário</th>{view.scenarios.map((s) => <th key={s.name} scope="col" className="num">{s.name}</th>)}</tr></thead>
              <tbody>{rows.map(([label, value]) => <tr key={label}><th scope="row">{label}</th>{view.scenarios.map((s) => <td key={s.name} className="num wrap">{value(s)}</td>)}</tr>)}</tbody>
            </table>
          </div>
          <p className="card-sub">
            Parte de {brl(view.balance.toFixed(2))} investidos, com {brl(view.monthly.toFixed(2))} aplicados por mês até parar.
            {spending && ` Viver de renda é pagar ${plan.spending === null ? "a despesa de um mês típico" : "a despesa por mês"}, de ${brl(spending.total.toFixed(2))}${plan.pension !== null ? `, junto com a aposentadoria de ${brl(plan.pension)} a partir dos ${plan.pensionAge}` : ""}, sem trabalhar mais.`}
            {plan.pension !== null && " A aposentadoria não está somada às retiradas."}
          </p>
          <p className="card-sub">A conta supõe o mesmo rendimento todo mês, e isso não acontece. Perder dinheiro logo depois de parar pesa mais do que perder mais tarde: olhe também o cenário baixo.</p>
        </>
      )}
      {needed && medium && (
        <>
          <h3>Quanto guardar por mês</h3>
          <p>
            <strong>
              Para ter {brl(needed.income.toFixed(2))} por mês {plan.pension !== null && "com a aposentadoria, "}dos {ageText(needed.start)} aos {plan.untilAge} anos, no rendimento médio,{" "}
              {target == null ? "falta dinheiro: parando hoje, não há mais tempo para guardar." : target.isZero() ? "o que você já tem basta." : `é preciso aplicar ${brl(up(target))} por mês até parar.`}
            </strong>
            {target != null && !target.isZero() && now && (now.gte(up(target)) ? ` A aplicação de ${brl(now.toFixed(2))} por mês já cobre isso.` : ` Com a aplicação de ${brl(now.toFixed(2))} por mês, faltam ${brl(new Decimal(up(target)).minus(now).toFixed(2))}.`)}
          </p>
          <div className="scroll-x">
            <table className="mini">
              <thead><tr><th scope="col">Aplicação por mês (R$)</th>{needed.scenarios.map((s) => <th key={s.name} scope="col" className="num">{s.name}</th>)}</tr></thead>
              <tbody>{([[`Para durar até os ${plan.untilAge} anos`, "until"], ["Para nunca acabar", "forever"]] as const).map(([label, key]) => (
                <tr key={key}><th scope="row">{label}</th>{needed.scenarios.map((s) => <td key={s.name} className="num wrap">{s[key] === null ? "não há valor que baste" : formatBRL(up(s[key]))}</td>)}</tr>
              ))}</tbody>
            </table>
          </div>
          <p className="card-sub">Em dinheiro de hoje: a aplicação precisa subir com a inflação. {plan.pension !== null && "Os investimentos pagam só o que a aposentadoria não cobre. "}Sem rendimento acima da inflação, o dinheiro sempre acaba um dia.</p>
        </>
      )}
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); submit("retirement"); }}>
        <div className="fields">
          {field("birth", "Nascimento (mês/ano)", 8, "ex.: 05/1980")}
          {field("stopAge", "Parar com que idade", 3)}
          {field("untilAge", "O dinheiro dura até que idade", 3)}
          {field("monthly", "Aplicação por mês até parar (R$)", 10, known.monthly?.amount.gte(0) ? `usa ${formatBRL(known.monthly.amount.toFixed(2))}` : "")}
          {field("spending", "Despesa por mês (R$)", 10, typical ? `usa ${formatBRL(typical.total.toFixed(2))}` : "")}
          {field("income", "Renda por mês que você quer ao parar (R$)", 10, spending ? `usa ${formatBRL(spending.total.toFixed(2))}` : "")}
          {field("pension", "Aposentadoria por mês (R$)", 10)}
          {field("pensionAge", "A partir de que idade", 3)}
        </div>
        <div className="filters wrap" role="group" aria-label="Rendimento acima da inflação, em % ao ano">
          <span className="filters-title">Rendimento acima da inflação (% ao ano)</span>
          {SCENARIOS.map((name, i) => (
            <label key={name}>{name} <input inputMode="decimal" size={8} value={draft.rates[i]} placeholder={i === 0 ? "usa 0" : i === 1 && known.rate?.percent.gt(0) ? `usa ${comma(known.rate.percent.toString())}` : ""} onChange={(e) => edit({ rates: draft.rates.map((r, k) => (k === i ? e.target.value : r)) })} /></label>
          ))}
        </div>
        <details>
          <summary>O que vale quando o campo fica vazio</summary>
          <p className="card-sub">
            Campo vazio usa o que o app mediu.{" "}
            {known.monthly && (known.monthly.amount.gte(0)
              ? `Aplicação: em média ${brl(known.monthly.amount.toFixed(2))} por mês, já descontados os resgates, em ${closed}. `
              : `Aplicação: em ${closed}, você resgatou mais do que aplicou, ${brl(known.monthly.amount.abs().toFixed(2))} por mês em média; digite quanto pretende aplicar. `)}
            {typical && `Despesa: a do meio entre ${typical.months.length === 1 ? "um mês fechado" : `${typical.months.length} meses fechados`}, ${brl(typical.total.toFixed(2))}; troque se eles tiveram gastos que não se repetem. ${typicalNote(typical, loaded.years[0]!.spreads ?? [])} A renda ao parar, vazia, é igual à despesa. `}
            {known.rate
              ? `Rendimento médio: ${comma(known.rate.percent.toString())}% ao ano em ${list(known.rate.accounts)}, já sem a inflação e com 15% de Imposto de Renda sobre o ganho, medido em ${known.rate.months === 1 ? "um mês" : `${known.rate.months} meses`}. ${known.rate.percent.gt(0) ? "É pouco tempo para prever décadas: troque se achar alto ou baixo demais." : "Como não passou da inflação, digite um valor."}`
              : "Rendimento médio: falta a rentabilidade de alguma conta ou o IPCA dos mesmos meses; digite um valor."}
            {" "}Baixo vazio é 0: só acompanha a inflação.
          </p>
        </details>
        {lives.length > 0 && (
          <details open>
            <summary>Até que idade vive quem nasceu em {birthYear}</summary>
            <div className="filters wrap">
              <label>Estado onde você mora{" "}
                <select value={plan.state ?? ""} onChange={(e) => edit({ state: e.target.value === "" ? null : e.target.value })}>
                  <option value="">Brasil todo</option>
                  {STATE_LIST.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                </select>
              </label>
            </div>
            <div className="scroll-x">
              <table className="mini">
                <thead><tr><th scope="col">{plan.state === null ? "Brasil" : STATES[plan.state]}</th><th scope="col" className="num">Em média</th><th scope="col" className="num">1 em cada 4 chega aos</th><th scope="col" className="num">1 em cada 10 chega aos</th></tr></thead>
                <tbody>{lives.map((l) => <tr key={l.label}><th scope="row">{l.label}</th><td className="num">{Math.round(l.average)}</td><td className="num">{l.quarter}</td><td className="num">{l.tenth}</td></tr>)}</tbody>
              </table>
            </div>
            <p className="card-sub">
              Para quem está vivo hoje. Usa a chance de morrer prevista para cada ano da vida dessas pessoas, na projeção média da ONU (World Population Prospects 2024). {plan.state !== null && `Ajustada pela mortalidade do estado, nas projeções do IBGE: em relação ao Brasil, a média muda ${list(lives.map((l) => `${years(l.difference)} para ${l.label.toLowerCase()}`))}. `}
              Não leva em conta {plan.state === null && "o estado, "}a renda nem a saúde. Muita gente passa da média, e para elas o dinheiro precisa durar mais.
            </p>
          </details>
        )}
        <details>
          <summary>Contas que entram na soma ({invested.filter((p) => !draft.excluded.includes(p.name)).length} de {invested.length})</summary>
          {invested.map((p) => (
            <p key={p.name}><label><input type="checkbox" checked={!draft.excluded.includes(p.name)} onChange={(e) => edit({ excluded: e.target.checked ? draft.excluded.filter((a) => a !== p.name) : [...draft.excluded, p.name] })} /> {p.name}: {brl(p.amount)}</label></p>
          ))}
        </details>
        <div className="actions"><button className="primary" disabled={busy}>Gravar retirada</button><Unsaved card="Quanto dá para retirar" when={unsaved.retirement} /></div>
        {error && from === "retirement" && <p role="alert">{error}</p>}
        {saved && from === "retirement" && <p role="status">Retirada gravada.</p>}
      </form>
    </section>
      <div hidden={screen !== "objetivos"}>
      <ObjectivesCard
        plan={plan} known={known} view={view} spending={spending} invested={invested} on={on} version={version}
        busy={busy} unsaved={unsaved.objectives} saved={saved && from === "objectives"} error={from === "objectives" ? error : null} onEdit={(objectives) => edit({ objectives })} onSave={() => submit("objectives")}
      />
      </div>
      <div hidden={screen !== "ciclo"}>
      <LifeCycleCard plan={plan} view={view} spending={spending} on={on} busy={busy} unsaved={unsaved.changes} saved={saved && from === "changes"} error={from === "changes" ? error : null} onEdit={(changes) => edit({ changes })} onSave={() => submit("changes")} />
      </div>
    </>
  );
}
