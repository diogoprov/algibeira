import { Decimal } from "decimal.js";

// Dívida em reais. Valores são texto com o decimal exato; datas em AAAA-MM-DD.
// Vencimento pode ser só AAAA-MM quando o dia não foi combinado (empréstimo entre pessoas, sem desconto).
export interface Installment {
  number: number;
  dueDate: string;
  amount: string; // contratual; não muda quando há desconto
  paid: { date: string; amount: string } | null;
}
// Cotação de quitação: quanto o credor cobra pela parcela se for paga em payDate.
export interface PayoffQuote {
  number: number;
  payDate: string;
  amount: string;
}
export interface Debt {
  id: string;
  name: string;
  start: string;
  installments: Installment[];
  quotes: PayoffQuote[];
}

// Hoje, no fuso do usuário (AAAA-MM-DD).
export const today = (now = new Date()): string => now.toLocaleDateString("sv-SE", { timeZone: "America/Campo_Grande" });

const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000;
const years = (from: string, to: string) => new Decimal(Math.max(0, days(from, to))).div(365);

// Taxa anual (0,10 = 10%) que leva `paid` em payDate a `amount` no vencimento.
export function impliedRate(amount: string, paid: string, payDate: string, dueDate: string): Decimal {
  return new Decimal(amount).div(paid).pow(new Decimal(1).div(years(payDate, dueDate))).minus(1);
}

// Taxa de desconto do credor: a cotação mais recente com o vencimento mais distante, em que o
// arredondamento de centavos pesa menos. null = sem cotação, sem desconto conhecido.
export function payoffRate(debt: Debt): Decimal | null {
  const quotes = debt.quotes
    .map((q) => ({ ...q, installment: debt.installments.find((i) => i.number === q.number)! }))
    .sort((a, b) => b.payDate.localeCompare(a.payDate) || b.installment.dueDate.localeCompare(a.installment.dueDate));
  const q = quotes[0];
  return q ? impliedRate(q.installment.amount, q.amount, q.payDate, q.installment.dueDate) : null;
}

// Quanto custa pagar a parcela em `on`. Sem taxa ou já vencida: o valor contratual (multa não entra).
export function payoffValue(i: Installment, rate: Decimal | null, on: string): Decimal {
  if (rate === null) return new Decimal(i.amount);
  return new Decimal(i.amount).div(rate.plus(1).pow(years(on, i.dueDate))).toDecimalPlaces(2);
}

export interface DebtBalance {
  payoff: string; // quitar tudo em `on`
  nominal: string; // soma das parcelas em aberto
  open: Installment[];
}

// Situação da dívida em uma data, passada ou presente.
export function debtBalance(debt: Debt, on: string): DebtBalance {
  const rate = payoffRate(debt);
  const open = debt.start > on ? [] : debt.installments.filter((i) => i.paid === null || i.paid.date > on);
  const total = (f: (i: Installment) => Decimal) => open.reduce((s, i) => s.plus(f(i)), new Decimal(0)).toFixed(2);
  return { open, nominal: total((i) => new Decimal(i.amount)), payoff: total((i) => payoffValue(i, rate, on)) };
}

// Imposto de Renda regressivo da renda fixa (Lei 11.033/2004, art. 1º), pelo prazo em dias.
function incomeTax(d: number): string {
  if (d <= 180) return "0.225";
  if (d <= 360) return "0.20";
  return d <= 720 ? "0.175" : "0.15";
}

export interface Simulation {
  numbers: number[]; // parcelas que o valor paga, da última para a primeira
  cost: string;
  saved: string; // desconto obtido
  earned: string; // rendimento líquido do mesmo dinheiro, resgatado no vencimento de cada parcela
  breakEven: string | null; // rendimento bruto, em % ao ano, que empata
}

// Amortizar × investir: usa `extra` nas parcelas mais distantes que cabem nele, onde o desconto é maior,
// e compara com aplicar o mesmo dinheiro a `gross` % ao ano (bruto) até cada vencimento.
export function simulatePrepayment(debt: Debt, on: string, extra: string, gross: string): Simulation {
  const rate = payoffRate(debt);
  let left = new Decimal(extra);
  const picks: { i: Installment; cost: Decimal }[] = [];
  for (const i of [...debtBalance(debt, on).open].reverse()) {
    const cost = payoffValue(i, rate, on);
    if (cost.gt(left)) continue;
    left = left.minus(cost);
    picks.push({ i, cost });
  }
  const cost = picks.reduce((s, p) => s.plus(p.cost), new Decimal(0));
  const saved = picks.reduce((s, p) => s.plus(p.i.amount).minus(p.cost), new Decimal(0));
  const earned = (percent: Decimal) =>
    picks.reduce((s, { i, cost: c }) => {
      const gain = percent.div(100).plus(1).pow(years(on, i.dueDate)).minus(1).times(c);
      return s.plus(gain.times(new Decimal(1).minus(incomeTax(days(on, i.dueDate)))));
    }, new Decimal(0));
  // O rendimento cresce com a taxa: busca por bisseção, até a segunda casa.
  let [low, high] = [new Decimal(0), new Decimal(100)];
  while (saved.gt(0) && high.minus(low).gt("0.001")) {
    const mid = low.plus(high).div(2);
    if (earned(mid).lt(saved)) low = mid;
    else high = mid;
  }
  return {
    numbers: picks.map((p) => p.i.number),
    cost: cost.toFixed(2),
    saved: saved.toFixed(2),
    earned: earned(new Decimal(gross)).toFixed(2),
    breakEven: saved.gt(0) ? high.toFixed(2) : null,
  };
}

