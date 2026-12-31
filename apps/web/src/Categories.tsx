import { type FormEvent, useState } from "react";
import { type Category, KIND_LABEL, TAX_LABEL, type TaxUse } from "@finapp/core";
import { Accounts } from "./Accounts";
import { allCategories, groupedOptions, setCategories } from "./categoryList";
import { reach } from "./connection";
import type { View } from "./menu";

// Tela Categorias: criar, renomear, trocar de grupo, esconder e escolher as regras. Nenhuma dessas ações muda um valor.

type Kind = "income" | "expense";
type Draft = { id: string | null; kind: Kind; group: string; name: string; hidden: boolean; fixed: boolean; cuttable: boolean; tax: TaxUse | null };
const KINDS: Kind[] = ["income", "expense"];
const EMPTY: Draft = { id: null, kind: "expense", group: "", name: "", hidden: false, fixed: true, cuttable: true, tax: null };
const taxOptions = (kind: Kind) => Object.entries(TAX_LABEL[kind]) as [TaxUse, string][];

// Em despesa, "fixo" ou "variável" sempre aparece; o resto, só quando há algo a dizer.
const ruleText = (c: Category, kind: Kind) =>
  [
    kind === "expense" && (c.fixed ? "fixo" : "variável"),
    kind === "expense" && !c.cuttable && "sem corte",
    c.tax && `IR: ${taxOptions(kind).find(([k]) => k === c.tax)?.[1].toLowerCase()}`,
  ].filter(Boolean).join(" · ");

export function Categories({ view, onChanged }: { view: View; onChanged: () => void }) {
  const [list, setList] = useState(allCategories);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Draft>) => setDraft((d) => d && { ...d, ...patch });

  function open(next: Draft | null) {
    setDraft(next);
    setError(null);
    setSaved(null);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    setBusy(true);
    setError(null);
    try {
      const r = await reach("/api/categories", {
        method: "POST",
        headers: { "x-finapp": "1", "content-type": "application/json" },
        body: JSON.stringify(draft),
      });
      const body = (await r.json()) as Category[] | { error: string };
      if (!Array.isArray(body)) return setError(body.error);
      setCategories(body);
      setList(body);
      open(null);
      setSaved(`Gravado: ${draft.name.trim()}.`);
      onChanged();
    } catch {
      setError("A categoria não foi gravada. O servidor local está rodando?");
    } finally {
      setBusy(false);
    }
  }

  const form = draft && (
    <form className="filters wrap" onSubmit={(e) => void save(e)}>
      {draft.id === null && (
        <label>
          Tipo{" "}
          <select value={draft.kind} onChange={(e) => set({ kind: e.target.value as Kind, tax: null })}>
            <option value="expense">Despesa</option>
            <option value="income">Receita</option>
          </select>
        </label>
      )}
      <label>Nome <input autoFocus required maxLength={60} value={draft.name} onChange={(e) => set({ name: e.target.value })} /></label>
      <label>Grupo <input required maxLength={60} list="category-groups" value={draft.group} onChange={(e) => set({ group: e.target.value })} /></label>
      <datalist id="category-groups">
        {groupedOptions(list, draft.kind).map(([g]) => <option key={g} value={g} />)}
      </datalist>
      {draft.kind === "expense" && (
        <>
          <label><input type="checkbox" checked={draft.fixed} onChange={(e) => set({ fixed: e.target.checked })} /> Custo fixo</label>
          <label><input type="checkbox" checked={draft.cuttable} onChange={(e) => set({ cuttable: e.target.checked })} /> Aceita sugestão de corte</label>
        </>
      )}
      <label>
        No resumo do IR{" "}
        <select value={draft.tax ?? ""} onChange={(e) => set({ tax: (e.target.value || null) as TaxUse | null })}>
          <option value="">{draft.kind === "income" ? "A confirmar" : "Não entra"}</option>
          {taxOptions(draft.kind).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </label>
      {draft.id !== null && (
        <label><input type="checkbox" checked={draft.hidden} onChange={(e) => set({ hidden: e.target.checked })} /> Esconder das listas</label>
      )}
      <div className="actions">
        <button className="primary" disabled={busy}>Gravar</button>
        <button type="button" onClick={() => open(null)}>Cancelar</button>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );

  return (
    <>
    <div hidden={view !== "contas"}><Accounts onChanged={onChanged} /></div>
    <section className="card" hidden={view !== "categorias"}>
      <h2>Lista de categorias</h2>
      <p className="card-sub">
        Mudar o nome ou o grupo vale para todos os anos e não altera nenhum valor. Uma categoria escondida sai das listas de escolha, mas o que já
        foi lançado nela continua nos totais.
      </p>
      <p className="card-sub">
        Custo fixo entra na Liberdade financeira e nas metas. Sugestão de corte vale para Metas e cortes. O uso no IR escolhe onde a categoria aparece no
        resumo para o Imposto de Renda.
      </p>
      {draft?.id === null ? form : <div className="actions"><button onClick={() => open(EMPTY)}>Nova categoria</button></div>}
      <p aria-live="polite">{saved}</p>
      {KINDS.map((kind) => (
        <div key={kind}>
          <h3 className="row-title">{KIND_LABEL[kind]}</h3>
          <div className="scroll-x">
            <table className="mini">
              <thead><tr><th scope="col">Grupo</th><th scope="col">Categoria</th><th scope="col">Regras</th><th scope="col" aria-label="Ação"></th></tr></thead>
              <tbody>
                {[...new Set(list.filter((c) => c.kind === kind).map((c) => c.group))].flatMap((g) => list.filter((c) => c.kind === kind && c.group === g)).map((c) =>
                  draft?.id === c.id ? <tr key={c.id}><td colSpan={4}>{form}</td></tr> : (
                    <tr key={c.id}>
                      <td className="muted">{c.group}</td>
                      <th scope="row">{c.name}{c.hidden && <span className="muted"> (escondida)</span>}</th>
                      <td className="muted">{ruleText(c, kind)}</td>
                      <td>
                        <button className="link" aria-label={`Editar ${c.name}`} onClick={() => open({ id: c.id, kind, group: c.group, name: c.name, hidden: c.hidden === true, fixed: c.fixed, cuttable: c.cuttable, tax: c.tax })}>
                          Editar
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </section>
    </>
  );
}
