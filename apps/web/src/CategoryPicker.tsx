import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import type { Category } from "@finapp/core";
import { categoryById } from "./categoryList";
import { normalize } from "./transactionList";

export type Groups = [string, readonly Category[]][];
const LIST_HEIGHT = 320;

// Grupos com alguma categoria que combina com o texto, no nome ou no grupo, sem olhar acento nem maiúscula.
export function matching(groups: Groups, text: string): Groups {
  const search = normalize(text.trim());
  if (search === "") return groups;
  return groups.map(([g, cs]): Groups[number] => [g, normalize(g).includes(search) ? cs : cs.filter((c) => normalize(c.name).includes(search))]).filter(([, cs]) => cs.length > 0);
}

// Campo de categoria com busca. Nada muda até escolher um item da lista, com o clique ou com o Enter.
// `label` aparece em cima do campo; `name` só é lido em voz alta. `blank` = texto da opção que não escolhe nenhuma.
export function CategoryPicker({ label, name, value, groups, onChange, blank, required, disabled, autoFocus }: {
  label?: string; name?: string; value: string; groups: () => Groups; onChange: (id: string) => void; blank?: string; required?: boolean; disabled?: boolean; autoFocus?: boolean;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState<string | null>(null); // null = mostra a escolhida
  const [place, setPlace] = useState<React.CSSProperties | null>(null); // null = lista fechada
  const [active, setActive] = useState(-1);
  const open = place !== null;
  const shown = open ? matching(groups(), text ?? "") : [];
  const options = [...(blank !== undefined && (text ?? "").trim() === "" ? [""] : []), ...shown.flatMap(([, cs]) => cs.map((c) => c.id))];
  const optionId = (i: number) => `${id}-${i}`;

  const close = () => {
    setPlace(null);
    setText(null);
  };
  // Presa à janela, e não ao cartão: uma tabela que rola de lado cortaria a lista.
  const put = () => {
    const box = input.current!.getBoundingClientRect();
    if (box.bottom < 0 || box.top > window.innerHeight) return close();
    const below = window.innerHeight - box.bottom;
    const up = below < LIST_HEIGHT && box.top > below;
    setPlace({ left: Math.max(8, Math.min(box.left, window.innerWidth - 288)), minWidth: Math.max(box.width, 240), maxHeight: Math.min(LIST_HEIGHT, (up ? box.top : below) - 12), ...(up ? { bottom: window.innerHeight - box.top + 4 } : { top: box.bottom + 4 }) });
  };
  const show = (typed: string | null) => {
    put();
    setText(typed);
    const all = [...(blank !== undefined && typed === null ? [""] : []), ...matching(groups(), typed ?? "").flatMap(([, cs]) => cs.map((c) => c.id))];
    setActive(typed ? 0 : all.indexOf(value));
  };
  const choose = (next: string) => {
    close();
    if (next !== value) onChange(next);
  };
  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, id]);
  // A lista acompanha o campo quando a tela rola ou muda de tamanho.
  const follow = useRef(put);
  useEffect(() => void (follow.current = put));
  useEffect(() => {
    if (!open) return;
    const moved = (e: Event) => {
      if (!(e.target instanceof Element && e.target.role === "listbox")) follow.current();
    };
    window.addEventListener("scroll", moved, true);
    window.addEventListener("resize", moved);
    return () => {
      window.removeEventListener("scroll", moved, true);
      window.removeEventListener("resize", moved);
    };
  }, [open]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) show(null);
      else if (options.length > 0) setActive((active + (e.key === "ArrowDown" ? 1 : active < 0 ? 0 : -1) + options.length) % options.length);
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      if (options[active] !== undefined) choose(options[active]);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation(); // o Esc seguinte fecha o formulário em volta
      close();
    }
  };
  let i = blank !== undefined && options[0] === "" ? 1 : 0; // posição de cada opção na lista inteira
  const option = (value_: string, text_: string, at: number) => (
    <div key={value_} id={optionId(at)} role="option" aria-selected={value_ === value} data-value={value_} className={at === active ? "is-active" : undefined} onMouseMove={() => at !== active && setActive(at)} onClick={() => choose(value_)}>{text_}</div>
  );
  return (
    <span className="picker">
      {label && <label htmlFor={id}>{label}</label>}
      <input
        ref={input} id={id} role="combobox" aria-label={name} aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
        autoComplete="off" spellCheck={false} autoFocus={autoFocus} required={required} disabled={disabled} placeholder={blank ?? "Escolha a categoria"}
        value={text ?? categoryById(value)?.name ?? ""}
        onFocus={(e) => e.target.select()} onClick={() => !open && show(null)} onChange={(e) => show(e.target.value)} onBlur={close} onKeyDown={onKeyDown}
      />
      {open && (
        <div id={`${id}-list`} role="listbox" aria-label="Categorias" className="picker-list" style={place} onMouseDown={(e) => e.preventDefault() /* o foco fica no campo */}>
          {options[0] === "" && option("", blank!, 0)}
          {shown.map(([group, categories]) => (
            <div key={group} role="group" aria-label={group}>
              <div className="picker-group" aria-hidden="true">{group}</div>
              {categories.map((c) => option(c.id, c.name, i++))}
            </div>
          ))}
          {options.length === 0 && <p className="muted small" role="status">Nenhuma categoria com “{text}”.</p>}
        </div>
      )}
    </span>
  );
}