const isDate = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const isAmount = (v: unknown) => typeof v === "string" && /^\d+\.\d{2}$/.test(v) && Number(v) > 0;

// Lê o contrato de um arquivo JSON escrito à mão: qualquer campo estranho para a leitura.
export function parseDebt(text: string): Debt {
  const d = JSON.parse(text) as Debt;
  const fail = (what: string): never => {
    throw new Error(`dívida inválida: ${what}`);
  };
  if (!/^[a-z0-9-]+$/.test(d.id ?? "")) fail("id");
  if (typeof d.name !== "string" || d.name === "") fail("name");
  if (!isDate(d.start)) fail("start");
  if (!Array.isArray(d.installments) || d.installments.length === 0) fail("installments");
  if (!Array.isArray(d.quotes)) fail("quotes");
  for (const i of d.installments) {
    const monthOnly = d.quotes.length === 0 && /^\d{4}-(0[1-9]|1[0-2])$/.test(i.dueDate);
    if (!Number.isInteger(i.number) || !isAmount(i.amount) || !(isDate(i.dueDate) || monthOnly)) fail(`parcela ${i.number}`);
    if (i.paid !== null && !(isDate(i.paid?.date) && isAmount(i.paid?.amount))) fail(`pagamento da parcela ${i.number}`);
  }
  const numbers = new Set(d.installments.map((i) => i.number));
  if (numbers.size !== d.installments.length) fail("parcela repetida");
  for (const q of d.quotes) {
    const i = d.installments.find((x) => x.number === q.number) ?? fail(`cotação da parcela ${q.number}`);
    if (!isDate(q.payDate) || !isAmount(q.amount) || q.payDate >= i.dueDate) fail(`cotação da parcela ${q.number}`);
  }
  return { ...d, installments: [...d.installments].sort((a, b) => a.number - b.number) };
}

// ── Cadastro pela tela ──────────────────────────────────────────────────
export class DebtError extends Error {}
const check = (ok: boolean, message: string) => {
  if (!ok) throw new DebtError(message);
};

export interface NewDebt {
  name: string;
  start: string; // quando o dinheiro entrou: antes disso, não conta no patrimônio
  first: string; // vencimento da primeira parcela
  count: number;
  amount: string;
  paid: number; // quantas já foram pagas, cada uma no vencimento e pelo valor cheio
}
// Parcelas iguais e mensais. Dia 31 cai no último dia dos meses mais curtos.
export function newDebt(id: string, input: NewDebt, on: string): Debt {
  const name = typeof input.name === "string" ? input.name.trim().replace(/\s+/g, " ") : "";
  check(name !== "" && name.length <= 60, "Informe o nome da dívida, com até 60 letras.");
  check(isDate(input.start) && isDate(input.first), "Confira as datas.");
  check(input.start <= input.first, "A primeira parcela não pode vencer antes da data do contrato.");
  check(Number.isInteger(input.count) && input.count >= 1 && input.count <= 600, "O número de parcelas vai de 1 a 600.");
  check(isAmount(input.amount), "Confira o valor da parcela.");
  check(Number.isInteger(input.paid) && input.paid >= 0 && input.paid <= input.count, "As parcelas pagas não podem passar do total.");
  const [y, m, d] = input.first.split("-").map(Number) as [number, number, number];
  const installments = Array.from({ length: input.count }, (_, i): Installment => {
    const last = new Date(Date.UTC(y, m + i, 0));
    const dueDate = `${last.toISOString().slice(0, 7)}-${String(Math.min(d, last.getUTCDate())).padStart(2, "0")}`;
    return { number: i + 1, dueDate, amount: input.amount, paid: i < input.paid ? { date: dueDate, amount: input.amount } : null };
  });
  check(input.paid === 0 || installments[input.paid - 1]!.dueDate <= on, "Há parcela paga com vencimento no futuro. Cadastre sem ela e marque o pagamento na lista.");
  return { id, name, start: input.start, installments, quotes: [] };
}

// Marca (ou, com null, desfaz) o pagamento de uma parcela.
export function withPayment(debt: Debt, number: number, paid: Installment["paid"], on: string): Debt {
  check(debt.installments.some((i) => i.number === number), "Esta parcela não existe.");
  if (paid !== null) {
    check(isDate(paid.date) && paid.date <= on, "A data do pagamento não pode ser futura.");
    check(paid.date >= debt.start, "O pagamento não pode ser anterior ao contrato.");
    check(isAmount(paid.amount), "Confira o valor pago.");
  }
  return { ...debt, installments: debt.installments.map((i) => (i.number === number ? { ...i, paid } : i)) };
}

// Anota quanto o banco cobra para adiantar uma parcela; a do mesmo dia é trocada.
export function withQuote(debt: Debt, quote: PayoffQuote): Debt {
  const i = debt.installments.find((x) => x.number === quote.number);
  check(i !== undefined, "Esta parcela não existe.");
  check(debt.installments.every((x) => isDate(x.dueDate)), "Esta dívida não tem o dia de cada vencimento: não dá para calcular o desconto.");
  check(isDate(quote.payDate) && quote.payDate < i!.dueDate, "A data da cotação precisa ser anterior ao vencimento da parcela.");
  check(isAmount(quote.amount) && new Decimal(quote.amount).lt(i!.amount), "A cotação precisa ser menor que o valor da parcela.");
  const { number, payDate, amount } = quote;
  return { ...debt, quotes: [...debt.quotes.filter((q) => q.number !== number || q.payDate !== payDate), { number, payDate, amount }] };
}
