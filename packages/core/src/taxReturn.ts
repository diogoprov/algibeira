import { Decimal } from "decimal.js";

// Simplificada ou completa? O imposto do ano nas duas declarações, e quanto um PGBL muda. Só conta: nada aqui recomenda.

export interface TaxRules {
  year: number; // ano em que a renda foi recebida
  page: string; // onde a Receita publica
  brackets: readonly (readonly [upTo: string, percent: string, deduct: string])[];
  dependent: string;
  education: string; // limite por pessoa
  discount: string; // teto do desconto da simplificada
  relief: { full: string; fullUpTo: string; start: string; rate: string; upTo: string }; // redução da Lei 15.270/2025
}
// Receita Federal, "Tributação de 2026", conferida em 01/01/2027. Ano novo entra aqui, com a página da Receita à mão.
const RULES: readonly TaxRules[] = [{
  year: 2026, page: "https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026",
  brackets: [["29145.60", "0", "0"], ["33919.80", "7.5", "2185.92"], ["45012.60", "15", "4729.91"], ["55976.16", "22.5", "8105.85"], ["Infinity", "27.5", "10904.66"]],
  dependent: "2275.08", education: "3561.50", discount: "17640.00",
  relief: { full: "2694.15", fullUpTo: "60000", start: "8429.73", rate: "0.095575", upTo: "88200" },
}];
// Ano sem tabela publicada usa a última, e a tela avisa. null = antes da primeira regra que o app conhece.
export const taxRules = (year: number): TaxRules | null => RULES.filter((r) => r.year <= year).at(-1) ?? null;

const PENSION_PERCENT = 12; // fundo e PGBL, sobre a renda tributável
const ZERO = new Decimal(0);
const cents = (v: Decimal) => v.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
const positive = (v: Decimal) => Decimal.max(v, 0);

export interface TaxInput {
  income: Decimal; // tributável, sem o 13º
  social: Decimal; // INSS ou regime dos servidores
  withheld: Decimal;
  fund: Decimal; // previdência complementar do servidor, a parte dele
  sponsor: Decimal; // a parte do governo
  pgbl: Decimal;
  dependents: number;
  health: Decimal; // menos reembolsos
  education: Decimal;
  students: number;
}
export interface TaxDue {
  base: Decimal;
  tax: Decimal; // pela tabela
  reduction: Decimal;
  due: Decimal;
  balance: Decimal; // a pagar; negativo = a restituir
}
export interface TaxResult {
  simplified: TaxDue & { discount: Decimal };
  complete: TaxDue;
  pension: Decimal; // fundo e PGBL que dá para deduzir
  limit: Decimal; // 12% da renda
  room: Decimal; // quanto do limite sobra
  dependents: Decimal;
  health: Decimal;
  education: Decimal;
}

export function taxReturnResult(i: TaxInput, rules: TaxRules): TaxResult {
  const due = (taxable: Decimal): TaxDue => {
    const base = cents(positive(taxable));
    const [, percent, deduct] = rules.brackets.find(([upTo]) => base.lte(upTo))!;
    const tax = cents(base.times(percent).div(100).minus(deduct));
    const { full, fullUpTo, start, rate, upTo } = rules.relief;
    const relief = i.income.lte(fullUpTo) ? new Decimal(full) : i.income.lte(upTo) ? cents(new Decimal(start).minus(i.income.times(rate))) : ZERO;
    const reduction = Decimal.min(tax, positive(relief));
    return { base, tax, reduction, due: tax.minus(reduction), balance: tax.minus(reduction).minus(i.withheld) };
  };
  // A parte do servidor até o valor que o governo paga fica fora dos 12%; o que passar divide o limite com o PGBL.
  const outside = Decimal.min(i.fund, i.sponsor);
  const inside = i.fund.minus(outside).plus(i.pgbl);
  const limit = i.social.gt(0) ? cents(i.income.times(PENSION_PERCENT).div(100)) : ZERO; // só para quem contribui para a previdência oficial
  const pension = outside.plus(Decimal.min(inside, limit));
  const dependents = new Decimal(rules.dependent).times(i.dependents);
  const health = positive(i.health);
  const education = Decimal.min(positive(i.education), new Decimal(rules.education).times(i.students));
  const discount = Decimal.min(cents(i.income.times("0.2")), rules.discount);
  return {
    simplified: { discount, ...due(i.income.minus(discount)) },
    complete: due([i.social, pension, dependents, health, education].reduce((left, v) => left.minus(v), i.income)),
    pension, limit, room: positive(limit.minus(inside)), dependents, health, education,
  };
}
// O menor imposto entre as duas.
export const lowestTax = ({ simplified, complete }: TaxResult): Decimal => Decimal.min(simplified.due, complete.due);

