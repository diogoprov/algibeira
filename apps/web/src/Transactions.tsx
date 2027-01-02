import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Decimal } from "decimal.js";
import { MONTH_ABBR, type SpreadKind } from "@finapp/core";
import { LoadError, reach } from "./connection";
import { CategoryPicker, type Groups } from "./CategoryPicker";
import { Empty, type Go } from "./Empty";
import { allCategories, categoryById, categoryGroups, groupedOptions } from "./categoryList";
import { send, useSave } from "./api";
import { applyTag, type TagChoice, TagForm, type TagName, withTag } from "./TagForm";
import { LooseNotes, NoteButton, NoteForm, type Notes, UnsavedNotes, useNotes } from "./Notes";
import { SpreadForm } from "./SpreadForm";
import { SPREAD_LABEL, type StoredSpread } from "./spreads";
import { brl, inCurrency, typedBRL } from "./format";
import { byDay, byName, cashMonths, type Filter, filterTransactions, formatDate, isRefund, longDate, NO_FILTER, remainder, reviewReason, shares, totalBRL, type Txn } from "./transactionList";

// Tela Lançamentos: compras do cartão e Pix por dia, com busca, filtros e correção de categoria. A fila
// de revisão junta os de mesmo nome. A correção é gravada na hora e dá para desfazer; a categoria da
// fonte continua guardada no banco. Compra mista pode ser dividida entre categorias; o valor da fatura não muda.

const monthLabel = (m: string) => `${MONTH_ABBR[Number(m.slice(5)) - 1]}/${m.slice(0, 4)}`;

