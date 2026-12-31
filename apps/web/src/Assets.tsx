import { type FormEvent, useState } from "react";
import { send, useSave } from "./api";
import { typed } from "./Debts";
import { formatBRL, typedBRL } from "./format";
import type { AssetValue } from "./netWorth";

const day = (iso: string) => iso.split("-").reverse().join("/");

// Carro, imóvel e outros bens: o patrimônio usa o último valor informado até a data.
export function Assets({ values, on, onChange }: { values: AssetValue[]; on: string; onChange: (values: AssetValue[]) => void }) {
  const [draft, setDraft] = useState<{ isNew: boolean; name: string; asOf: string; amount: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null); // nome|data à espera de confirmação
  const { busy, error, setError, save } = useSave();
  const names = [...new Set(values.map((v) => v.name))];
  const store = (value: AssetValue | { name: string; asOf: string; amount: null }) =>
    save(async () => {
      onChange((await send("/assets", value)) as AssetValue[]);
      setDraft(null);
      setRemoving(null);
    });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const amount = /^0+(,0+)?$/.test(draft!.amount.trim()) ? "0" : typed(draft!.amount);
    if (amount === null) return setError("Use um valor como 120.000,00.");
    const same = names.find((n) => n.toLowerCase() === draft!.name.trim().toLowerCase());
    if (draft!.isNew && same) return setError(`"${same}" já está na lista: use Atualizar valor.`);
    void store({ name: draft!.name, asOf: draft!.asOf, amount: typedBRL(amount) });
  };
  const open = (next: typeof draft) => {
    setDraft(next);
    setError(null);
  };
  return (
    <section className="card">
      <h2>O que você tem</h2>
      <p className="card-sub">Carro, imóvel e o que mais contar no patrimônio, pelo valor de mercado que você informar. Vendeu? Atualize para 0,00 na data da venda.</p>
      {names.length === 0 && <p>Nenhum bem cadastrado.</p>}
      {names.length > 0 && (
        <div className="scroll-x">
          <table className="mini">
            <thead><tr><th scope="col">Bem</th><th scope="col">Data</th><th scope="col" className="num">Valor (R$)</th><th scope="col" aria-label="Ações"></th></tr></thead>
            <tbody>
              {names.flatMap((name) => values.filter((v) => v.name === name).reverse().map((v, i) => {
                const key = `${name}|${v.asOf}`;
                return (
                  <tr key={key}>
                    <th scope="row">{i === 0 ? name : ""}</th>
                    <td className={i === 0 ? "" : "muted"}>{day(v.asOf)}</td>
                    <td className={`num${i === 0 ? "" : " muted"}`}>{formatBRL(v.amount)}</td>
                    <td>
                      {removing === key ? (
                        <>
                          Remover?{" "}
                          <button className="link danger" disabled={busy} onClick={() => void store({ name, asOf: v.asOf, amount: null })}>Sim</button>{" "}
                          <button className="link" onClick={() => setRemoving(null)}>Não</button>
                        </>
                      ) : (
                        <>
                          {i === 0 && <><button className="link" aria-label={`Atualizar valor de ${name}`} onClick={() => open({ isNew: false, name, asOf: on, amount: "" })}>Atualizar valor</button>{" "}</>}
                          <button className="link" aria-label={`Remover o valor de ${name} em ${day(v.asOf)}`} onClick={() => setRemoving(key)}>Remover</button>
                        </>
                      )}
                    </td>
                  </tr>
                );
              }))}
            </tbody>
          </table>
        </div>
      )}
      {draft ? (
        <form className="filters wrap" onSubmit={submit}>
          {draft.isNew ? <label>Nome <input autoFocus required maxLength={60} placeholder="ex.: Carro" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label> : <strong>{draft.name}</strong>}
          <label>Data <input type="date" required max={on} value={draft.asOf} onChange={(e) => setDraft({ ...draft, asOf: e.target.value })} /></label>
          <label>Valor (R$) <input autoFocus={!draft.isNew} required inputMode="decimal" size={14} placeholder="ex.: 120.000,00" value={draft.amount} onChange={(e) => setDraft({ ...draft, amount: e.target.value })} /></label>
          <button className="primary" disabled={busy}>Gravar valor</button>
          <button type="button" onClick={() => open(null)}>Cancelar</button>
        </form>
      ) : (
        <div className="actions"><button onClick={() => open({ isNew: true, name: "", asOf: on, amount: "" })}>Novo bem</button></div>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
