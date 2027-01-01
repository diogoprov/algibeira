import { type FormEvent, useEffect, useState } from "react";
import { CASE_LABEL, type CaseName, CASES, type CasePlan, type Debt, debtBalance, NO_PROTECTION, type Policy, type ProtectionPlan, protectionProblem, type RetirementPlan, retirementProblem, today } from "@finapp/core";
import { Decimal } from "decimal.js";
import { send, useSave } from "./api";
import { LoadError } from "./connection";
import { typed } from "./Debts";
import { brl, comma, formatBRL, list, typedBRL } from "./format";
import type { BudgetResponse } from "./grid";
import type { Go } from "./Empty";
import { type AccountBalance, type AccountPosition, type AccountReturn, assetsAndDebts, type AssetValue, type MonthRates } from "./netWorth";
import { type CaseResult, type CaseView, type KnownForProtection, instalmentsPaid, protectionView, suggestedLength, suggestedSpending } from "./protection";
import { monthlySpending, type Reserve, reserveOptions, reserveStatus } from "./reserve";
import { measured, monthsOf, typedMonth, usedRates } from "./retirement";
import { latestInvested } from "./summary";
import { Unsaved } from "./Unsaved";
import { read } from "./WealthCards";

type Draft = { cases: Record<CaseName, Record<keyof CasePlan, string>>; policies: Policy[]; assets: string[]; locked: string[] };
const EMPTY_POLICY = { name: "", amount: "", until: "", disability: false, death: true };
const TITLE = "E se a renda parar";

// Valor guardado ⇄ texto do campo. Vazio = não informado.
export const money = (v: string | null) => (v === null ? "" : Number(v) === 0 ? "0" : typedBRL(v));
const show = (p: ProtectionPlan): Draft => {
  const fields = (c: CasePlan) => ({ spending: money(c.spending), length: String(c.length ?? ""), benefit: money(c.benefit), benefitLength: String(c.benefitLength ?? ""), income: money(c.income), once: money(c.once) });
  return { ...p, cases: { job: fields(p.cases.job), disability: fields(p.cases.disability), death: fields(p.cases.death) } };
};
// Texto que não dá para ler segue como está, ou vira um número que a regra recusa: ela explica o erro.
export const amount = (t: string) => (t.trim() === "" ? null : (typed(t) ?? (/^0+(,0+)?$/.test(t.trim()) ? "0" : t)));
export const whole = (t: string) => (t.trim() === "" ? null : /^\d{1,3}$/.test(t.trim()) ? Number(t) : 0);
const planOf = (d: Draft): ProtectionPlan => {
  const fields = (c: Draft["cases"][CaseName]): CasePlan => ({ spending: amount(c.spending), length: whole(c.length), benefit: amount(c.benefit), benefitLength: whole(c.benefitLength), income: amount(c.income), once: amount(c.once) });
  return { ...d, cases: { job: fields(d.cases.job), disability: fields(d.cases.disability), death: fields(d.cases.death) } };
};
const span = ({ name, months }: CaseView) => (months === null ? "—" : name === "job" ? `${months} ${months === 1 ? "mês" : "meses"}` : `${months / 12} ${months === 12 ? "ano" : "anos"}`);
// O centavo vai contra quem usa: falta para cima, sobra para baixo.
const gap = (v: Decimal) => (v.gt(0) ? `faltam ${formatBRL(v.toFixed(2, Decimal.ROUND_UP))}` : `sobram ${formatBRL(v.abs().toFixed(2, Decimal.ROUND_DOWN))}`);

