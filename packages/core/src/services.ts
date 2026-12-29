import type { Category } from "./categories.js";
import type { RecurringRule } from "./projection.js";
import type { SpendingReview } from "./spending.js";

// Serviços que podem ter a mesma função: o app escolhe o que comparar e guarda os valores; o modelo local só lê nome e
// categoria e devolve grupos.
export interface Service {
  name: string;
  category: string;
  amount: string;
  monthly: boolean; // cobrança mensal; senão, compra avulsa
  last: string;
}
export interface SimilarServices {
  services: Service[];
  reason: string;
  question: string;
}

// Grupos em que uma cobrança avulsa pode ser assinatura anual. Transporte e viagem não entram, nem o que não aceita corte.
const GROUPS = ["Outras Fixas", "Despesas Pessoais", "Educação", "Habitação"];

export function comparableServices(review: SpendingReview, rules: readonly RecurringRule[], categories: readonly Category[]): Service[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const variable = new Set(rules.filter((r) => r.variable).map((r) => r.categoryId));
  const subscribed = new Set(review.subscriptions.map((s) => s.categoryId));
  const all = [
    ...review.subscriptions.map((s) => ({ ...s, monthly: true })),
    ...review.oneOffs
      .filter((o) => subscribed.has(o.categoryId) || (!variable.has(o.categoryId) && GROUPS.includes(byId.get(o.categoryId)?.group ?? "")))
      .sort((a, b) => b.date.localeCompare(a.date))
      .map((o) => ({ ...o, last: o.date, monthly: false })),
  ].filter((s) => byId.get(s.categoryId)?.cuttable !== false);
  // O mesmo serviço muda de nome entre a planilha e a fatura: vale a primeira palavra, dentro da categoria.
  const seen = new Set<string>();
  const names = new Set<string>();
  return all.flatMap((s) => {
    const key = `${s.categoryId}|${/\p{L}+/u.exec(s.name.toLowerCase())?.[0] ?? s.name}`;
    if (seen.has(key) || names.has(s.name)) return [];
    seen.add(key);
    names.add(s.name);
    return [{ name: s.name, category: byId.get(s.categoryId)?.name ?? "", amount: s.amount, monthly: s.monthly, last: s.last }];
  });
}

// Resposta do modelo → grupos com os valores do app. Nome fora da lista ou grupo de um só é descartado.
export function similarServices(answer: unknown, services: readonly Service[]): SimilarServices[] {
  const groups = (answer as { grupos?: unknown } | null)?.grupos;
  if (!Array.isArray(groups)) throw new Error("resposta do modelo fora do formato");
  return groups.flatMap((g: { itens?: unknown; funcao?: unknown; pergunta?: unknown } | null) => {
    if (!Array.isArray(g?.itens) || typeof g.funcao !== "string" || typeof g.pergunta !== "string") return [];
    const items = g.itens as unknown[];
    const found = services.filter((s) => items.includes(s.name));
    return found.length < 2 ? [] : [{ services: found, reason: g.funcao, question: g.pergunta }];
  });
}
