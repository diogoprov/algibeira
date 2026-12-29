import { type Category, money, sum } from "@finapp/core";
import { Decimal } from "decimal.js";
import type { BudgetResponse } from "./grid";
import type { AccountReturn } from "./netWorth";

// Grau de independência financeira da planilha do Cerbasi: renda dos investimentos ÷ despesas fixas.
// A planilha estima a renda por saldo − aplicação − saldo anterior. Aqui ela é saldo anterior ×
// rentabilidade medida: contribuição à FUNPRESP e transferência de ativos não estão em Aplicações e
// virariam renda. Conta sem rentabilidade medida fica fora.

// Custo fixo é escolha do usuário, em Ajustes.
export const isFixed = (c: Category) => c.kind === "expense" && c.fixed;

export interface FreedomMonth {
  month: number;
  income: string | null;
  fixed: string | null;
  degree: string | null; // % no mês, 1 casa; perda conta como 0, como na planilha
  toDate: string | null; // % acumulado no ano até o mês
}

export interface Freedom {
  months: FreedomMonth[];
  total: { income: string; fixed: string; degree: string; from: number; to: number } | null;
}

const percent = (income: Decimal, fixed: Decimal) => Decimal.max(0, income.div(fixed).times(100)).toFixed(1);

// Só meses fechados (antes de `current`, AAAA-MM), com despesa toda realizada e saldo e
// rentabilidade de todas as contas medidas. `previous` é o ano anterior: janeiro parte do saldo de dezembro.
export function financialFreedom(data: BudgetResponse, current: string, returns: readonly AccountReturn[], previous: BudgetResponse | null = null): Freedom {
  const cat = new Map(data.categories.map((c) => [c.id, c]));
  const key = (m: number) => `${data.year}-${String(m).padStart(2, "0")}`;
  const balance = (account: string, m: number) =>
    (m === 0 ? (previous?.cells ?? []) : data.cells).find((c) => c.month === (m || 12) && c.status === "realized" && cat.get(c.categoryId)?.kind === "investBalance" && cat.get(c.categoryId)?.name === account);
  // O servidor manda o acumulado no ano; a rentabilidade do mês é a razão entre dois acumulados.
  const factor = (r: AccountReturn, m: number) => {
    if (m === 0) return new Decimal(1); // o acumulado começa em janeiro
    const p = r.months.find((x) => x.month === key(m))?.percent;
    return p === undefined ? null : new Decimal(p).div(100).plus(1);
  };

  let [income, fixed] = [new Decimal(0), new Decimal(0)];
  const used: number[] = [];
  const months = Array.from({ length: 12 }, (_, i): FreedomMonth => {
    const month = i + 1;
    const none = { month, income: null, fixed: null, degree: null, toDate: null };
    const expenses = data.cells.filter((c) => c.month === month && cat.get(c.categoryId)?.kind === "expense");
    if (key(month) >= current || returns.length === 0 || expenses.some((c) => c.status === "projected")) return none;
    const earned = returns.map((r) => {
      const [before, prior, now] = [balance(r.account, month - 1), factor(r, month - 1), factor(r, month)];
      return before && prior && now ? now.div(prior).minus(1).times(before.amount) : null;
    });
    const spent = sum(expenses.filter((c) => isFixed(cat.get(c.categoryId)!)).map((c) => money(c.amount, c.currency)), "BRL").amount;
    if (earned.includes(null) || spent.lte(0)) return none;
    const gain = earned.reduce<Decimal>((s, e) => s.plus(e!), new Decimal(0));
    income = income.plus(gain);
    fixed = fixed.plus(spent);
    used.push(month);
    return { month, income: gain.toFixed(2), fixed: spent.toString(), degree: percent(gain, spent), toDate: percent(income, fixed) };
  });
  return {
    months,
    total: used.length === 0 ? null : { income: income.toFixed(2), fixed: fixed.toString(), degree: percent(income, fixed), from: used[0]!, to: used.at(-1)! },
  };
}
