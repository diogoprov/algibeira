import { Decimal } from "decimal.js";
import { type BudgetCell, cellKey } from "./budget.js";
import { kindOf, findCategory } from "./categories.js";
import { type Money, money } from "./money.js";
import type { Transaction } from "./transactions.js";

// Extrato de conta. Papel dele no app (decisão de 28/12/2026): conferência. O orçamento continua
// valendo; cada lançamento é ligado ao valor que já está nele, e só o que falta entra na grade.
export interface StatementLine {
  readonly date: string; // AAAA-MM-DD
  readonly description: string;
  readonly amount: Money; // entrada positiva, saída negativa
}
export interface Statement {
  readonly account: string;
  readonly holder: string | null; // titular, para reconhecer Pix entre contas próprias
  readonly from: string;
  readonly to: string;
  readonly opening: Money | null; // saldo antes do primeiro lançamento; null se não há como saber
  readonly lines: StatementLine[]; // do mais novo para o mais antigo
  readonly ofx?: true; // a descrição pode ser outra no PDF ou no CSV do mesmo banco
}

// Já está no orçamento | falta lançar | fora do orçamento (empréstimo, acerto entre pessoas).
export const DECISIONS = ["budgeted", "entry", "outside"] as const;
export type Decision = (typeof DECISIONS)[number];
export interface StoredLine extends StatementLine {
  readonly id: number;
  readonly account: string;
  readonly decision: Decision | null; // escolha do usuário
  readonly categoryId: string | null; // só com budgeted e entry
}
export type LineStatus = Decision | "transfer" | "invoice" | "yield" | "pending";
export interface ReconciledLine extends StoredLine {
  readonly status: LineStatus;
  readonly matchedCategoryId: string | null;
}
export interface OpenCell {
  readonly year: number;
  readonly month: number;
  readonly categoryId: string;
  readonly amount: Money;
  readonly missing: Money; // quanto do valor não apareceu em extrato nenhum
}

// "-1.234,56" → -1234.56. Qualquer outra forma é erro.
export function parseBRNumber(text: string): Decimal {
  if (!/^-?\d{1,3}(\.\d{3})*,\d{2}$/.test(text)) throw new Error("valor fora do formato 1.234,56");
  return new Decimal(text.replaceAll(".", "").replace(",", "."));
}
export const isoDate = (br: string) => br.split("/").reverse().join("-");

// XP e Inter trazem o saldo depois de cada lançamento: cada um tem de ser o anterior + o valor.
export function checkRunningBalance(rows: readonly { amount: Decimal; balance: Decimal }[]): void {
  for (let i = 0; i + 1 < rows.length; i++) {
    if (!rows[i + 1]!.balance.plus(rows[i]!.amount).equals(rows[i]!.balance)) {
      throw new Error(`o saldo não fecha no lançamento ${i + 1}`);
    }
  }
}

const normalize = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
const YIELD = /^(rendimento automatico|rend pago aplic|rendimentos |cred pontos cashback)/;
const INVOICE = /pagamento (de )?fatura/;
// XP: conta investimento. Itaú: aplicação e resgate de fundo ("RESGATE INT …", "APLICAÇÃO … INT").
const OWN_INVESTMENT = /^(transferencia (recebida da|enviada para( a)?) conta investimento$|(estorno de )?resgate int |aplicacao aplicacao )/;

export const isYield = (description: string) => YIELD.test(normalize(description));
export const isInvoicePayment = (description: string) => INVOICE.test(normalize(description));

function automatic(description: string, holders: readonly string[]): "transfer" | "invoice" | "yield" | null {
  const d = normalize(description);
  if (YIELD.test(d)) return "yield";
  if (INVOICE.test(d)) return "invoice";
  if (OWN_INVESTMENT.test(d)) return "transfer";
  return /\b(pix|ted)\b/.test(d) && holders.some((h) => d.endsWith(normalize(h))) ? "transfer" : null;
}

// O lançamento visto da categoria: receita é o que entra; despesa e aplicação, o que sai (reembolso
// e resgate ficam negativos).
const inCategory = (l: StatementLine, categoryId: string): Decimal =>
  kindOf(categoryId) === "income" ? l.amount.amount : l.amount.amount.negated();

function combinations<T>(items: readonly T[], size: number, start = 0): T[][] {
  if (size === 0) return [[]];
  return items.slice(start).flatMap((x, i) => combinations(items, size - 1, start + i + 1).map((rest) => [x, ...rest]));
}
const MAX_PARTS = 4;

