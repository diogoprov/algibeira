import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import { type CasePlan, NO_PROTECTION, type ProtectionPlan, protectionNeed, protectionProblem } from "../src/protection.js";

// ⚠️ DADOS FICTÍCIOS.
const D = (v: string | number) => new Decimal(v);
const rounded = (r: ReturnType<typeof protectionNeed>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.toFixed(2)]));

describe("riscos e proteção", () => {
  const base = { spending: D(1000), months: 12, once: D(0), benefit: D(0), benefitMonths: 12, income: D(0), percent: D(0) };

  it("sem rendimento, soma os meses; benefício que acaba antes e renda que continua cobrem só o gasto", () => {
    // Meses 1 a 6: 400 do benefício e 600 dos 700 de renda. Meses 7 a 12: 700 de renda. Mais 500 de uma vez.
    expect(rounded(protectionNeed({ ...base, once: D(500), benefit: D(400), benefitMonths: 6, income: D(700) }))).toEqual({ need: "12500.00", benefit: "2400.00", income: "7800.00" });
    // O que passa do gasto num mês não paga outro.
    expect(rounded(protectionNeed({ ...base, benefit: D(5000), benefitMonths: 3, income: D(900) }))).toEqual({ need: "12000.00", benefit: "3000.00", income: "8100.00" });
    // Benefício mais longo que o período conta só até o fim dele.
    expect(rounded(protectionNeed({ ...base, benefit: D(100), benefitMonths: 600 }))).toEqual({ need: "12000.00", benefit: "1200.00", income: "0.00" });
  });

  it("com rendimento, precisa de menos dinheiro hoje", () => {
    // Dinheiro que dobra em um ano: 0,5 / (2^(1/12) − 1) = 8,408576 meses de gasto. O gasto de uma vez é hoje.
    expect(rounded(protectionNeed({ ...base, percent: D(100), once: D(500) }))).toMatchObject({ need: "8908.58" });
  });

  it("recusa o que não dá para usar, e campo vazio não é erro", () => {
    const empty = NO_PROTECTION;
    expect(protectionProblem(empty)).toBeNull();
    const job = (change: Partial<CasePlan>): ProtectionPlan => ({ ...empty, cases: { ...empty.cases, job: { ...empty.cases.job, ...change } } });
    const death = (change: Partial<CasePlan>): ProtectionPlan => ({ ...empty, cases: { ...empty.cases, death: { ...empty.cases.death, ...change } } });
    const policy = { name: "Seguro Teste", amount: "1000", covers: ["death" as const], until: null };
    expect(protectionProblem(job({ spending: "1000.00", length: 120, benefit: "0", benefitLength: 3, income: "10", once: "5" }))).toBeNull();
    expect(protectionProblem({ ...empty, policies: [{ ...policy, until: "2099-05", covers: ["death", "disability"] }] })).toBeNull();
    expect(protectionProblem(job({ length: 121 }))).toMatch(/Perda da renda.*1 a 120/);
    expect(protectionProblem(death({ length: 1.5 }))).toMatch(/Morte.*1 a 80/);
    expect(protectionProblem(death({ spending: "abc" }))).toMatch(/Morte.*1\.234,00/);
    expect(protectionProblem(death({ benefitLength: 3 }))).toMatch(/valor do benefício/);
    expect(protectionProblem(death({ benefit: "10", benefitLength: 0 }))).toMatch(/1 a 80/);
    expect(protectionProblem({ ...empty, policies: [{ ...policy, name: " " }] })).toMatch(/nome/);
    expect(protectionProblem({ ...empty, policies: [{ ...policy, amount: "0" }] })).toMatch(/Seguro Teste.*1\.234,00/);
    expect(protectionProblem({ ...empty, policies: [{ ...policy, covers: [] }] })).toMatch(/Seguro Teste.*morte/);
    expect(protectionProblem({ ...empty, policies: [{ ...policy, until: "2099-13" }] })).toMatch(/Seguro Teste.*05\/2035/);
    expect(protectionProblem({ ...empty, assets: ["Casa", "Casa"] })).toMatch(/patrimônio/);
  });
});
