import { Decimal } from "decimal.js";
import { CHANGE_KINDS, type LifeChange } from "./lifeCycle.js";
import { STATES } from "./stateRatios.js";

// Quanto dá para retirar dos investimentos a partir de uma idade. Tudo em dinheiro de hoje: o rendimento é o que passa da inflação,
// já sem o Imposto de Renda. Aplicações e retiradas caem no fim de cada mês. Os meses são contados a partir de hoje.

export interface WithdrawalInput {
  balance: Decimal; // investido hoje
  monthly: Decimal; // aplicação por mês até parar
  percent: Decimal; // rendimento real ao ano
  stop: number; // meses até parar
  until: number; // meses até a idade em que o dinheiro pode acabar
}
export const monthRate = (percent: Decimal) => percent.div(100).plus(1).pow(new Decimal(1).div(12)).minus(1);

export interface Withdrawal {
  wealth: Decimal; // ao parar
  keep: Decimal; // por mês, só o rendimento: o patrimônio não encolhe
  spend: Decimal; // por mês, até o dinheiro acabar em `until`
}
export function withdrawal({ balance, monthly, percent, stop, until }: WithdrawalInput): Withdrawal {
  const i = monthRate(percent);
  let wealth = balance;
  for (let t = 0; t < stop; t++) wealth = wealth.times(i.plus(1)).plus(monthly);
  const months = until - stop;
  const spend = i.isZero() ? wealth.div(months) : wealth.times(i).div(new Decimal(1).minus(i.plus(1).pow(-months)));
  return { wealth, keep: wealth.times(i), spend };
}

export interface IndependenceInput extends Omit<WithdrawalInput, "stop"> {
  spending: Decimal; // despesa por mês
  pension: Decimal; // aposentadoria por mês
  pensionFrom: number; // meses até ela começar
}
// Em quantos meses dá para parar e viver de renda: o primeiro mês em que o dinheiro cobre o que a aposentadoria não paga. null = não até `until`.
export function independence({ balance, monthly, percent, until, spending, pension, pensionFrom }: IndependenceInput): { keep: number | null; spend: number | null } {
  const i = monthRate(percent);
  const gap = (t: number) => (t >= pensionFrom ? Decimal.max(0, spending.minus(pension)) : spending);
  // De trás para a frente: o que é preciso ter em cada mês para pagar tudo o que falta até `until`.
  const need: Decimal[] = [];
  let ahead = new Decimal(0);
  for (let t = until - 1; t >= 0; t--) need[t] = ahead = ahead.plus(gap(t)).div(i.plus(1));
  let [wealth, keep, spend]: [Decimal, number | null, number | null] = [balance, null, null];
  for (let t = 0; t < until; t++) {
    if (keep === null && wealth.times(i).gte(gap(t))) keep = t;
    if (spend === null && wealth.gte(need[t]!)) spend = t;
    wealth = wealth.times(i.plus(1)).plus(monthly);
  }
  return { keep, spend };
}

// Quanto aplicar por mês, durante `months` meses, para juntar `goal`. Zero = o que há já basta. null = falta dinheiro e não há mais tempo.
export function contribution({ goal, balance, percent, months }: { goal: Decimal; balance: Decimal; percent: Decimal; months: number }): Decimal | null {
  const i = monthRate(percent);
  const growth = i.plus(1).pow(months);
  const missing = goal.minus(balance.times(growth));
  if (missing.lte(0)) return new Decimal(0);
  if (months === 0) return null;
  return missing.div(i.isZero() ? months : growth.minus(1).div(i));
}

export interface SavingsInput extends Omit<WithdrawalInput, "monthly"> {
  income: Decimal; // renda por mês que se quer ao parar, já com a aposentadoria
  pension: Decimal;
  pensionFrom: number;
}
// O inverso de withdrawal: quanto aplicar por mês até parar para ter `income`. until = o dinheiro dura até lá; forever = nunca acaba.
// Zero = o que há já basta. null = não há aplicação que resolva: já parou, ou sem rendimento o dinheiro sempre acaba.
export function requiredSavings({ balance, percent, stop, until, income, pension, pensionFrom }: SavingsInput): { until: Decimal | null; forever: Decimal | null } {
  const i = monthRate(percent);
  const growth = i.plus(1);
  const later = Decimal.max(0, income.minus(pension)); // o que a aposentadoria não paga
  // Valor, ao parar, de 1 real por mês durante n meses.
  const annuity = (n: number) => (i.isZero() ? new Decimal(n) : new Decimal(1).minus(growth.pow(-n)).div(i));
  const before = (end: number) => Math.max(0, Math.min(end, pensionFrom) - stop); // meses sem a aposentadoria
  const alone = before(until);
  const needed = income.times(annuity(alone)).plus(later.times(annuity(until - stop - alone)).times(growth.pow(-alone)));
  const wait = before(Infinity);
  const lasting = later.isZero() ? income.times(annuity(wait)) : i.isZero() ? null : income.times(annuity(wait)).plus(later.div(i).times(growth.pow(-wait)));
  const save = (goal: Decimal | null) => (goal === null ? null : contribution({ goal, balance, percent, months: stop }));
  return { until: save(needed), forever: save(lasting) };
}