// Fica montada junto com as outras telas de Vida, para não perder o que foi digitado. `shown` relê o que as outras gravaram.
export function ProtectionCard({ shown, version, onGo }: { shown: boolean; version: unknown; onGo: Go }) {
  const [known, setKnown] = useState<KnownForProtection | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [stored, setStored] = useState<Draft | null>(null); // o que está no banco, para saber o que falta gravar
  const [policy, setPolicy] = useState(EMPTY_POLICY);
  const [editing, setEditing] = useState<number | null>(null); // posição do seguro aberto no formulário
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const { busy, error, setError, save } = useSave();
  const load = (p: ProtectionPlan) => { setDraft(show(p)); setStored(show(p)); };
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!shown) return;
    let old = false; // uma leitura mais nova já começou
    const on = today();
    const year = Number(on.slice(0, 4));
    Promise.all([
      read<BudgetResponse>(`/budget/${year - 1}`), read<BudgetResponse>(`/budget/${year}`), read<AccountReturn[]>(`/returns/${year - 1}`), read<AccountReturn[]>(`/returns/${year}`), read<MonthRates[]>("/rates"),
      read<AccountBalance[]>("/accounts"), read<AccountPosition[]>("/positions"), read<AssetValue[]>("/assets"), read<Debt[]>("/debts"), read<Reserve>("/reserve"), read<RetirementPlan>("/retirement"),
    ]).then(([before, current, earlier, returns, rates, accounts, positions, assets, debts, reserve, retirement]) => {
      if (old) return;
      setFailed(false);
      const years = [before, current];
      const without = monthlySpending(years, on.slice(0, 7), (m) => instalmentsPaid(debts, m, on));
      const invested = latestInvested(years);
      const spending = monthlySpending(years, on.slice(0, 7));
      const ready = retirementProblem(retirement) === null;
      const medium = ready ? usedRates(retirement, measured(years, [...earlier, ...returns], rates, invested, retirement.excluded, on)).find((r) => r.name === "Médio") : undefined;
      setKnown({
        spending: spending?.total ?? null, withoutDebts: without && Decimal.max(0, without.total), invested,
        lockedAccounts: current.categories.filter((c) => c.kind === "investBalance" && c.locked).map((c) => c.name),
        assets: assetsAndDebts(assets, [], on), debts: debts.reduce((s, d) => s.plus(debtBalance(d, on).payoff), new Decimal(0)),
        reserve: reserve.sources.length === 0 ? null : reserveStatus(reserve, reserveOptions(accounts, positions, invested), spending).saved,
        yearsToStop: ready && retirement.birth !== null && retirement.stopAge !== null ? Math.ceil(retirement.stopAge - (monthsOf(on) - monthsOf(retirement.birth)) / 12) : null,
        percent: medium?.percent ?? null, on,
      });
    }).catch(() => { if (!old) setFailed(true); });
    return () => { old = true; };
  }, [version, shown]);
  useEffect(() => { read<ProtectionPlan>("/protection").then(load, () => setFailed(true)); }, []);
  const unread = shown && failed && <LoadError>Não consegui ler os dados de riscos e proteção.</LoadError>;
  if (!known || !draft || !stored) return unread || null;

  const plan = planOf(draft);
  const wrong = protectionProblem(plan);
  const views = protectionView(wrong === null ? plan : NO_PROTECTION, known);
  const edit = (change: Partial<Draft>) => {
    setSaved(false);
    setError(null);
    setDraft({ ...draft, ...change });
  };
  const typing = policy.name.trim() !== "" || policy.amount.trim() !== "" || policy.until.trim() !== ""; // preenchido, mas ainda não acrescentado
  const unsaved = JSON.stringify(draft) !== JSON.stringify(stored);
  const clear = () => { setPolicy(EMPTY_POLICY); setEditing(null); setProblem(null); };
  const addPolicy = (e: FormEvent) => {
    e.preventDefault();
    const next: Policy = {
      name: policy.name.trim(), amount: typed(policy.amount) ?? "?", until: policy.until.trim() === "" ? null : typedMonth(policy.until),
      covers: (["disability", "death"] as const).filter((c) => policy[c]),
    };
    const message = protectionProblem({ ...NO_PROTECTION, policies: [next] });
    if (message !== null) return setProblem(message);
    clear();
    edit({ policies: editing === null ? [...draft.policies, next] : draft.policies.map((p, i) => (i === editing ? next : p)) });
  };
  const open = (i: number) => {
    const p = draft.policies[i]!;
    setEditing(i);
    setProblem(null);
    setPolicy({ name: p.name, amount: typedBRL(p.amount), until: p.until === null ? "" : p.until.split("-").reverse().join("/"), disability: p.covers.includes("disability"), death: p.covers.includes("death") });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    void save(async () => {
      const sent = JSON.stringify(draft);
      const kept = show((await send("/protection", { ...plan, assets: plan.assets.filter((a) => !gone.includes(a)), locked: plan.locked.filter((a) => !gone.includes(a)) })) as ProtectionPlan);
      setStored(kept);
      setDraft((now) => (JSON.stringify(now) === sent ? kept : now)); // o que se digitou enquanto gravava fica
      setSaved(true);
    });
  };
  const toggle = (key: "assets" | "locked", name: string, on: boolean) => edit({ [key]: on ? [...draft[key], name].sort() : draft[key].filter((x) => x !== name) });

  const field = (name: CaseName, key: keyof CasePlan, label: string, size: number, placeholder = "") => (
    <label>{label} <input inputMode="decimal" size={size} value={draft.cases[name][key]} placeholder={placeholder} onChange={(e) => edit({ cases: { ...draft.cases, [name]: { ...draft.cases[name], [key]: e.target.value } } })} /></label>
  );
  // O último diz que nome procurar em `unknown`: não informado não é zero.
  const rows: [string, (r: CaseResult) => Decimal, string, string?][] = [
    ["É preciso", (r) => r.need, ""], ["Benefício público", (r) => r.benefit, "−", "benefício público"], ["Outras rendas", (r) => r.income, "−", "outras rendas"], ["Patrimônio", (r) => r.wealth, "−", "reserva de emergência"], ["Dívidas a quitar", (r) => r.debts, "+"], ["Seguros", (r) => r.insurance, "−", "seguro"],
  ];
  const locked = known.invested.filter((p) => known.lockedAccounts.includes(p.name));
  const gone = [...draft.assets.filter((a) => !known.assets.some((x) => x.name === a)), ...draft.locked.filter((a) => !known.invested.some((x) => x.name === a))];
  const expired = plan.policies.filter((p) => p.until !== null && p.until < known.on.slice(0, 7));

  return (
    <>
    {unread}
    <section className="card" hidden={!shown}>
      <h2>{TITLE}</h2>
      <p className="card-sub">Se a renda parar, quanto dinheiro a família precisa, quanto já existe e quanto falta, em dinheiro de hoje. É só a conta: o app não diz se você precisa de um seguro nem qual.</p>
      {wrong !== null && <p role="alert">{wrong} Até corrigir, a tabela usa só o que o app mediu.</p>}
      <div className="scroll-x">
        <table className="mini">
          <thead><tr><th scope="col">Em R$</th>{views.map((v) => <th key={v.name} scope="col" className="num">{CASE_LABEL[v.name]}</th>)}</tr></thead>
          <tbody>
            <tr><th scope="row">Gasto por mês</th>{views.map((v) => <td key={v.name} className="num">{v.spending === null ? "—" : formatBRL(v.spending.toFixed(2))}</td>)}</tr>
            <tr><th scope="row">Por quanto tempo</th>{views.map((v) => <td key={v.name} className="num">{span(v)}</td>)}</tr>
            {rows.map(([label, value, sign, missing]) => (
              <tr key={label}><th scope="row">{label}</th>{views.map((v) => <td key={v.name} className="num wrap">{missing && v.unknown.includes(missing) ? "não informado" : v.result === null || (missing === "seguro" && v.name === "job") ? "—" : `${value(v.result).isZero() ? "" : sign} ${formatBRL(value(v.result).toFixed(2))}`.trim()}</td>)}</tr>
            ))}
            <tr><th scope="row"><strong>Resultado, sem rendimento</strong></th>{views.map((v) => <td key={v.name} className="num wrap"><strong>{v.result === null ? `informe ${list(v.fields)}` : gap(v.result.missing)}</strong></td>)}</tr>
            {known.percent !== null && <tr><th scope="row">Resultado, rendendo {comma(known.percent.toString())}% ao ano acima da inflação</th>{views.map((v) => <td key={v.name} className="num wrap">{v.result?.withYield ? gap(v.result.withYield) : "—"}</td>)}</tr>}
          </tbody>
        </table>
      </div>
      {views.some((v) => v.unknown.length > 0) && (
        <p><strong>Não informado, e por isso fora da conta.</strong> {views.filter((v) => v.unknown.length > 0).map((v) => `${CASE_LABEL[v.name]}: ${list(v.unknown)}.`).join(" ")}</p>
      )}
      {views.filter((v) => v.endsEarly.length > 0).map((v) => <p key={v.name}><strong>{CASE_LABEL[v.name]}:</strong> {list(v.endsEarly)} {v.endsEarly.length === 1 ? "vence" : "vencem"} antes do fim dos {span(v)}. A conta vale para hoje; depois do vencimento, falta mais.</p>)}
      {views.filter((v) => v.undated.length > 0).map((v) => <p key={v.name}><strong>{CASE_LABEL[v.name]}:</strong> sem a data de vencimento de {list(v.undated)}, a conta supõe que {v.undated.length === 1 ? "vale" : "valem"} o período todo.</p>)}
      {expired.length > 0 && <p>Já {expired.length === 1 ? "venceu e não conta" : "venceram e não contam"}: {list(expired.map((p) => p.name))}.</p>}
      {known.debts.gt(0) && <p className="card-sub">Na invalidez e na morte, a dívida inteira sai do patrimônio, e por isso o gasto sugerido não traz as parcelas dela. Na perda da renda, traz: você seguiria pagando.</p>}
      <details>
        <summary>Como ler</summary>
        <ul className="card-sub">
          <li><strong>Gasto sugerido:</strong> o de um mês típico. Parcelas de uma dívida já quitada ainda podem estar nele: se for o caso, digite o valor.</li>
          <li><strong>Patrimônio:</strong> na perda da renda, só a <button type="button" className="link" onClick={() => onGo("liquidez")}>reserva de emergência</button>. Nos outros casos, os investimentos e o que você marcar abaixo, pelo valor cheio, sem imposto nem custo de venda ou de inventário. O saldo das contas de banco não entra.</li>
          <li><strong>Sobra de um mês não paga outro:</strong> benefício e renda maiores que o gasto contam só até o valor dele.</li>
          <li><strong>Sem rendimento</strong> é a conta mais cautelosa. {known.percent === null ? "Para ver também com rendimento, preencha o rendimento médio em " : "O rendimento é o médio de "}<button type="button" className="link" onClick={() => onGo("aposentadoria")}>Aposentadoria</button>.</li>
          <li>O padrão de vida muda com o tempo, e somar gastos de hoje pode dar menos do que a família vai precisar. Refaça a conta quando a família, a dívida ou a renda mudar.</li>
        </ul>
      </details>

      <form onSubmit={submit}>
        {CASES.map((name) => {
          const [length, spending] = [suggestedLength(name, known), suggestedSpending(name, known)];
          const unit = name === "job" ? "meses" : "anos";
          return (
            <fieldset key={name} className="subform">
              <legend>{CASE_LABEL[name]}</legend>
              <div className="fields">
                {field(name, "spending", "Gasto por mês (R$)", 10, spending ? `usa ${formatBRL(spending.toFixed(2))}` : "")}
                {field(name, "length", `Por quantos ${unit}`, 4, length === null ? "" : `usa ${length}`)}
                {field(name, "benefit", "Benefício público por mês (R$)", 10)}
                {field(name, "benefitLength", `Benefício por quantos ${unit}`, 4, "o período todo")}
                {field(name, "income", "Outras rendas por mês (R$)", 10)}
                {field(name, "once", "Despesas de uma vez só (R$)", 10)}
              </div>
            </fieldset>
          );
        })}
        <p className="card-sub">O benefício depende do seu regime e do tempo de contribuição: consulte o Meu INSS ou o órgão em que você trabalha. Digite 0 se não houver. Outras rendas são as que continuam, como a de outra pessoa da família ou um aluguel. Uma vez só: funeral, inventário, adaptação da casa.</p>
        {known.assets.length + locked.length > 0 && (
          <fieldset className="subform">
            <legend>O que mais entra no patrimônio, na invalidez e na morte</legend>
            {locked.map((p) => <p key={`l-${p.name}`}><label><input type="checkbox" checked={draft.locked.includes(p.name)} onChange={(e) => toggle("locked", p.name, e.target.checked)} /> {p.name}: {brl(p.amount)}</label> <span className="card-sub">Sem resgate hoje: confira as regras do plano para cada caso.</span></p>)}
            {known.assets.map((p) => <p key={`a-${p.name}`}><label><input type="checkbox" checked={draft.assets.includes(p.name)} onChange={(e) => toggle("assets", p.name, e.target.checked)} /> {p.name}: {brl(p.amount)}</label></p>)}
            <p className="card-sub">Marque um bem só se a família o venderia.</p>
          </fieldset>
        )}
        {gone.length > 0 && <p>Marcado antes, mas não está mais nos seus dados e não conta: {list(gone)}. Ao gravar, sai da lista.</p>}
        <div className="actions"><button className="primary" disabled={busy}>Gravar riscos e proteção</button><Unsaved card={TITLE} when={unsaved || typing} /></div>
        {error && <p role="alert">{error}</p>}
        {saved && !typing && !unsaved && <p role="status">Riscos e proteção gravados.</p>}
      </form>

      <h3>Seguros que você já tem</h3>
      <p className="card-sub">Use o valor que o seguro paga, que está na apólice, e não o que você paga por ele. Se o financiamento tem um seguro que quita a dívida, ponha aqui também.</p>
      {draft.policies.length > 0 && (
        <div className="scroll-x">
          <table className="mini">
            <thead><tr><th scope="col">Seguro</th><th scope="col" className="num">Paga (R$)</th><th scope="col">Cobre</th><th scope="col">Vence</th></tr></thead>
            <tbody>
              {draft.policies.map((p, i) => (
                <tr key={i}>
                  <th scope="row">{p.name}{" "}
                    <button type="button" className="link" aria-label={`Alterar ${p.name}`} onClick={() => open(i)}>Alterar</button>{" "}
                    <button type="button" className="link" aria-label={`Remover ${p.name}`} onClick={() => { clear(); edit({ policies: draft.policies.filter((_, k) => k !== i) }); }}>Remover</button>
                  </th>
                  <td className="num">{formatBRL(p.amount)}</td>
                  <td>{list(p.covers.map((c) => CASE_LABEL[c].toLowerCase()))}</td>
                  <td>{p.until === null ? "não informado" : p.until.split("-").reverse().join("/")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <form className="subform" onSubmit={addPolicy}>
        <div className="fields">
          <label>Nome do seguro <input size={20} maxLength={60} value={policy.name} onChange={(e) => setPolicy({ ...policy, name: e.target.value })} /></label>
          <label>Quanto ele paga (R$) <input inputMode="decimal" size={10} value={policy.amount} onChange={(e) => setPolicy({ ...policy, amount: e.target.value })} /></label>
          <label>Vence em (mês/ano) <input size={8} maxLength={7} placeholder="ex.: 05/2035" value={policy.until} onChange={(e) => setPolicy({ ...policy, until: e.target.value })} /></label>
        </div>
        <p>
          <label><input type="checkbox" checked={policy.disability} onChange={(e) => setPolicy({ ...policy, disability: e.target.checked })} /> Cobre invalidez</label>{"\u2003"}
          <label><input type="checkbox" checked={policy.death} onChange={(e) => setPolicy({ ...policy, death: e.target.checked })} /> Cobre morte</label>
        </p>
        <div className="actions">
          <button>{editing === null ? "Acrescentar seguro" : "Trocar seguro"}</button>
          {(editing !== null || typing) && <button type="button" onClick={clear}>Cancelar</button>}
        </div>
      </form>
      {problem && <p role="alert">{problem}</p>}
      <p className="card-sub">Depois de acrescentar, clique em Gravar riscos e proteção.</p>
    </section>
    </>
  );
}
