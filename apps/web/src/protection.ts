import { addMonths, CASES, type CaseName, type Debt, debtBalance, protectionNeed, type ProtectionPlan } from "@finapp/core";
import { Decimal } from "decimal.js";
import type { Part } from "./summary";

// Perda da renda, invalidez e morte: quanto dinheiro cada caso exige, quanto já existe e quanto falta. Só conta: não diz que seguro contratar.

export const JOB_MONTHS = 12; // sugestão quando o campo fica vazio

// O que o app já sabe.
export interface KnownForProtection {
  spending: Decimal | null; // de um mês típico
  withoutDebts: Decimal | null; // o mesmo, sem as parcelas das dívidas em aberto
  invested: readonly Part[];
  lockedAccounts: readonly string[];
  assets: readonly Part[];
  debts: Decimal; // quanto custa quitar tudo hoje
  reserve: Decimal | null; // null = nada marcado como reserva
  yearsToStop: number | null; // até a idade de parar de trabalhar
  percent: Decimal | null; // rendimento médio acima da inflação, ao ano
  on: string;
}

export interface CaseResult {
  need: Decimal;
  benefit: Decimal;
  income: Decimal;
  wealth: Decimal; // a reserva, na perda da renda; nos outros, investimentos e bens marcados
  debts: Decimal;
  insurance: Decimal;
  missing: Decimal; // negativo = sobra
  withYield: Decimal | null; // o mesmo, com o dinheiro rendendo; null = sem rendimento conhecido ou prazo curto
}
export interface CaseView {
  name: CaseName;
  spending: Decimal | null; // digitado ou sugerido
  months: number | null;
  fields: string[]; // o que falta para calcular
  unknown: string[]; // não informado: fica fora da conta
  endsEarly: string[]; // seguros que vencem antes do fim do período
  undated: string[]; // seguros sem data: contam, mas podem já ter vencido
  result: CaseResult | null;
}

const total = (parts: readonly Part[]) => parts.reduce((s, p) => s.plus(p.amount), new Decimal(0));

// O gasto do mês traz as parcelas; se a dívida sai do patrimônio, elas não podem contar de novo. Dívida já quitada não sai dele: fica.
export const instalmentsPaid = (debts: readonly Debt[], month: string, on: string): Decimal =>
  debts.filter((d) => debtBalance(d, on).open.length > 0).flatMap((d) => d.installments).reduce((s, i) => (i.paid?.date.slice(0, 7) === month ? s.plus(i.paid.amount) : s), new Decimal(0));

// O gasto sugerido de um caso.
export const suggestedSpending = (name: CaseName, { spending, withoutDebts }: KnownForProtection) => (name === "job" ? spending : withoutDebts);
// A duração sugerida, em meses na perda da renda e em anos na invalidez. Morte não tem: depende de até quando alguém precisa da renda.
export const suggestedLength = (name: CaseName, { yearsToStop }: KnownForProtection) =>
  name === "job" ? JOB_MONTHS : name === "disability" && yearsToStop !== null && yearsToStop > 0 ? yearsToStop : null;

export function protectionView(plan: ProtectionPlan, known: KnownForProtection): CaseView[] {
  const month = known.on.slice(0, 7);
  const wealth = total([
    ...known.invested.filter((p) => !known.lockedAccounts.includes(p.name) || plan.locked.includes(p.name)),
    ...known.assets.filter((a) => plan.assets.includes(a.name)),
  ]);
  return CASES.map((name) => {
    const c = plan.cases[name];
    const job = name === "job";
    const unit = job ? 1 : 12;
    const spending = c.spending === null ? suggestedSpending(name, known) : new Decimal(c.spending);
    const length = c.length ?? suggestedLength(name, known);
    const months = length === null ? null : length * unit;
    const policies = name === "job" ? [] : plan.policies.filter((p) => p.covers.includes(name) && (p.until === null || p.until >= month));
    const ours = {
      wealth: job ? (known.reserve ?? new Decimal(0)) : wealth,
      debts: job ? new Decimal(0) : known.debts,
      insurance: policies.reduce((s, p) => s.plus(p.amount), new Decimal(0)),
    };
    const input = spending !== null && months !== null && {
      spending, months, once: new Decimal(c.once ?? 0), benefit: new Decimal(c.benefit ?? 0), benefitMonths: c.benefitLength === null ? months : c.benefitLength * unit, income: new Decimal(c.income ?? 0),
    };
    const missing = (n: ReturnType<typeof protectionNeed>) => n.need.minus(n.benefit).minus(n.income).minus(ours.wealth).plus(ours.debts).minus(ours.insurance);
    const flat = input && protectionNeed({ ...input, percent: new Decimal(0) });
    return {
      name, spending, months,
      fields: [...(spending === null ? ["o gasto por mês"] : []), ...(months === null ? ["por quantos anos"] : [])],
      unknown: [
        ...(c.benefit === null ? ["benefício público"] : []), ...(c.income === null ? ["outras rendas"] : []),
        ...(job && known.reserve === null ? ["reserva de emergência"] : []), ...(!job && plan.policies.length === 0 ? ["seguro"] : []),
      ],
      endsEarly: policies.filter((p) => months !== null && p.until !== null && p.until < addMonths(month, months)).map((p) => p.name),
      undated: policies.filter((p) => p.until === null).map((p) => p.name),
      result: input && flat ? { ...flat, ...ours, missing: missing(flat), withYield: job || known.percent === null ? null : missing(protectionNeed({ ...input, percent: known.percent })) } : null,
    };
  });
}