// Tabela regressiva, em % sobre tudo o que for resgatado: cai 5 pontos a cada dois anos de aplicação, de 35% a 10%.
export const redemptionRate = (years: number): number => Math.max(10, 35 - 5 * (Math.ceil(years / 2) - 1));

// O que o usuário digitou, um por ano. null = não informado.
export interface Payer {
  name: string;
  income: string; // rendimentos tributáveis, com férias e sem 13º
  repaid: string | null; // devolvido ao empregador, como a reposição ao erário
  social: string | null;
  withheld: string | null;
  health: string | null; // plano de saúde descontado do salário
  healthBack: string | null; // ressarcimento do plano, pago no salário
}
export interface TaxReturn {
  payers: Payer[];
  fund: string | null;
  sponsor: string | null;
  pgbl: string | null; // já aplicado no ano
  dependents: number | null;
  students: number | null;
  excluded: string[]; // pagamentos de saúde e escola que não valem na declaração
  others: Record<string, string>; // receita sem informe de salário: "all", "none" ou a parte tributável; fora daqui = falta revisar
  extra: string | null; // PGBL a simular
  years: number | null; // até o resgate
}
export const NO_TAX_RETURN: TaxReturn = { payers: [], fund: null, sponsor: null, pgbl: null, dependents: null, students: null, excluded: [], others: {}, extra: null, years: null };

// O que impede usar os dados, em palavras; null = nada. Campo por preencher não é erro.
export function taxReturnProblem({ payers, fund, sponsor, pgbl, dependents, students, excluded, others, extra, years }: TaxReturn): string | null {
  const amount = (v: string | null) => v === null || /^\d{1,12}(\.\d{1,2})?$/.test(v);
  for (const { name, income, repaid, social, withheld, health, healthBack } of payers) {
    if (name.trim() === "" || name.length > 60) return "Dê um nome de até 60 letras a cada fonte pagadora.";
    if (payers.filter((p) => p.name.trim() === name.trim()).length > 1) return `${name} aparece duas vezes. Junte os valores ou mude o nome.`;
    if (![income, repaid, social, withheld, health, healthBack].every(amount)) return `${name}: use valores como 1.234,00.`;
    if (new Decimal(repaid ?? 0).gt(income)) return `${name}: o valor devolvido é maior que a renda.`;
  }
  if (![fund, sponsor, pgbl, extra].every(amount)) return "Previdência: use valores como 1.234,00.";
  if (!Object.values(others).every((v) => v === "all" || v === "none" || amount(v))) return "Outras receitas: use valores como 1.234,00.";
  if (![dependents, students].every((v) => v === null || (Number.isInteger(v) && v >= 0 && v <= 20))) return "Dependentes e estudantes: use um número inteiro, de 0 a 20.";
  if (years !== null && !(Number.isInteger(years) && years >= 1 && years <= 80)) return "Resgate: use um número inteiro de anos, de 1 a 80.";
  if (new Set(excluded).size !== excluded.length || excluded.includes("")) return "Confira a lista de saúde e escola.";
  return null;
}