// `cells` são as células gravadas, sem a soma do cartão: a compra de cartão não passa pela conta.
export function reconcile(lines: readonly StoredLine[], cells: readonly BudgetCell[], holders: readonly string[]) {
  const found = new Map<number, { status: LineStatus; categoryId: string | null }>();
  for (const l of lines) {
    const auto = automatic(l.description, holders);
    if (l.decision) found.set(l.id, { status: l.decision, categoryId: l.categoryId });
    else if (auto) found.set(l.id, { status: auto, categoryId: null });
  }
  const open: OpenCell[] = [];
  for (const month of [...new Set(lines.map((l) => l.date.slice(0, 7)))].sort()) {
    const inMonth = lines.filter((l) => l.date.startsWith(month));
    const pending = () => inMonth.filter((l) => !found.has(l.id));
    // Em cada célula, o que ainda falta achar depois do que o usuário já ligou a ela.
    const wanted = cells
      .filter((c) => `${c.year}-${String(c.month).padStart(2, "0")}` === month && /^(income|expense)\//.test(c.categoryId) && c.amount.currency === "BRL")
      .map((c) => {
        const linked = inMonth.filter((l) => l.decision === "budgeted" && l.categoryId === c.categoryId);
        return { c, missing: c.amount.amount.minus(Decimal.sum(0, ...linked.map((l) => inCategory(l, c.categoryId)))) };
      });
    // Dos casos simples para os compostos. Só vale combinação única: se um lançamento ou uma célula
    // aparece em duas, fica para o usuário.
    for (let size = 1; size <= MAX_PARTS; size++) {
      const combos = combinations(pending(), size);
      const matches = wanted
        .filter((w) => !w.missing.isZero())
        .flatMap((w) =>
          combos
            .filter((ls) => (kindOf(w.c.categoryId) === "expense" || ls.every((l) => l.amount.amount.isPositive())) &&
              Decimal.sum(...ls.map((l) => inCategory(l, w.c.categoryId))).equals(w.missing))
            .map((ls) => ({ w, ls })),
        );
      for (const m of matches) {
        const rivals = matches.filter((o) => o !== m && (o.w === m.w || o.ls.some((l) => m.ls.includes(l))));
        if (rivals.length > 0) continue;
        for (const l of m.ls) found.set(l.id, { status: "budgeted", categoryId: m.w.c.categoryId });
        m.w.missing = new Decimal(0);
      }
    }
    for (const { c, missing } of wanted) {
      if (!missing.isZero()) open.push({ year: c.year, month: c.month, categoryId: c.categoryId, amount: c.amount, missing: money(missing, "BRL") });
    }
  }
  return {
    lines: lines.map((l): ReconciledLine => {
      const f = found.get(l.id);
      return { ...l, status: f?.status ?? "pending", matchedCategoryId: f?.categoryId ?? null };
    }),
    open,
  };
}

// O que o extrato acrescenta à grade: rendimentos e o que o usuário mandou lançar.
export function statementEntries(lines: readonly StoredLine[]): Transaction[] {
  const yields = findCategory("income", "Rendimentos").id;
  return lines.flatMap((l): Transaction[] => {
    const categoryId = l.decision === "entry" ? l.categoryId : l.decision === null && isYield(l.description) ? yields : null;
    if (categoryId === null) return [];
    return [{ account: l.account, date: l.date, cashDate: l.date, amount: money(inCategory(l, categoryId), "BRL"), description: l.description, categoryId, installment: null }];
  });
}

// Quanto de cada célula já aconteceu até `on`, do mês de `on` em diante: compras de cartão já feitas, mesmo
// que a fatura vença depois, e o que o extrato confirma. O resto da célula ainda é previsão. `txns` com o sinal da grade.
export function happened(txns: readonly Transaction[], lines: readonly ReconciledLine[], on: string): Map<string, Decimal> {
  const total = new Map<string, Decimal>();
  const count = (date: string, categoryId: string, amount: Decimal) => {
    if (date.slice(0, 7) < on.slice(0, 7)) return;
    const key = cellKey({ year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)), categoryId });
    total.set(key, (total.get(key) ?? new Decimal(0)).plus(amount));
  };
  const matched = lines.filter((l) => l.status === "budgeted" && l.matchedCategoryId !== null);
  for (const l of matched) count(l.date, l.matchedCategoryId!, inCategory(l, l.matchedCategoryId!));
  for (const t of statementEntries(lines)) count(t.date, t.categoryId, t.amount.amount);
  for (const t of txns) {
    if (t.cashDate === null) continue;
    // A parcela 2 em diante é compra antiga, já devida, mesmo com data à frente.
    if (t.account.startsWith("Cartão ")) {
      if (t.date <= on || (t.installment?.n ?? 1) > 1) count(t.cashDate, t.categoryId, t.amount.amount);
      continue;
    }
    // Pix ou débito gravado como lançamento: se o extrato já foi ligado à célula, ele está contado acima.
    const month = t.cashDate.slice(0, 7);
    if (t.cashDate <= on && !matched.some((l) => l.matchedCategoryId === t.categoryId && l.date.startsWith(month))) count(t.cashDate, t.categoryId, t.amount.amount);
  }
  return total;
}
