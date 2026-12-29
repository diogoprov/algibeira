import { type Currency, findCategory, money, sum } from "@finapp/core";
import { categoryById } from "./categoryList";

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

export interface Filter {
  search: string;
  month: string; // AAAA-MM da saída da conta (o mês da grade); "none" = sem fatura; "" = todos
  account: string;
  categoryId: string;
  onlyReview: boolean;
}
export const NO_FILTER: Filter = { search: "", month: "", account: "", categoryId: "", onlyReview: false };

const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function filterTransactions(list: readonly Txn[], f: Filter): Txn[] {
  const search = normalize(f.search);
  return list
    .filter(
      (t) =>
        (f.month === "" || (f.month === "none" ? t.cashDate === null : t.cashDate?.startsWith(f.month) === true)) &&
        (f.account === "" || t.account === f.account) &&
        (f.categoryId === "" || t.categoryId === f.categoryId) &&
        (!f.onlyReview || reviewReason(t) !== null) &&
        normalize(`${t.description} ${categoryById(t.categoryId)?.name ?? ""}`).includes(search),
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

// Moeda estrangeira não entra na soma em reais; a tela diz quantos ficaram de fora.
export function totalBRL(list: readonly Txn[]): { total: string; foreign: number } {
  const brl = list.filter((t) => t.currency === "BRL");
  return {
    total: sum(brl.map((t) => money(t.amount, "BRL")), "BRL").amount.toString(),
    foreign: list.length - brl.length,
  };
}

const DAY = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const longDate = (iso: string) => DAY.format(new Date(`${iso}T00:00:00Z`));
export const formatDate = (iso: string) => iso.split("-").reverse().join("/");