export function Transactions({ onChanged, review, onGo }: { onChanged: () => void; review: boolean; onGo: Go }) {
  const [list, setList] = useState<Txn[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tags, setTags] = useState<TagName[]>([]);
  const [spreads, setSpreads] = useState<ReadonlyMap<number, SpreadKind>>(new Map()); // por compra
  // Marcar várias: começa com todas as da lista filtrada, menos as que o usuário tirar.
  const [picking, setPicking] = useState(false);
  const [skipped, setSkipped] = useState<ReadonlySet<number>>(new Set());
  // O último gravado, como estava antes, para desfazer. `more` é um passo opcional, como marcar as outras parcelas.
  const [last, setLast] = useState<{ text: string; undo: () => void; more?: { label: string; run: () => void } } | null>(null);
  const notes = useNotes();
  const { busy, error, save: run } = useSave();
  const [filter, setFilter] = useState<Filter>({ ...NO_FILTER, onlyReview: review });
  const set = (patch: Partial<Filter>) => setFilter((f) => ({ ...f, ...patch }));

  useEffect(() => {
    const read = (path: string) => reach(path).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))));
    Promise.all([read("/api/transactions"), read("/api/tags"), read("/api/spreads")])
      .then(([txns, names, spread]) => { setSpreads(new Map((spread as StoredSpread[]).flatMap((s) => (s.txnId === null ? [] : [[s.txnId, s.kind] as const])))); setTags(names as TagName[]); setList(txns as Txn[]); })
      .catch(() => setFailed(true));
  }, []);

  const replace = (txns: Txn[]) => setList((prev) => prev && prev.map((x) => txns.find((t) => t.id === x.id) ?? x));
  const save: Save = (txns, categoryId) =>
    void run(async () => {
      setLast(null);
      await send("/transactions/category", { ids: txns.map((t) => t.id), categoryId });
      replace(txns.map((t) => ({ ...t, categoryId, reviewed: true })));
      const what = txns.length === 1 ? txns[0]!.description : `${txns.length} lançamentos de ${txns[0]!.description}`;
      setLast({ text: `Gravado: ${what} em ${categoryById(categoryId)?.name}.`, undo: () => undo(txns) });
      onChanged();
    });
  // Quem é gravado junto vem da fila, então todos estavam no mesmo estado.
  const undo = (before: Txn[]) =>
    void run(async () => {
      await send("/transactions/category", { ids: before.map((t) => t.id), categoryId: before[0]!.reviewed ? before[0]!.categoryId : null });
      replace(before);
      setLast(null);
      onChanged();
    });

  const split: Split = (t, parts, onDone) =>
    void run(async () => {
      setLast(null);
      const saved = (await send("/transactions/parts", { id: t.id, parts })) as Txn["parts"];
      replace([{ ...t, parts: saved }]);
      const before = shares(t).slice(1).map((p) => ({ categoryId: p.categoryId, amount: typedBRL(new Decimal(p.amount).abs()) }));
      setLast({
        text: saved.length === 0 ? `${t.description} voltou a ficar inteiro em ${categoryById(t.categoryId)?.name}.` : `Dividido: ${t.description} em ${saved.length + 1} categorias.`,
        undo: () => split({ ...t, parts: saved }, before, () => setLast(null)),
      });
      onDone();
      onChanged();
    });

  // `before` guarda como estava tudo o que esta escolha mudou, inclusive no passo das outras parcelas.
  const mark = (txns: readonly Txn[], choice: TagChoice, onDone: () => void, before: Mark[] = []) =>
    void run(() => applyTag(choice, async (tag) => {
      if (before.length === 0) setLast(null); // se as outras parcelas falharem, o primeiro passo ainda se desfaz
      const marks = txns.map((t): Mark => ({ id: t.id, tagId: tag?.id ?? null }));
      const { others } = (await send("/transactions/tag", { marks })) as { others: number[] };
      setTags((prev) => withTag(prev, tag));
      apply(marks);
      const all = [...before, ...txns.map((t): Mark => ({ id: t.id, tagId: t.tagId }))];
      const what = txns.length === 1 ? txns[0]!.description : `${txns.length} lançamentos`;
      const rest = others.length === 1 ? "a outra parcela" : `as outras ${others.length} parcelas`;
      setLast({
        text: tag === null ? `Sem marcador: ${what}.${others.length > 0 ? ` Ainda ${others.length === 1 ? "tem" : "têm"}: ${rest}.` : ""}` : `Marcado: ${what} em ${tag.name}.${others.length > 0 ? ` Falta${others.length === 1 ? "" : "m"} ${rest}.` : ""}`,
        undo: () => void run(async () => {
          await send("/transactions/tag", { marks: all });
          apply(all);
          setLast(null);
        }),
        ...(others.length > 0 && { more: { label: tag === null ? `Tirar d${rest}` : `Marcar ${rest}`, run: () => mark(list!.filter((t) => others.includes(t.id)), tag, () => undefined, all) } }),
      });
      onDone();
    }));
  const apply = (marks: Mark[]) => setList((prev) => prev && prev.map((t) => { const m = marks.find((x) => x.id === t.id); return m ? { ...t, tagId: m.tagId } : t; }));
  const tagging: Tagging = { tags, mark };
  const dilute = (t: Txn, kind: SpreadKind | null, onDone: () => void) =>
    void run(async () => {
      const before = spreads.get(t.id) ?? null;
      setLast(null);
      await send("/spreads", { txnId: t.id, kind });
      setSpreads((prev) => { const next = new Map(prev); if (kind === null) next.delete(t.id); else next.set(t.id, kind); return next; });
      setLast({ text: kind === null ? `${t.description} voltou a contar inteiro nas médias.` : `${t.description}: ${SPREAD_LABEL[kind]}.`, undo: () => spreading.dilute(t, before, () => setLast(null)) });
      onDone();
      onChanged();
    });
  const spreading: Spreading = { spreads, dilute };
  const noting: Noting = {
    notes,
    saved: (t, before) => setLast({
      text: `Nota gravada: ${t.description}.`,
      undo: () => void run(async () => { notes.set((await send("/notes", { txnId: t.id, text: before })) as Notes["list"]); setLast(null); }),
    }),
  };

  const shown = useMemo(() => (list ? filterTransactions(list, filter, notes.byTxn) : []), [list, filter, notes.list]);
  if (!list) return failed ? <LoadError>Não consegui ler os lançamentos.</LoadError> : <p className="muted">Lendo…</p>;
  if (list.length === 0) {
    return (
      <Empty title="Nenhum lançamento ainda" actions={[["Importar fatura", () => onGo("importar")]]}>
        Aqui ficam as compras do cartão, uma a uma, com a categoria de cada uma. Traga uma fatura da XP, do Itaú ou do Inter.
      </Empty>
    );
  }

  const { total, foreign } = totalBRL(shown, filter.categoryId);
  const selected = picking ? shown.filter((t) => !skipped.has(t.id)) : [];
  const replaced = selected.filter((t) => t.tagId !== null).length;
  const stopPicking = () => { setPicking(false); setSkipped(new Set()); };
  const filtered = JSON.stringify({ ...filter, onlyReview: false }) !== JSON.stringify(NO_FILTER);

  return (
    <>
      <nav aria-label="Lista" className="tabs">
        <button aria-pressed={!filter.onlyReview} onClick={() => set({ onlyReview: false })}>
          Todos ({list.length})
        </button>
        <button aria-pressed={filter.onlyReview} onClick={() => { stopPicking(); set({ onlyReview: true }); }}>
          Para revisar ({list.filter((t) => reviewReason(t) !== null).length})
        </button>
      </nav>
      <div className="filters wrap">
        <input
          type="search"
          aria-label="Buscar"
          placeholder="Buscar nome, categoria, nota"
          value={filter.search}
          onChange={(e) => set({ search: e.target.value })}
        />
        <label>
          Sai da conta em{" "}
          <select value={filter.month} onChange={(e) => set({ month: e.target.value })}>
            <option value="">todos os meses</option>
            {cashMonths(list).map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
            <option value="none">sem fatura</option>
          </select>
        </label>
        <label>Comprado de <input type="date" value={filter.from} max={filter.to || undefined} onChange={(e) => set({ from: e.target.value })} /></label>
        <label>até <input type="date" aria-label="Comprado até" value={filter.to} min={filter.from || undefined} onChange={(e) => set({ to: e.target.value })} /></label>
        <label>
          Conta{" "}
          <select value={filter.account} onChange={(e) => set({ account: e.target.value })}>
            <option value="">todas</option>
            {[...new Set(list.map((t) => t.account))].sort().map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
        <CategoryPicker
          label="Categoria" blank="todas" value={filter.categoryId} onChange={(categoryId) => set({ categoryId })}
          groups={() => (["expense", "income"] as const).flatMap((kind) => groupedOptions(allCategories().map((c) => ({ ...c, hidden: false })), kind))}
        />
        <label><input type="checkbox" checked={filter.withFile} onChange={(e) => set({ withFile: e.target.checked })} /> Com anexo</label>
        {filtered && <button onClick={() => setFilter({ ...NO_FILTER, onlyReview: filter.onlyReview })}>Limpar filtros</button>}
        {!filter.onlyReview && !picking && shown.length > 0 && <button onClick={() => setPicking(true)}>Marcar várias</button>}
      </div>

      <p className="list-summary" aria-live="polite">
        <strong>{shown.length}</strong> {shown.length === 1 ? "lançamento" : "lançamentos"} · <strong>{brl(total)}</strong>
        {foreign > 0 && <span className="muted"> (sem contar {foreign} em dólar)</span>}
      </p>

      {notes.failed && <LoadError>Não consegui ler as notas.</LoadError>}
      <UnsavedNotes notes={notes} />
      <LooseNotes notes={notes.list} onChange={notes.set} />
      {picking && (
        <section className="card" aria-label="Marcar várias">
          <p><strong>{selected.length} de {shown.length} selecionadas.</strong> Use os filtros para achar as compras e tire a seleção do que não entra.</p>
          {replaced > 0 && <p>{replaced === 1 ? "1 já tem marcador e vai trocar" : `${replaced} já têm marcador e vão trocar`} pelo que você escolher.</p>}
          <TagForm tags={tags} current={null} what="várias compras" action={`Marcar ${selected.length === 1 ? "a selecionada" : `as ${selected.length}`}`} busy={busy || selected.length === 0} onApply={(choice) => mark(selected, choice, stopPicking)} onClose={stopPicking} />
        </section>
      )}

      {shown.length === 0 ? (
        <p className="muted">{filter.onlyReview && !filtered ? "Nada para revisar." : "Nenhum lançamento com esses filtros."}</p>
      ) : (
        filter.onlyReview ? <Queue list={shown} save={save} split={split} tagging={tagging} spreading={spreading} noting={noting} busy={busy} /> : <Days key={JSON.stringify(filter)} list={shown} categoryId={filter.categoryId} save={save} split={split} tagging={tagging} spreading={spreading} noting={noting} busy={busy} pick={picking ? { skipped, toggle: (id) => setSkipped((prev) => { const next = new Set(prev); if (!next.delete(id)) next.add(id); return next; }) } : undefined} />
      )}
      {/* Preso embaixo da janela: quem rolou a lista também vê, e pode desfazer. */}
      {(error || last) && (
        <div className="toast" role={error ? "alert" : "status"}>
          {error ?? last!.text}
          {last?.more && <button className="link" disabled={busy} onClick={last.more.run}>{last.more.label}</button>}
          {last && <button className="link" disabled={busy} onClick={() => last.undo()}>Desfazer</button>}
        </div>
      )}
      <footer>Valor negativo = estorno ou desconto: numa categoria de despesa, abate o gasto; numa de receita, soma na renda. O mês do Início e da Planilha é o da saída da conta, não o da compra.</footer>
    </>
  );
}

// Estorno pode ir para uma receita; compra, só para uma despesa.
const optionsFor = (txns: Txn[], keep?: string): Groups => [...(txns.every(isRefund) ? categoryGroups("income", keep) : []), ...categoryGroups("expense", keep)];

type Save = (txns: Txn[], categoryId: string) => void;
type Split = (t: Txn, parts: { categoryId: string; amount: string }[], onDone: () => void) => void;
interface Mark { id: number; tagId: number | null }
interface Tagging { tags: TagName[]; mark: (txns: readonly Txn[], choice: TagChoice, onDone: () => void) => void }
interface Spreading { spreads: ReadonlyMap<number, SpreadKind>; dilute: (t: Txn, kind: SpreadKind | null, onDone: () => void) => void }
interface Noting { notes: Notes; saved: (t: Txn, before: string) => void }
interface Saving { save: Save; split: Split; tagging: Tagging; spreading: Spreading; noting: Noting; busy: boolean; pick?: Picking | undefined }
interface Picking { skipped: ReadonlySet<number>; toggle: (id: number) => void } // só ao marcar várias

function Total({ txns, categoryId }: { txns: Txn[]; categoryId?: string }) {
  const { total, foreign } = totalBRL(txns, categoryId);
  return <span className="num">{foreign < txns.length && `${brl(total)}`}{foreign > 0 && ` (${foreign} em dólar)`}</span>;
}

// Os dias mais recentes primeiro; o resto sob pedido, porque centenas de linhas deixam a busca lenta.
const DAYS = 30;
function Days({ list, ...rest }: { list: Txn[]; categoryId: string } & Saving) {
  const [count, setCount] = useState(DAYS);
  const days = byDay(list);
  const limit = rest.pick ? days.length : count; // ninguém marca o que não está vendo
  return (
    <>
      {days.slice(0, limit).map((d) => <Day key={d.date} {...d} {...rest} />)}
      {days.length > limit && (
        <div className="actions">
          <button onClick={() => setCount(count + DAYS)}>Mostrar mais dias</button>
          <span className="muted small">{count} de {days.length} dias na tela. A busca e o total contam todos.</span>
        </div>
      )}
    </>
  );
}

function Day({ date, txns, categoryId, ...saving }: { date: string; txns: Txn[]; categoryId: string } & Saving) {
  return (
    <section className="card day">
      <h2><span>{longDate(date)}</span>{txns.length > 1 && <Total txns={txns} categoryId={categoryId} />}</h2>
      <ul>{txns.map((t) => <Row key={t.id} t={t} {...saving} />)}</ul>
    </section>
  );
}

// Primeiro o que dá para resolver aqui: a categoria. Sem fatura, só a importação resolve.
function Queue({ list, save, split, tagging, spreading, noting, busy }: { list: Txn[] } & Saving) {
  const groups = byName(list.filter((t) => reviewReason(t) === "category"));
  const single = groups.filter((g) => g.txns.length === 1).flatMap((g) => g.txns);
  const noInvoice = list.filter((t) => reviewReason(t) === "invoice");
  const rows = (txns: Txn[], keep: boolean) => <ul>{txns.map((t) => <Row key={t.id} t={t} save={save} split={split} tagging={tagging} spreading={spreading} noting={noting} busy={busy} dated keep={keep} />)}</ul>;
  return (
    <>
      {groups.length > 0 && <p className="muted small">Estes estão em “Outros”. Escolha a categoria certa ou mantenha em Outros: nos dois casos, saem da fila.</p>}
      {groups.filter((g) => g.txns.length > 1).map((g) => (
        <section className="card day" key={g.name}>
          <h2><span>{g.name} · {g.txns.length} lançamentos</span><Total txns={g.txns} /></h2>
          <Together txns={g.txns} save={save} busy={busy} />
          <details>
            <summary>Decidir um por um</summary>
            {rows(g.txns, true)}
          </details>
        </section>
      ))}
      {single.length > 0 && <section className="card day"><h2>Aparecem uma vez só</h2>{rows(single, true)}</section>}
      {noInvoice.length > 0 && (
        <section className="card day">
          <h2>Sem fatura conhecida</h2>
          <p className="card-sub">Ficam fora do Início e da Planilha até uma importação trazer o vencimento.</p>
          {rows(noInvoice, false)}
        </section>
      )}
    </>
  );
}

// Uma escolha para todos os de mesmo nome. Tem botão, para não mudar dezenas com um clique na lista.
function Together({ txns, save, busy }: { txns: Txn[] } & Pick<Saving, "save" | "busy">) {
  const [categoryId, setCategoryId] = useState("");
  return (
    <div className="actions together">
      <CategoryPicker name={`Categoria para todos: ${txns[0]!.description}`} value={categoryId} groups={() => optionsFor(txns)} onChange={setCategoryId} />
      <button className="primary" disabled={busy || categoryId === ""} onClick={() => save(txns, categoryId)}>Aplicar aos {txns.length}</button>
      <button disabled={busy} onClick={() => save(txns, txns[0]!.categoryId)}>Manter todos em Outros</button>
    </div>
  );
}

// Abaixo disto, 1/12 quase não muda a média, e o botão só encheria a lista.
const SPREAD_FROM = 500;

function Row({ t, save, split, tagging, spreading, noting, busy, pick, dated = false, keep = false }: { t: Txn; dated?: boolean; keep?: boolean } & Saving) {
  const [splitting, setSplitting] = useState(false);
  const [marking, setMarking] = useState(false);
  const [diluting, setDiluting] = useState(false);
  const [writing, setWriting] = useState(false);
  const spread = spreading.spreads.get(t.id) ?? null;
  const large = t.installment === null && t.cashDate !== null && t.currency === "BRL" && new Decimal(t.amount).gte(SPREAD_FROM);
  const tag = tagging.tags.find((x) => x.id === t.tagId);
  const symbol = t.currency === "USD" ? "US$" : "R$";
  const details = [
    dated && formatDate(t.date),
    t.installment && `parcela ${t.installment.n} de ${t.installment.of}`,
    t.account,
    t.cashDate === null ? "sem fatura" : `sai da conta em ${formatDate(t.cashDate)}`,
  ];
  return (
    <li className="txn">
      <span className="txn-text">
        {pick ? (
          <label className="txn-name"><input type="checkbox" checked={!pick.skipped.has(t.id)} onChange={() => pick.toggle(t.id)} /> {t.description}</label>
        ) : <span className="txn-name">{t.description}</span>}
        <span className="txn-details">
          {details.filter(Boolean).join(" · ")}
          {tag && <> · <span className="tag">{tag.name}</span></>}
          {!pick && <button className="link keep" disabled={busy} aria-expanded={marking} aria-label={`${tag ? "Mudar o marcador de" : "Marcar"} ${t.description}`} onClick={() => setMarking(!marking)}>{tag ? "mudar" : "marcar"}</button>}
          {!pick && (large || spread) && <button className="link keep" disabled={busy} aria-expanded={diluting} aria-label={spread ? `${t.description}: ${SPREAD_LABEL[spread]}. Mudar` : `Diluir ${t.description}`} onClick={() => setDiluting(!diluting)}>{spread ? SPREAD_LABEL[spread] : "diluir"}</button>}
          {!pick && <NoteButton notes={noting.notes} target={{ txnId: t.id }} what={t.description} open={writing} onClick={() => setWriting(!writing)} />}
        </span>
        {t.parts.length > 0 && <span className="txn-details">Dividido: {shares(t).map((s) => `${categoryById(s.categoryId)?.name ?? s.categoryId} ${inCurrency(symbol, s.amount)}`).join(" + ")}</span>}
      </span>
      <span className="txn-category">
        <CategoryPicker name={`Categoria de ${t.description}`} disabled={busy} value={t.categoryId} groups={() => optionsFor([t], t.categoryId)} onChange={(categoryId) => save([t], categoryId)} />
        {keep && <button className="link" disabled={busy} onClick={() => save([t], t.categoryId)}>manter</button>}
        {/* Sem fatura, o valor ainda pode mudar. */}
        {t.cashDate !== null && <button className="link" disabled={busy} aria-expanded={splitting} aria-label={`Dividir ${t.description}`} onClick={() => setSplitting(!splitting)}>dividir</button>}
      </span>
      <span className="txn-value">{inCurrency(symbol, t.amount)}</span>
      {marking && <TagForm tags={tagging.tags} current={t.tagId} what={t.description} busy={busy} onApply={(choice) => tagging.mark([t], choice, () => setMarking(false))} onClose={() => setMarking(false)} />}
      {diluting && <SpreadForm what={t.description} amount={t.amount} current={spread} busy={busy} onApply={(kind) => spreading.dilute(t, kind, () => setDiluting(false))} onClose={() => setDiluting(false)} />}
      {writing && <NoteForm notes={noting.notes} target={{ txnId: t.id }} what={t.description} parts={t.installment !== null} onSaved={(before) => { noting.saved(t, before); setWriting(false); }} onClose={() => setWriting(false)} />}
      {splitting && <SplitForm t={t} symbol={symbol} split={split} busy={busy} onClose={() => setSplitting(false)} />}
    </li>
  );
}

// O usuário digita só o que sai para outra categoria; o resto é a diferença, então a soma sempre fecha.
function SplitForm({ t, symbol, split, busy, onClose }: { t: Txn; symbol: string; split: Split; busy: boolean; onClose: () => void }) {
  const [parts, setParts] = useState(
    t.parts.length > 0 ? t.parts.map((p) => ({ categoryId: p.categoryId, amount: typedBRL(new Decimal(p.amount).abs()) })) : [{ categoryId: "", amount: "" }],
  );
  const change = (i: number, patch: Partial<(typeof parts)[number]>) => setParts(parts.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const rest = remainder(t, parts.map((p) => p.amount));
  const typed = parts.every((p) => p.amount !== "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    split(t, parts, onClose);
  };
  return (
    <form className="split filters wrap" onSubmit={submit} onKeyDown={(e) => e.key === "Escape" && onClose()} aria-label={`Dividir ${t.description}`}>
      {parts.map((p, i) => (
        <span className="split-part" key={i}>
          <CategoryPicker required name={`Categoria da parte ${i + 1}`} value={p.categoryId} groups={() => optionsFor([t], p.categoryId)} onChange={(categoryId) => change(i, { categoryId })} />
          <label>{symbol} <input required aria-label={`Valor da parte ${i + 1}`} inputMode="decimal" size={10} placeholder="ex.: 12,34" value={p.amount} onChange={(e) => change(i, { amount: e.target.value.trim() })} /></label>
          {parts.length > 1 && <button type="button" onClick={() => setParts(parts.filter((_, j) => j !== i))}>tirar</button>}
        </span>
      ))}
      <button type="button" onClick={() => setParts([...parts, { categoryId: "", amount: "" }])}>mais uma parte</button>
      <span className="split-rest" role="status">
        {rest !== null
          ? `Ficam ${inCurrency(symbol, rest)} em ${categoryById(t.categoryId)?.name}.`
          : typed
            ? `Use valores como 1.234,00 que somem menos de ${inCurrency(symbol, new Decimal(t.amount).abs())}.`
            : `Digite só o que sai de ${categoryById(t.categoryId)?.name}; o resto fica lá.`}
      </span>
      <button className="primary" disabled={busy || rest === null}>Gravar divisão</button>
      {t.parts.length > 0 && <button type="button" disabled={busy} onClick={() => split(t, [], onClose)}>Juntar de novo</button>}
      <button type="button" onClick={onClose}>Cancelar</button>
    </form>
  );
}
