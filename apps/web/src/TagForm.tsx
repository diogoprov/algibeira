import { type FormEvent, useState } from "react";
import { send } from "./api";

export interface TagName { id: number; name: string }
// Um marcador que existe, o nome de um novo, ou null para tirar.
export type TagChoice = TagName | string | null;

// Cria o marcador, se for novo, e marca. Se a marcação for recusada, o novo não fica sobrando.
export async function applyTag(choice: TagChoice, mark: (tag: TagName | null) => Promise<void>): Promise<void> {
  if (typeof choice !== "string") return mark(choice);
  const tag = (await send("/tags", { id: null, name: choice })) as TagName;
  try {
    await mark(tag);
  } catch (e) {
    await send(`/tags/${tag.id}`, undefined, "DELETE");
    throw e;
  }
}
export const withTag = (tags: TagName[], tag: TagName | null): TagName[] => (tag === null || tags.some((t) => t.id === tag.id) ? tags : [...tags, tag].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")));

const NEW = "new";

// Escolhe um marcador ou cria um na hora. Sem nenhum ainda, começa pelo nome do novo.
export function TagForm({ tags, current, what, action = "Marcar", busy, onApply, onClose }: {
  tags: TagName[]; current: number | null; what: string; action?: string; busy: boolean; onApply: (choice: TagChoice) => void; onClose: () => void;
}) {
  const [picked, setPicked] = useState(current !== null ? String(current) : tags.length === 0 ? NEW : "");
  const [name, setName] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onApply(picked === NEW ? name : tags.find((t) => String(t.id) === picked)!);
  };
  return (
    <form className="split filters wrap" aria-label={`Marcador de ${what}`} onSubmit={submit} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      {tags.length > 0 && (
        <label>
          Marcador{" "}
          <select autoFocus required value={picked} onChange={(e) => setPicked(e.target.value)}>
            <option value="" disabled>escolha</option>
            {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            <option value={NEW}>criar um novo…</option>
          </select>
        </label>
      )}
      {picked === NEW && <label>Nome do marcador <input autoFocus={tags.length === 0} required maxLength={60} placeholder="ex.: Viagem à praia" value={name} onChange={(e) => setName(e.target.value)} /></label>}
      <button className="primary" disabled={busy || (current !== null && picked === String(current))}>{action}</button>
      {current !== null && <button type="button" disabled={busy} onClick={() => onApply(null)}>Tirar o marcador</button>}
      <button type="button" onClick={onClose}>Cancelar</button>
    </form>
  );
}
