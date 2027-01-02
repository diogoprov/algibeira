import { type FormEvent, useEffect, useState } from "react";
import type { Currency } from "@finapp/core";
import { send, useSave } from "./api";
import { categoryById } from "./categoryList";
import { LoadError, reach } from "./connection";
import { Empty, type Go } from "./Empty";
import { Fold } from "./Fold";
import { inCurrency } from "./format";
import { formatDate } from "./transactionList";

// Tela Marcadores: quanto cada viagem, festa ou reforma custou, somando categorias. Nada aqui muda o orçamento.

interface Tag {
  id: number;
  name: string;
  from: string | null;
  to: string | null;
  totals: { currency: Currency; spent: string; returned: string; net: string; categories: { categoryId: string | null; amount: string }[] }[];
  entries: { source: "txn" | "line"; id: number; date: string; account: string; description: string; amount: string; currency: Currency }[];
}
const symbol = (c: Currency) => (c === "USD" ? "US$" : "R$");
const many = (n: number) => `${n} ${n === 1 ? "lançamento" : "lançamentos"}`;

export function Tags({ onGo }: { onGo: Go }) {
  const [tags, setTags] = useState<Tag[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () =>
    reach("/api/tags")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setTags)
      .catch(() => setFailed(true));
  useEffect(() => void load(), []);

  if (!tags) return failed ? <LoadError>Não consegui ler os marcadores.</LoadError> : <p className="muted">Lendo…</p>;
  if (tags.length === 0) {
    return (
      <Empty title="Nenhum marcador ainda" actions={[["Ir a Lançamentos", () => onGo("lancamentos")]]}>
        Um marcador junta compras de várias categorias, como as de uma viagem, e mostra quanto ela custou. Em Lançamentos, clique em “marcar” numa compra
        ou em “Marcar várias”.
      </Empty>
    );
  }
  return (
    <>
      <p className="card-sub">O marcador só soma: não muda categoria, orçamento, média nem projeção. Cada lançamento tem no máximo um.</p>
      {tags.map((t) => <TagCard key={t.id} tag={t} onChanged={load} />)}
    </>
  );
}

function TagCard({ tag, onChanged }: { tag: Tag; onChanged: () => Promise<void> }) {
  const [step, setStep] = useState<"rename" | "delete" | null>(null);
  const [name, setName] = useState(tag.name);
  const { busy, error, save } = useSave();
  const done = async () => {
    await onChanged();
    setStep(null);
  };
  const rename = (e: FormEvent) => {
    e.preventDefault();
    void save(async () => {
      await send("/tags", { id: tag.id, name });
      await done();
    });
  };
  const n = tag.entries.length;
  return (
    <section className="card">
      <h2>{tag.name}</h2>
      <p className="card-sub">{n === 0 ? "Nenhum lançamento com este marcador." : `${many(n)}, de ${formatDate(tag.from!)} a ${formatDate(tag.to!)}`}</p>
      {tag.totals.map((t) => {
        const money = (v: string) => inCurrency(symbol(t.currency), v);
        return (
          <div key={t.currency}>
            <p>
              Total: <strong>{money(t.net)}</strong>
              {t.returned !== "0.00" && <span className="muted"> · gasto {money(t.spent)}, devolvido {money(t.returned)}</span>}
            </p>
            <table className="mini">
              <thead><tr><th scope="col">Categoria</th><th scope="col" className="num">Total</th></tr></thead>
              <tbody>
                {t.categories.map((c) => (
                  <tr key={c.categoryId}><th scope="row">{c.categoryId === null ? "Sem categoria" : (categoryById(c.categoryId)?.name ?? c.categoryId)}</th><td className="num">{money(c.amount)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
      {n > 0 && (
        <Fold title="Lançamentos" hint={String(n)}>
          <div className="scroll-x">
            <table className="mini">
              <thead><tr><th scope="col">Data</th><th scope="col">Descrição</th><th scope="col">Conta</th><th scope="col" className="num">Valor</th></tr></thead>
              <tbody>
                {tag.entries.map((e) => (
                  <tr key={`${e.source}${e.id}`}><td>{formatDate(e.date)}</td><td>{e.description}</td><td className="muted">{e.account}</td><td className="num">{inCurrency(symbol(e.currency), e.amount)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </Fold>
      )}
      {step === "rename" ? (
        <form className="filters wrap" aria-label={`Renomear ${tag.name}`} onSubmit={rename}>
          <label>Nome <input autoFocus required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <button className="primary" disabled={busy}>Gravar nome</button>
          <button type="button" onClick={() => setStep(null)}>Cancelar</button>
        </form>
      ) : step === "delete" ? (
        <div className="actions">
          <span className="ask">Apagar o marcador {tag.name}? {n > 0 && `${many(n)} ${n === 1 ? "fica" : "ficam"} no app, sem ele. `}Não dá para desfazer.</span>
          <button className="danger" disabled={busy} onClick={() => void save(async () => { await send(`/tags/${tag.id}`, undefined, "DELETE"); await done(); })}>Apagar marcador</button>
          <button onClick={() => setStep(null)}>Cancelar</button>
        </div>
      ) : (
        <div className="actions">
          <button aria-label={`Renomear o marcador ${tag.name}`} onClick={() => { setName(tag.name); setStep("rename"); }}>Renomear</button>
          <button aria-label={`Apagar o marcador ${tag.name}`} onClick={() => setStep("delete")}>Apagar</button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
