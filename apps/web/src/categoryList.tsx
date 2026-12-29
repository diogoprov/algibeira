import { CATEGORIES, type Category, type CategoryKind, categoryById as builtIn } from "@finapp/core";

// A lista de categorias do banco, lida ao abrir o app e depois de cada edição.
let list: readonly Category[] = CATEGORIES;
export function setCategories(next: readonly Category[]): void {
  list = next;
}
export const allCategories = (): readonly Category[] => list;
export const categoryById = (id: string): Category | undefined => list.find((c) => c.id === id) ?? builtIn(id);

// Opções por grupo. Escondida só aparece se `keep` for ela, para a escolha atual não sumir.
export function groupedOptions(categories: readonly Category[], kind: CategoryKind, keep?: string): [string, Category[]][] {
  const shown = categories.filter((c) => c.kind === kind && (!c.hidden || c.id === keep));
  return [...new Set(shown.map((c) => c.group))].map((g) => [g, shown.filter((c) => c.group === g)]);
}
export function CategoryOptions({ kind, keep }: { kind: CategoryKind; keep?: string }) {
  return groupedOptions(list, kind, keep).map(([group, categories]) => (
    <optgroup key={group} label={group}>
      {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </optgroup>
  ));
}
