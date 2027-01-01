import { type FormEvent, useEffect, useState } from "react";
import { type ImportedPayer, MONTH_ABBR, MONTH_NAME, NO_TAX_RETURN, type Payer, type TaxReturn, taxReturnProblem, today } from "@finapp/core";
import { Decimal } from "decimal.js";
import { send, useSave } from "./api";
import { LoadError } from "./connection";
import { Fold } from "./Fold";
import { brl, formatBRL, list, monthSpans } from "./format";
import type { BudgetResponse } from "./grid";
import { amount, money } from "./ProtectionCard";
import { type AccountLine, deductionItems, otherIncome, type Payment, payments, taxView, usedPayers } from "./taxReturn";
import type { Txn } from "./transactionList";
import { Unsaved } from "./Unsaved";
import { read } from "./WealthCards";

const TITLE = "Simplificada ou completa";

// Como TaxReturn, mas com o texto de cada campo.
type Text<T> = { [K in keyof T]: string };
type Typed = "fund" | "sponsor" | "pgbl" | "dependents" | "students" | "extra" | "years";
type Draft = Text<Pick<TaxReturn, Typed>> & { payers: Text<Payer>[]; excluded: string[]; others: Record<string, string> };
const PAYER_FIELDS: [Exclude<keyof Payer, "name">, string][] = [
  ["income", "Renda tributável, com férias e sem 13º (R$)"], ["social", "INSS ou previdência oficial (R$)"], ["withheld", "Imposto retido, sem o do 13º (R$)"],
  ["repaid", "Devolvido, como reposição ao erário (R$)"], ["health", "Plano de saúde descontado (R$)"], ["healthBack", "Ressarcimento do plano (R$)"],
];
const EMPTY_PAYER: Text<Payer> = { name: "", income: "", repaid: "", social: "", withheld: "", health: "", healthBack: "" };
const count = (v: number | null) => (v === null ? "" : String(v));
const payerText = (p: Payer): Text<Payer> => ({ name: p.name, income: money(p.income), repaid: money(p.repaid), social: money(p.social), withheld: money(p.withheld), health: money(p.health), healthBack: money(p.healthBack) });
// De onde vem cada mês da fonte pagadora.
const origin = ({ yearly, known, repeated, absent }: ImportedPayer, year: number) => (yearly ? `informe de ${year}` : [
  known.length > 0 && `holerite de ${monthSpans(known)}`, repeated.length > 0 && `${monthSpans(repeated)} repete${repeated.length > 1 ? "m" : ""} o holerite anterior`, absent.length > 0 && `sem holerite e fora da conta: ${monthSpans(absent)}`,
].filter((t) => t !== false).join("; "));
const show = (t: TaxReturn): Draft => ({
  fund: money(t.fund), sponsor: money(t.sponsor), pgbl: money(t.pgbl), extra: money(t.extra), dependents: count(t.dependents), students: count(t.students), years: count(t.years),
  payers: t.payers.map(payerText),
  excluded: t.excluded, others: Object.fromEntries(Object.entries(t.others).map(([id, v]) => [id, v === "all" || v === "none" ? v : money(v)])),
});
// Número que não dá para ler vira -1, que a regra recusa com a explicação. Zero é resposta: nenhum dependente.
const integer = (t: string) => (t.trim() === "" ? null : /^\d{1,3}$/.test(t.trim()) ? Number(t) : -1);
const typedOf = (d: Draft): TaxReturn => ({
  fund: amount(d.fund), sponsor: amount(d.sponsor), pgbl: amount(d.pgbl), extra: amount(d.extra), dependents: integer(d.dependents), students: integer(d.students), years: integer(d.years),
  // Fonte acrescentada e ainda em branco não conta nem é gravada.
  payers: d.payers.filter((p) => Object.values(p).some((v) => v.trim() !== "")).map((p) => ({ name: p.name.trim(), income: amount(p.income) ?? "?", repaid: amount(p.repaid), social: amount(p.social), withheld: amount(p.withheld), health: amount(p.health), healthBack: amount(p.healthBack) })),
  excluded: d.excluded, others: Object.fromEntries(Object.entries(d.others).map(([id, v]) => [id, v === "all" || v === "none" ? v : (amount(v) ?? "?")])),
});

