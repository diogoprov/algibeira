import { type Currency, findCategory, isTypedAmount, money, purchaseDate, sum, typedDecimal } from "@finapp/core";
import { categoryById } from "./categoryList";
import type { Note } from "./Notes";

// Lançamento como vem do servidor (GET /transactions). Valor em texto decimal exato.
export interface Txn {
  id: number;
  account: string;
  date: string;
  cashDate: string | null;
  amount: string;
  currency: Currency;
  description: string;
  categoryId: string;
  installment: { n: number; of: number } | null;
  reviewed: boolean;
  parts: { categoryId: string; amount: string }[]; // o que foi para outras categorias; vazio = inteiro
  tagId: number | null;
}

const OUTROS = findCategory("expense", "Outros").id;

// Por que o lançamento está na fila: em "Outros" sem que o usuário tenha confirmado, ou sem fatura
// conhecida (fica fora da grade até uma planilha trazer o vencimento).
export function reviewReason(t: Txn): "category" | "invoice" | null {
  if (t.categoryId === OUTROS && !t.reviewed) return "category";
  return t.cashDate === null ? "invoice" : null;
}

// Estorno ou desconto: só ele pode ir para uma categoria de receita.
export const isRefund = (t: Txn) => t.amount.startsWith("-");

// Quanto do lançamento está em cada categoria: o resto, na dele, e as partes.
export function shares(t: Txn): { categoryId: string; amount: string }[] {
  const moved = sum(t.parts.map((p) => money(p.amount, t.currency)), t.currency).amount;
  return [{ categoryId: t.categoryId, amount: money(t.amount, t.currency).amount.minus(moved).toString() }, ...t.parts];
}

// O que sobra na categoria do lançamento enquanto o usuário digita; null se algum valor não serve ou não sobra nada.
export function remainder(t: Txn, typed: readonly string[]): string | null {
  if (!typed.every((x) => isTypedAmount(x) && money(typedDecimal(x), t.currency).amount.gt(0))) return null;
  const rest = money(t.amount, t.currency).amount.abs().minus(sum(typed.map((x) => money(typedDecimal(x), t.currency)), t.currency).amount);
  return rest.gt(0) ? rest.toString() : null;
}

export interface Filter {
  search: string;
  from: string; // data da compra, AAAA-MM-DD; "" = sem limite. Vale para todas as parcelas dela
  to: string;
  month: string; // AAAA-MM da saída da conta (o mês da grade); "none" = sem fatura; "" = todos
  account: string;
  categoryId: string;
  onlyReview: boolean;
  withFile: boolean; // com anexo
}
export const NO_FILTER: Filter = { search: "", from: "", to: "", month: "", account: "", categoryId: "", onlyReview: false, withFile: false };

export const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function filterTransactions(list: readonly Txn[], f: Filter, notes: ReadonlyMap<number, Note> = new Map()): Txn[] {
  const search = normalize(f.search);
  return list
    .filter(
      (t) =>
        (f.from === "" || purchaseDate(t) >= f.from) &&
        (f.to === "" || purchaseDate(t) <= f.to) &&
        (f.month === "" || (f.month === "none" ? t.cashDate === null : t.cashDate?.startsWith(f.month) === true)) &&
        (f.account === "" || t.account === f.account) &&
        (f.categoryId === "" || shares(t).some((s) => s.categoryId === f.categoryId)) &&
        (!f.onlyReview || reviewReason(t) !== null) &&
        (!f.withFile || (notes.get(t.id)?.files.length ?? 0) > 0) &&
        normalize(`${t.description} ${shares(t).map((s) => categoryById(s.categoryId)?.name ?? "").join(" ")} ${notes.get(t.id)?.text ?? ""}`).includes(search),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || a.id - b.id);
}

// Lista já filtrada (mais recente primeiro) separada por dia da compra.
export function byDay(list: readonly Txn[]): { date: string; txns: Txn[] }[] {
  return [...new Set(list.map((t) => t.date))].map((date) => ({ date, txns: list.filter((t) => t.date === date) }));
}

// Fila de "Outros" junta pelo mesmo nome, para decidir de uma vez. Os que mais se repetem vêm antes; empate segue a ordem da lista.
export function byName(list: readonly Txn[]): { name: string; txns: Txn[] }[] {
  const groups = new Map<string, Txn[]>();
  for (const t of list) groups.set(normalize(t.description), [...(groups.get(normalize(t.description)) ?? []), t]);
  return [...groups.values()].map((txns) => ({ name: txns[0]!.description, txns })).sort((a, b) => b.txns.length - a.txns.length);
}

export function cashMonths(list: readonly Txn[]): string[] {
  return [...new Set(list.flatMap((t) => (t.cashDate === null ? [] : [t.cashDate.slice(0, 7)])))].sort().reverse();
}

// Moeda estrangeira não entra na soma em reais; a tela diz quantos ficaram de fora. Com uma categoria, soma só o que está nela.
export function totalBRL(list: readonly Txn[], categoryId = ""): { total: string; foreign: number } {
  const brl = list.filter((t) => t.currency === "BRL");
  const amounts = categoryId === "" ? brl : brl.flatMap(shares).filter((s) => s.categoryId === categoryId);
  return {
    total: sum(amounts.map((t) => money(t.amount, "BRL")), "BRL").amount.toString(),
    foreign: list.length - brl.length,
  };
}

const DAY = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const longDate = (iso: string) => DAY.format(new Date(`${iso}T00:00:00Z`));
export const formatDate = (iso: string) => iso.split("-").reverse().join("/");
