// Fila da tela Importar. Uma prévia por vez: gravar um arquivo muda o que a prévia do seguinte mostra.
type FileId = Pick<File, "name" | "size" | "lastModified">;
interface Item<F> {
  file: F;
  seen: boolean; // a prévia já foi aberta
  saved: boolean;
}
export interface Queue<F extends FileId = FileId> {
  items: Item<F>[];
  current: number;
  visit: number; // muda a cada abertura: o mesmo arquivo solto de novo ganha outra prévia
}
export type FileState = "open" | "saved" | "skipped" | "waiting";
export const EMPTY: Queue<never> = { items: [], current: 0, visit: 0 };

const same = (a: FileId, b: FileId) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

export function go<F extends FileId>(q: Queue<F>, current: number): Queue<F> {
  return { items: q.items.map((it, i) => (i === current ? { ...it, seen: true } : it)), current, visit: q.visit + 1 };
}

export const waiting = (q: Queue) => q.items.filter((i) => !i.seen).length;

// Em ordem de nome, que nos bancos traz a data. Com fila andando, os novos vão para o fim; sem fila, abrem já.
export function add<F extends FileId>(q: Queue<F>, files: F[]): Queue<F> {
  if (files.length === 0) return q;
  const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { numeric: true }));
  const fresh = sorted.filter((f) => !q.items.some((i) => same(i.file, f)));
  const items = [...q.items, ...fresh.map((file) => ({ file, seen: false, saved: false }))];
  if (waiting(q) > 0) return { ...q, items };
  return go({ ...q, items }, fresh.length > 0 ? q.items.length : items.findIndex((i) => same(i.file, sorted[0]!)));
}

// Próximo que ainda não foi aberto; null quando a fila acabou.
export function next<F extends FileId>(q: Queue<F>): Queue<F> | null {
  const i = q.items.findIndex((it) => !it.seen);
  return i < 0 ? null : go(q, i);
}

export function saved<F extends FileId>(q: Queue<F>, file: F): Queue<F> {
  return { ...q, items: q.items.map((i) => (i.file === file ? { ...i, saved: true } : i)) };
}

export function stateOf(q: Queue, i: number): FileState {
  const it = q.items[i]!;
  return it.saved ? "saved" : i === q.current ? "open" : it.seen ? "skipped" : "waiting";
}
