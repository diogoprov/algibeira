import { type FormEvent, useEffect, useRef, useState } from "react";
import { Decimal } from "decimal.js";
import { type BudgetCell, formatBRL, today } from "@finapp/core";
import { send, useSave } from "./api";
import { allCategories } from "./categoryList";
import { typed } from "./Debts";
import { Fold } from "./Fold";
import { fixedGroups, goalLabel, type SpendingGoal, typicalMonth } from "./goals";
import { Unsaved } from "./Unsaved";
import { read } from "./WealthCards";

// Metas mensais de custos fixos: do total e de cada grupo. Campo vazio = sem meta.
// `open`: veio do botão do Início; abre e rola até aqui.
export function GoalsForm({ cells, open }: { cells: BudgetCell[]; open: boolean }) {
  const [values, setValues] = useState<Record<string, string> | null>(null);
  const [edited, setEdited] = useState(false);
  const [saved, setSaved] = useState(false);
  const { busy, error, setError, save } = useSave();
  const show = (goals: SpendingGoal[]) => {
    setEdited(false);
    setValues(Object.fromEntries(goals.map((g) => [g.target, formatBRL(g.amount)])));
  };
  useEffect(() => {
    read<SpendingGoal[]>("/goals").then(show, () => setError("Não consegui ler as metas."));
  }, []);
  const box = useRef<HTMLDetailsElement>(null);
  const ready = values !== null;
  useEffect(() => {
    if (ready && open) box.current?.scrollIntoView();
  }, [ready, open]);
  if (!values) return error ? <p role="alert">{error}</p> : null;
  const targets = ["", ...fixedGroups(allCategories())];
  const count = targets.filter((t) => (values[t] ?? "").trim() !== "").length;
  const change = (target: string, text: string) => {
    setSaved(false);
    setEdited(true);
    setValues({ ...values, [target]: text });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    const filled = targets.filter((t) => (values[t] ?? "").trim() !== "");
    const wrong = filled.find((t) => !typed(values[t]!));
    if (wrong !== undefined) return setError(`${goalLabel(wrong)}: use um valor como 1.234,00, ou deixe vazio.`);
    void save(async () => {
      show((await send("/goals", { goals: filled.map((target) => ({ target, amount: new Decimal(typed(values[target]!)!).toFixed(2) })) })) as SpendingGoal[]);
      setSaved(true);
    });
  };
  return (
    <Fold card title="Metas de custos fixos" hint={count === 0 ? "nenhuma" : count === 1 ? "1 meta" : `${count} metas`} open={open} ref={box}>
      <p className="card-sub">
        Quanto você quer gastar, no máximo, por mês. O Início avisa quando um mês passar da meta. Deixe vazio o que não quiser acompanhar. Só contam as
        categorias marcadas como custo fixo em Ajustes.
      </p>
      <form onSubmit={submit}>
        <div className="scroll-x">
          <table className="mini goals">
            <thead><tr><th scope="col">Custos fixos</th><th scope="col" className="num">Mês típico</th><th scope="col">Meta por mês (R$)</th></tr></thead>
            <tbody>
              {targets.map((t) => {
                const typical = typicalMonth(cells, allCategories(), t, today().slice(0, 7));
                return (
                  <tr key={t} className={t === "" ? "total" : undefined}>
                    <th scope="row">{goalLabel(t)}</th>
                    <td className="num">{typical === null ? "—" : formatBRL(typical)}</td>
                    <td><input aria-label={`Meta: ${goalLabel(t)}`} inputMode="decimal" size={10} value={values[t] ?? ""} onChange={(e) => change(t, e.target.value)} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="card-sub">Mês típico = metade dos últimos meses fechados (até 12) ficou abaixo deste valor.</p>
        {error && <p role="alert">{error}</p>}
        {saved && <p role="status">Metas gravadas.</p>}
        <div className="actions"><button className="primary" disabled={busy}>Gravar metas</button><Unsaved card="Metas de custos fixos" when={edited} /></div>
      </form>
    </Fold>
  );
}
