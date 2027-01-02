import { type FormEvent, useEffect, useState } from "react";
import { send, useSave } from "./api";
import { reach } from "./connection";
import { Unsaved } from "./Unsaved";

// Nota e anexos de uma compra (todas as parcelas) ou de uma linha do extrato. O texto só é gravado com o botão; o anexo,
// assim que é escolhido. O arquivo abre no programa do sistema.

export interface Note {
  id: number;
  text: string;
  origin: string | null; // a compra que uma fatura tirou do app
  files: { id: number; name: string; size: number }[];
  txns: number[];
  lines: number[];
}
export type NoteTarget = { txnId: number } | { lineId: number };

const MAX_MB = 10;
const ACCEPT = ".pdf,.jpg,.jpeg,.png,.heic,.heif";
const sizeOf = (bytes: number) => (bytes < 1_000_000 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1_000_000).toFixed(1).replace(".", ",")} MB`);
const filesLabel = (n: number) => `${n} ${n === 1 ? "anexo" : "anexos"}`;

async function upload(target: NoteTarget, file: File): Promise<Note[]> {
  if (file.size > MAX_MB * 1024 * 1024) throw new Error(`${file.name}: o anexo pode ter até ${MAX_MB} MB.`);
  const query = new URLSearchParams({ ...Object.fromEntries(Object.entries(target).map(([k, v]) => [k, String(v)])), nome: file.name });
  const r = await reach(`/api/notes/files?${query}`, { method: "POST", headers: { "x-finapp": "1", "content-type": "application/octet-stream" }, body: file });
  const json = (await r.json()) as Note[] | { error: string };
  if (!r.ok) throw new Error(`${file.name}: ${(json as { error: string }).error}`);
  return json as Note[];
}

export interface Notes {
  list: Note[];
  byTxn: ReadonlyMap<number, Note>;
  byLine: ReadonlyMap<number, Note>;
  failed: boolean;
  set: (list: Note[]) => void;
}
export function useNotes(): Notes {
  const [list, set] = useState<Note[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    reach("/api/notes").then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))).then((notes) => set(notes as Note[]), () => setFailed(true));
  }, []);
  const by = (key: "txns" | "lines") => new Map(list.flatMap((n) => n[key].map((id) => [id, n] as const)));
  return { list, byTxn: by("txns"), byLine: by("lines"), failed, set };
}

// O botão da linha: "anotar", ou o começo da nota e quantos anexos há.
export function NoteButton({ note, what, open, onClick }: { note: Note | undefined; what: string; open: boolean; onClick: () => void }) {
  if (!note) return <button className="link keep" aria-expanded={open} aria-label={`Anotar ${what}`} onClick={onClick}>anotar</button>;
  const start = note.text.length > 40 ? `${note.text.slice(0, 40).trimEnd()}…` : note.text;
  const label = [start, note.files.length > 0 && filesLabel(note.files.length)].filter(Boolean).join(" · ");
  return <button className="link keep" title={note.text || undefined} aria-expanded={open} aria-label={`Nota de ${what}: ${label}`} onClick={onClick}>{label}</button>;
}

function Files({ note, onChange }: { note: Note; onChange: (list: Note[]) => void }) {
  const [removing, setRemoving] = useState<number | null>(null);
  const { busy, error, save } = useSave();
  const remove = (id: number) => save(async () => { onChange((await send(`/notes/files/${id}`, undefined, "DELETE")) as Note[]); setRemoving(null); });
  return (
    <>
      <ul className="note-files">
        {note.files.map((f) => (
          <li key={f.id}>
            <button type="button" className="link" disabled={busy} aria-label={`Abrir ${f.name}`} onClick={() => void save(async () => void (await send(`/notes/files/${f.id}/open`)))}>{f.name}</button>
            <span className="muted small"> {sizeOf(f.size)}</span>
            {removing === f.id ? (
              <> Remover este anexo? O arquivo vai para a pasta anexos/removidos.{" "}
                <button type="button" disabled={busy} onClick={() => void remove(f.id)}>Remover</button>{" "}
                <button type="button" autoFocus onClick={() => setRemoving(null)}>Manter</button></>
            ) : <button type="button" className="link keep" aria-label={`Remover ${f.name}`} onClick={() => setRemoving(f.id)}>remover</button>}
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

export function NoteForm({ target, note, what, parts = false, onChange, onSaved, onClose }: {
  target: NoteTarget; note: Note | undefined; what: string; parts?: boolean; onChange: (list: Note[]) => void; onSaved: (before: string) => void; onClose: () => void;
}) {
  const saved = note?.text ?? "";
  const [text, setText] = useState(saved);
  const { busy, error, save } = useSave();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save(async () => {
      onChange((await send("/notes", { ...target, text })) as Note[]);
      onSaved(saved);
    });
  };
  // Um por vez: se um for recusado, os anteriores já estão gravados.
  const attach = (files: File[]) => save(async () => { for (const f of files) onChange(await upload(target, f)); });
  return (
    <form className="split note" aria-label={`Nota de ${what}`} onSubmit={submit} onKeyDown={(e) => e.key === "Escape" && text === saved && onClose()}>
      <label>Nota <textarea autoFocus rows={3} maxLength={2000} placeholder="ex.: garantia até março de 2028" value={text} onChange={(e) => setText(e.target.value)} /></label>
      {note && note.files.length > 0 && <Files note={note} onChange={onChange} />}
      <label>Anexar PDF, JPG, PNG ou HEIC, até {MAX_MB} MB cada{" "}
        <input type="file" multiple accept={ACCEPT} disabled={busy} onChange={(e) => { void attach([...(e.target.files ?? [])]); e.target.value = ""; }} />
      </label>
      {parts && <p className="muted small">Vale para todas as parcelas desta compra.</p>}
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <button className="primary" disabled={busy || text.trim() === saved}>Gravar nota</button>
        <button type="button" onClick={onClose}>{text === saved ? "Fechar" : "Descartar mudanças"}</button>
        <Unsaved card={`Nota de ${what}`} when={text.trim() !== saved} />
      </div>
    </form>
  );
}

// Notas de compras que uma fatura tirou do app. Ficam aqui até o usuário remover.
export function LooseNotes({ notes, onChange }: { notes: Note[]; onChange: (list: Note[]) => void }) {
  const [removing, setRemoving] = useState<number | null>(null);
  const { busy, error, save } = useSave();
  const loose = notes.filter((n) => n.txns.length + n.lines.length === 0);
  if (loose.length === 0) return null;
  return (
    <section className="card">
      <h2>Notas sem compra</h2>
      <p className="card-sub">Uma fatura importada tirou a compra do app. Se ela voltou com outro valor ou nome, anote de novo na compra certa e remova daqui.</p>
      <ul className="queue">
        {loose.map((n) => (
          <li key={n.id}>
            <strong>{n.origin ?? "Compra removida"}</strong>{n.text && `: ${n.text}`}
            <Files note={n} onChange={onChange} />
            {removing === n.id ? (
              <>Remover a nota{n.files.length > 0 && " e os anexos"}?{" "}
                <button disabled={busy} onClick={() => void save(async () => onChange((await send(`/notes/loose/${n.id}`, undefined, "DELETE")) as Note[]))}>Remover</button>{" "}
                <button autoFocus onClick={() => setRemoving(null)}>Manter</button></>
            ) : <button className="link" onClick={() => setRemoving(n.id)}>remover a nota</button>}
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
