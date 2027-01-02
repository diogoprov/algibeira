import { type Category, type CategoryKind, KIND_LABEL, KINDS, money, sum } from "@finapp/core";
import type { StoredSpread } from "./spreads";

export interface GridCell {
  month: number;
  categoryId: string;
  amount: string;
  currency: "BRL" | "USD";
  provenance: string;
  status: "projected" | "realized";
  own?: string | null; // a parte da conta, que dá para editar na Planilha; null = tudo veio de faturas e extratos
  account?: string; // só despesa: tudo o que não é compra do cartão; é o que dá para diluir na Planilha
  done?: string; // célula projetada: quanto já aconteceu (cartão já comprado, extrato); sem ele, nada
}

// Formato da resposta de GET /budget/:ano.
export interface BudgetResponse {
  year: number;
  categories: Category[];
  cells: GridCell[];
  // Orçado congelado do ano (fin congelar-orcado); vazio se o ano não foi congelado.
  plan: { month: number; categoryId: string; amount: string; currency: "BRL" | "USD" }[];
  spreads?: StoredSpread[]; // gastos diluídos, de todos os anos
}

export interface GridRow {
  category: Category;
  values: (string | null)[]; // 12 meses; null = célula vazia (NA), diferente de "0"
  projected: boolean[]; // 12 meses; true = valor projetado (plano), não realizado
}

export interface GridSection {
  kind: CategoryKind;
  label: string;
  rows: GridRow[];
  totals: (string | null)[]; // null quando o mês não tem nenhuma célula
}

// Monta as seções da grade. Só aparecem categorias com algum valor no ano.
export function buildGrid(data: BudgetResponse): GridSection[] {
  const byKey = new Map(data.cells.map((c) => [`${c.categoryId}|${c.month}`, c]));
  return KINDS.flatMap((kind) => {
    const rows = data.categories
      .filter((cat) => cat.kind === kind)
      .map((category) => ({
        category,
        values: Array.from({ length: 12 }, (_, i) => byKey.get(`${category.id}|${i + 1}`)?.amount ?? null),
        projected: Array.from({ length: 12 }, (_, i) => byKey.get(`${category.id}|${i + 1}`)?.status === "projected"),
      }))
      .filter((r) => r.values.some((v) => v !== null));
    if (rows.length === 0) return [];
    const totals = Array.from({ length: 12 }, (_, i) => {
      // Moeda de cada célula, como veio do servidor: somar BRL com USD é erro, não soma silenciosa.
      const present = rows.flatMap((r) => byKey.get(`${r.category.id}|${i + 1}`) ?? []);
      return present.length === 0 ? null : sum(present.map((c) => money(c.amount, c.currency)), "BRL").amount.toString();
    });
    return [{ kind, label: KIND_LABEL[kind], rows, totals }];
  });
}