// O imposto do ano nas duas declarações e o efeito de um PGBL. `data` já traz os valores esperados dos meses abertos.
export function TaxReturnCard({ shown, data }: { shown: boolean; data: BudgetResponse }) {
  const { year } = data;
  const [paid, setPaid] = useState<Payment[] | null>(null);
  const [imported, setImported] = useState<ImportedPayer[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [stored, setStored] = useState<Draft | null>(null); // o que está no banco, para saber o que falta gravar
  const [failed, setFailed] = useState(false);
  const [saved, setSaved] = useState(false);
  const { busy, error, setError, save } = useSave();
  useEffect(() => {
    let old = false;
    Promise.all([read<Txn[]>("/transactions"), read<{ lines: AccountLine[] }>("/statements"), read<ImportedPayer[]>(`/payslips/${data.year}`)]).then(([txns, { lines }, payers]) => { if (!old) { setPaid(payments(txns, lines)); setImported(payers); setFailed(false); } }, () => { if (!old) setFailed(true); });
    return () => { old = true; };
  }, [data]);
  useEffect(() => {
    let old = false;
    read<TaxReturn>(`/tax-return/${year}`).then((t) => { if (!old) { setDraft(show(t)); setStored(show(t)); } }, () => { if (!old) setFailed(true); });
    return () => { old = true; };
  }, [year]);
  const unread = shown && failed && <LoadError>Não consegui ler os dados do imposto.</LoadError>;
  if (!paid || !imported || !draft || !stored) return unread || null;

  const typed = typedOf(draft);
  const wrong = taxReturnProblem(typed);
  const view = taxView(wrong === null ? typed : NO_TAX_RETURN, data, paid, imported);
  if (!view) return <section className="card" hidden={!shown}><h2>{TITLE}</h2><p>O app só tem as regras da Receita a partir de 2026.</p></section>;
  const { result: r, simulation: s, rules } = view;
  const used = usedPayers(typed, imported);
  const repeated = used.filter((p) => p.repeated.length > 0).map((p) => p.name);
  const closed = year < Number(today().slice(0, 4));
  const items = deductionItems(data, paid);
  const gone = draft.excluded.filter((k) => !items.some((i) => i.key === k));
  const edit = (change: Partial<Draft>) => {
    setSaved(false);
    setError(null);
    setDraft({ ...draft, ...change });
  };
  const editPayer = (i: number, change: Partial<Text<Payer>>) => edit({ payers: draft.payers.map((p, k) => (k === i ? { ...p, ...change } : p)) });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    void save(async () => {
      const sent = JSON.stringify(draft);
      const kept = show((await send(`/tax-return/${year}`, { ...typed, excluded: typed.excluded.filter((k) => !gone.includes(k)) })) as TaxReturn);
      setStored(kept);
      setDraft((now) => (JSON.stringify(now) === sent ? kept : now)); // o que se digitou enquanto gravava fica
      setSaved(true);
    });
  };
  const unsaved = JSON.stringify(draft) !== JSON.stringify(stored);
  const field = (key: Typed, label: string, placeholder = "") => <label>{label} <input inputMode="decimal" value={draft[key]} placeholder={placeholder} onChange={(e) => edit({ [key]: e.target.value })} /></label>;

  const guessed = [...new Set(items.filter((i) => i.projected && !draft.excluded.includes(i.key)).map((i) => MONTH_NAME[i.month - 1]!))];
  const incomes = otherIncome(data, {});
  const pending = incomes.filter((o) => draft.others[o.id] === undefined).length;
  const less = (v: Decimal) => (v.isZero() ? "0,00" : `− ${formatBRL(v)}`);
  const rows: [string, string, string][] = r ? [
    ...(view.gross.eq(view.income) ? [] : [["Renda recebida", formatBRL(view.gross), formatBRL(view.gross)], ["Devolvido ao empregador", less(view.gross.minus(view.income)), less(view.gross.minus(view.income))]] as [string, string, string][]),
    ["Renda tributável", formatBRL(view.income), formatBRL(view.income)],
    ["Desconto da simplificada", less(r.simplified.discount), "—"],
    ["Previdência oficial", "—", less(view.social)],
    ["PGBL e fundo do servidor", "—", less(r.pension)],
    ["Dependentes", "—", less(r.dependents)],
    ["Saúde, menos reembolsos", "—", less(r.health)],
    ["Escola", "—", less(r.education)],
    ["Base do imposto", formatBRL(r.simplified.base), formatBRL(r.complete.base)],
    ["Imposto pela tabela", formatBRL(r.simplified.tax), formatBRL(r.complete.tax)],
    [`Redução para renda até ${brl(rules.relief.upTo)}`, less(r.simplified.reduction), less(r.complete.reduction)],
    ["Imposto do ano", formatBRL(r.simplified.due), formatBRL(r.complete.due)],
    ["Já retido na fonte", less(view.withheld), less(view.withheld)],
  ] : [];
  const balance = (v: Decimal) => (v.isZero() ? "nada a pagar" : `${v.gt(0) ? "a pagar" : "a restituir"} ${formatBRL(v.abs())}`);
  const gap = r && r.simplified.due.minus(r.complete.due);

  return (
    <>
    {unread}
    <section className="card" hidden={!shown}>
      <h2>{TITLE}: o imposto de {year}</h2>
      <p className="card-sub">
        Compara as duas declarações e mostra o efeito de um PGBL. É uma estimativa: o programa da Receita faz a conta que vale, e o app não diz se você deve aplicar.
        {" "}Regras de <a href={rules.page} target="_blank" rel="noreferrer">{rules.year}, da Receita Federal</a>.
      </p>
      {rules.year !== year && <p><strong>O app ainda não tem a tabela de {year}</strong> e usa a de {rules.year}. O resultado pode mudar quando a nova sair.</p>}
      {wrong !== null && <p role="alert">{wrong} A conta volta quando isso for corrigido.</p>}
      {wrong === null && !r && <p>Para ver a conta, acrescente abaixo cada lugar que pagou salário em {year}. Ou importe o holerite ou o informe de rendimentos em Importar: o app só tem o que caiu na conta, já com os descontos.</p>}
      {r && gap && (
        <>
          <p>{gap.isZero() ? "O imposto é igual nas duas." : <>O imposto é menor na <strong>{gap.gt(0) ? "completa" : "simplificada"}</strong>: {brl(gap.abs())} a menos.</>}</p>
          <div className="scroll-x">
            <table className="mini">
              <thead><tr><th scope="col">Em R$</th><th scope="col" className="num">Simplificada</th><th scope="col" className="num">Completa</th></tr></thead>
              <tbody>
                {rows.map(([label, a, b]) => <tr key={label}><th scope="row">{label}</th><td className="num">{a}</td><td className="num">{b}</td></tr>)}
                <tr><th scope="row"><strong>Resultado</strong></th>{[r.simplified, r.complete].map((d, i) => <td key={i} className="num wrap"><strong>{balance(d.balance)}</strong></td>)}</tr>
              </tbody>
            </table>
          </div>
          {view.missing.length > 0 && <p><strong>Não informado, e por isso fora da conta:</strong> {list(view.missing)}.</p>}
          {repeated.length > 0 && <p>A renda de {list(repeated)} é uma previsão nos meses que repetem o holerite anterior.</p>}
          {guessed.length > 0 && <p>Saúde e escola incluem valores previstos, ainda não pagos: {guessed.length > 3 ? `${guessed.length} meses` : list(guessed)}.</p>}
          {incomes.some((o) => o.projected && !["none", undefined].includes(draft.others[o.id])) && <p>As outras receitas tributáveis incluem valores previstos, ainda não recebidos.</p>}
          <h3>Limite de 12% para PGBL</h3>
          {view.social.isZero()
            ? <p>O PGBL só reduz o imposto de quem também contribui para o INSS ou para a previdência dos servidores: preencha o campo na fonte pagadora, se houver. Para aposentados e pensionistas a regra é outra, e o app não a calcula.</p>
            : <p>{closed ? `O prazo para aplicar e reduzir o imposto de ${year} acabou em 31/12/${year}.` : `O limite é de ${brl(r.limit)}. Ainda cabem ${brl(r.room)}.`}</p>}
          {!closed && s && (
            <>
              <table className="mini wraps">
                <tbody>
                  <tr><th scope="row">Imposto a menos em {year}</th><td className="num">{formatBRL(s.saving)}</td><td>Em relação à declaração de menor imposto, sem essa aplicação.</td></tr>
                  {s.regressive !== null && <tr><th scope="row">Imposto no resgate, tabela regressiva</th><td className="num">{formatBRL(s.regressive)}</td><td>{s.percent}% depois de {typed.years} {typed.years === 1 ? "ano" : "anos"}. Não entra na declaração.</td></tr>}
                  <tr><th scope="row">Imposto no resgate, tabela progressiva</th><td className="num">{formatBRL(s.progressive)}</td><td>Se, no ano do resgate, a renda e as regras forem as de agora. Com renda menor, o imposto cai.</td></tr>
                </tbody>
              </table>
              {s.over.gt(0) && <p>{brl(s.over)} passam do limite e não reduzem o imposto deste ano, mas pagam imposto no resgate.</p>}
              <p className="card-sub"><strong>O PGBL adia o imposto, não o elimina.</strong> O imposto do resgate é sobre tudo: o valor aplicado, que está na tabela, e também o que render. A taxa do plano não entra na conta.</p>
            </>
          )}
        </>
      )}

      {imported.length > 0 && (
        <>
          <h3>Dos holerites e informes</h3>
          <div className="scroll-x">
            <table className="mini wraps">
              <thead><tr><th scope="col">Em R$</th><th scope="col" className="num">Renda</th><th scope="col" className="num">INSS ou oficial</th><th scope="col" className="num">Retido</th><th scope="col">Meses</th></tr></thead>
              <tbody>
                {imported.map((p) => (
                  <tr key={p.name}>
                    <th scope="row">{p.name}</th><td className="num">{formatBRL(p.income)}</td><td className="num">{formatBRL(p.social!)}</td><td className="num">{formatBRL(p.withheld!)}</td>
                    <td>{origin(p, year)}{used.includes(p)
                      ? <> <button type="button" className="link no-print" aria-label={`Digitar os valores de ${p.name}`} onClick={() => edit({ payers: [...draft.payers, payerText(p)] })}>Digitar no lugar</button></>
                      : <strong>. Vale o que você digitou abaixo.</strong>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="card-sub">O mês que repete o anterior não inclui férias nem o que acabava naquele mês. O fundo do servidor também vem daqui, e a parte do governo, do extrato do fundo ou do informe. A fonte digitada abaixo com o mesmo nome vale inteira no lugar da importada.</p>
          {typed.payers.length > 0 && used.length > 0 && <p><strong>Confira se a mesma fonte não está duas vezes.</strong> {list(typed.payers.map((p) => p.name))} {typed.payers.length === 1 ? "foi digitada" : "foram digitadas"} abaixo e {typed.payers.length === 1 ? "soma" : "somam"} com {list(used.map((p) => p.name))}. Se for a mesma com outro nome, remova a digitada.</p>}
        </>
      )}

      <form className="no-print" onSubmit={submit}>
        {draft.payers.map((p, i) => (
          <fieldset key={i} className="subform">
            <legend>{p.name.trim() || `Fonte pagadora ${i + 1}`}</legend>
            <div className="fields">
              <label>Nome <input maxLength={60} value={p.name} onChange={(e) => editPayer(i, { name: e.target.value })} /></label>
              {PAYER_FIELDS.map(([key, label]) => <label key={key}>{label} <input inputMode="decimal" value={p[key]} onChange={(e) => editPayer(i, { [key]: e.target.value })} /></label>)}
            </div>
            <div className="actions"><button type="button" className="link" aria-label={`Remover ${p.name.trim() || `fonte pagadora ${i + 1}`}`} onClick={() => edit({ payers: draft.payers.filter((_, k) => k !== i) })}>Remover</button></div>
          </fieldset>
        ))}
        <div className="actions"><button type="button" onClick={() => edit({ payers: [...draft.payers, EMPTY_PAYER] })}>Acrescentar fonte pagadora</button></div>
        <p className="card-sub">Some o que foi pago de janeiro a dezembro de {year}. Vale a data do pagamento: o salário de dezembro pago em janeiro é do ano seguinte.</p>
        <fieldset className="subform">
          <legend>Previdência e dependentes</legend>
          <div className="fields">
            {field("fund", "Fundo do servidor: sua parte, sem o 13º (R$)")}
            {field("sponsor", "Fundo do servidor: parte do governo (R$)")}
            {field("pgbl", `PGBL já aplicado em ${year} (R$)`)}
            {field("dependents", "Dependentes na declaração")}
            {field("students", "Quantas pessoas estudam")}
            {!closed && field("extra", "PGBL a simular (R$)")}
            {!closed && field("years", "Anos até o resgate")}
          </div>
        </fieldset>
        <p className="card-sub">VGBL não reduz o imposto: deixe de fora. Cada dependente desconta {brl(rules.dependent)} e só pode estar em uma declaração. Escola desconta até {brl(rules.education)} por pessoa: com mais de um estudante, o app supõe gasto parecido entre eles.</p>
        {items.length > 0 && (
          <Fold title="Saúde e escola" hint={`${items.length - draft.excluded.length + gone.length} de ${items.length} entram na conta`}>
            <p className="card-sub">Desmarque o que não vale na declaração: gasto de quem não é seu dependente, ou sem recibo. Valor negativo é reembolso.</p>
            {gone.length > 0 && <p>{gone.length === 1 ? "1 item que você tinha desmarcado mudou de valor, data ou categoria e pode ter voltado à conta." : `${gone.length} itens que você tinha desmarcado mudaram de valor, data ou categoria e podem ter voltado à conta.`} Confira a lista; ao gravar, este aviso sai.</p>}
            <div className="scroll-x">
              <table className="mini wraps">
                <tbody>
                  {items.map((i) => (
                    <tr key={i.key}>
                      <th scope="row"><label><input type="checkbox" checked={!draft.excluded.includes(i.key)} onChange={(e) => edit({ excluded: e.target.checked ? draft.excluded.filter((k) => k !== i.key) : [...draft.excluded, i.key] })} /> {i.label}</label></th>
                      <td>{MONTH_ABBR[i.month - 1]}{i.projected && ", previsto"}</td>
                      <td className="num">{formatBRL(i.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Fold>
        )}
        {incomes.length > 0 && (
          <Fold title="Outras receitas" hint={pending === 0 ? "todas revisadas" : `${pending} para revisar`}>
            <p className="card-sub">Diga o que é tributável. O app não decide por você: serviço prestado costuma ser, e bolsa de pesquisa pode não ser. O que não estiver revisado fica fora da conta. Salário e contratos vão nas fontes pagadoras.</p>
            <table className="mini wraps">
              <tbody>
                {incomes.map((o) => {
                  const choice = draft.others[o.id];
                  const kind = choice === undefined ? "" : choice === "all" || choice === "none" ? choice : "part";
                  const pick = (value: string) => {
                    const rest = Object.fromEntries(Object.entries(draft.others).filter(([id]) => id !== o.id));
                    edit({ others: value === "" ? rest : { ...rest, [o.id]: value === "part" ? "0" : value } });
                  };
                  return (
                    <tr key={o.id}>
                      <th scope="row">{o.name}</th>
                      <td className="num">{formatBRL(o.amount)}</td>
                      <td>
                        <select aria-label={`${o.name}: é tributável?`} value={kind} onChange={(e) => pick(e.target.value)}>
                          <option value="">Falta revisar</option><option value="all">Tributável</option><option value="none">Não tributável</option><option value="part">Só uma parte</option>
                        </select>
                        {kind === "part" && <> <input inputMode="decimal" size={10} aria-label={`${o.name}: parte tributável em reais`} value={choice} onChange={(e) => edit({ others: { ...draft.others, [o.id]: e.target.value } })} /></>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Fold>
        )}
        <div className="actions"><button className="primary" disabled={busy}>Gravar dados do imposto</button><Unsaved card={TITLE} when={unsaved} /></div>
        {error && <p role="alert">{error}</p>}
        {saved && !unsaved && <p role="status">Dados do imposto gravados.</p>}
      </form>
      <details>
        <summary>O que esta conta não inclui</summary>
        <ul className="card-sub">
          <li>13º, aplicações, venda de ações e de imóveis: são tributados à parte.</li>
          <li>Aluguel e renda do exterior com carnê-leão, pensão alimentícia, doações com incentivo e o imposto mínimo das rendas altas.</li>
          <li>Reposição ao erário: o app desconta da renda, como o contracheque. Confira com o informe de rendimentos, que prevalece.</li>
        </ul>
      </details>
    </section>
    </>
  );
}