// Viagem, reforma, faculdade: um gasto com data. Valores em dinheiro de hoje.
export interface Objective {
  name: string;
  reason: string; // por que importa; pode ficar vazio
  by: string; // AAAA-MM em que se paga
  cost: string;
  saved: string; // o que já está separado para ele, dentro dos investimentos ou das contas
}

// O que o usuário digitou na calculadora de retirada. null = não preenchido: a tela usa o que o app mediu ou avisa que falta. Valores em dinheiro de hoje.
export interface RetirementPlan {
  birth: string | null; // AAAA-MM: a idade se atualiza sozinha
  state: string | null; // sigla de onde mora, para a expectativa de vida; null = o Brasil todo
  stopAge: number | null;
  untilAge: number | null;
  monthly: string | null; // aplicação por mês até parar
  spending: string | null; // despesa por mês; null = a de um mês típico, medida pelo app
  income: string | null; // renda por mês que quer ao parar; null = a despesa por mês
  pension: string | null; // aposentadoria por mês
  pensionAge: number | null;
  rates: (string | null)[]; // rendimento acima da inflação, % ao ano: baixo, médio e alto
  excluded: string[]; // contas de investimento que não entram na soma
  changes: LifeChange[]; // só para o ciclo financeiro de vida
  objectives: Objective[];
}
// O que impede usar o plano, em palavras; null = nada. Campo por preencher não é erro.
export function retirementProblem({ birth, state, stopAge, untilAge, monthly, spending, income, pension, pensionAge, rates, excluded, changes, objectives }: RetirementPlan): string | null {
  const age = (v: number | null) => v === null || (Number.isInteger(v) && v >= 18 && v <= 110);
  const month = (v: string) => /^(19|20|21)\d\d-(0[1-9]|1[0-2])$/.test(v);
  const amount = (v: string | null) => v === null || /^\d{1,12}(\.\d{1,2})?$/.test(v);
  if (!(birth === null || /^(19|20)\d\d-(0[1-9]|1[0-2])$/.test(birth))) return "Nascimento: use mês e ano, como 05/1980.";
  if (state !== null && !Object.hasOwn(STATES, state)) return "Escolha um estado da lista.";
  if (!([stopAge, untilAge, pensionAge].every(age))) return "Use idades inteiras, de 18 a 110 anos.";
  if (!(stopAge === null || untilAge === null || untilAge > stopAge)) return "O dinheiro precisa durar até uma idade maior que a de parar.";
  if (!([monthly, spending, income, pension].every(amount))) return "Use valores como 1.234,00.";
  if (!((pension === null) === (pensionAge === null))) return "Preencha o valor da aposentadoria e a idade em que ela começa, ou deixe os dois vazios.";
  if (!(rates.length === 3 && rates.every((r) => r === null || (/^\d{1,2}(\.\d{1,2})?$/.test(r) && Number(r) <= 20)))) return "Rendimento: use um número de 0 a 20, como 3,5.";
  const filled = rates.filter((r) => r !== null).map(Number); // só para comparar
  if (!(filled.every((r, i) => i === 0 || r > filled[i - 1]!))) return "Ponha os rendimentos do menor para o maior.";
  if (!(excluded.every((a) => a !== "") && new Set(excluded).size === excluded.length)) return "Confira as contas que entram na soma.";
  for (const { name, from, kind, amount: value } of changes) {
    if (name.trim() === "" || name.length > 60) return "Dê um nome de até 60 letras a cada mudança.";
    if (!month(from)) return `${name}: use mês e ano, como 05/2035.`;
    if (!CHANGE_KINDS.includes(kind)) return `${name}: escolha o que muda.`;
    if (!/^-?\d{1,12}(\.\d{1,2})?$/.test(value) || Number(value) === 0 || (kind === "other" && value.startsWith("-"))) return `${name}: use um valor como 1.234,00.`;
  }
  for (const { name, reason, by, cost, saved } of objectives) {
    if (name.trim() === "" || name.length > 60) return "Dê um nome de até 60 letras a cada objetivo.";
    if (reason.length > 200) return `${name}: escreva o motivo em até 200 letras.`;
    if (!month(by)) return `${name}: use mês e ano, como 05/2035.`;
    if (!amount(cost) || Number(cost) === 0 || !amount(saved)) return `${name}: use um valor como 1.234,00.`;
  }
  return null;
}
