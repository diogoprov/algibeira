import { Decimal } from "decimal.js";
import { type AccountStart, addMonths, type CalendarEvent, type DueDay, type Expected, type UpcomingInput, type UpcomingItem } from "@finapp/core";
import { brl } from "./format";
import type { BudgetResponse } from "./grid";

// Resposta de GET /upcoming.
export interface UpcomingData {
  on: string;
  balances: (AccountStart & { typed: boolean })[];
  invoices: UpcomingInput["invoices"][number][];
  due: DueDay[];
}
export const DAYS = 30;

// Anos que a lista usa: do mês passado até 30 dias à frente.
export function upcomingYears(on: string): number[] {
  const month = on.slice(0, 7);
  return [...new Set([addMonths(month, -1), month, addMonths(month, 1)].map((m) => Number(m.slice(0, 4))))];
}

// Receitas e despesas de cada mês e o que delas falta acontecer. Mês fechado não tem nada pendente.
export function expectedOf(years: readonly BudgetResponse[]): Expected[] {
  return years.flatMap((y) => {
    const flows = new Set(y.categories.filter((c) => c.kind === "income" || c.kind === "expense").map((c) => c.id));
    return y.cells.filter((c) => flows.has(c.categoryId)).map((c) => {
      const amount = new Decimal(c.amount);
      return { categoryId: c.categoryId, month: `${y.year}-${String(c.month).padStart(2, "0")}`, amount, left: c.status === "realized" ? new Decimal(0) : amount.minus(c.done ?? 0) };
    });
  });
}

// "1.234,56", "0" ou "-20,00" → texto decimal; null = não é um valor.
export function typedBalance(text: string): string | null {
  const s = text.trim().replace(/^[−-]\s*/, "-");
  const v = (/^-?[1-9]\d{0,2}(\.\d{3})+(,\d{1,2})?$/.test(s) ? s.replaceAll(".", "") : s).replace(",", ".");
  return /^-?\d+(\.\d{1,2})?$/.test(v) ? v : null;
}


// O que há para pagar de hoje em diante, para o calendário. Entradas ficam de fora: não pedem nenhuma ação.
export function calendarEvents(items: readonly UpcomingItem[], on: string, nameOf: (i: UpcomingItem) => string): CalendarEvent[] {
  return items.filter((i) => i.date !== null && i.date >= on && i.amount.startsWith("-")).map((i) => ({
    // Pelo mês, e não pelo dia: quem muda o dia no app e exporta de novo move o evento.
    uid: `${i.kind}-${i.month}-${i.kind === "expected" ? i.categoryId : i.name}`,
    date: i.date!,
    title: `Pagar ${nameOf(i)}: ${brl(i.amount.slice(1))}`,
  }));
}

// Lembrete de baixar faturas e extratos: toda segunda, a partir da próxima.
export function importReminder(on: string): CalendarEvent {
  const day = new Date(on);
  day.setUTCDate(day.getUTCDate() + ((8 - day.getUTCDay()) % 7 || 7));
  return { uid: "importar-toda-semana", date: day.toISOString().slice(0, 10), title: "No Fim das Contas: baixar e importar as faturas e os extratos", weekly: true };
}
