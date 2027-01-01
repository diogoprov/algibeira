import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import { NO_TAX_RETURN, redemptionRate, type TaxInput, taxReturnProblem, taxReturnResult, taxRules } from "../src/taxReturn.js";

// ⚠️ DADOS FICTÍCIOS. As regras são as de 2026, da Receita Federal.
const D = (v: string | number) => new Decimal(v);
const rules = taxRules(2026)!;
const base: TaxInput = { income: D(100000), social: D(10000), withheld: D(0), fund: D(0), sponsor: D(0), pgbl: D(0), dependents: 0, health: D(0), education: D(0), students: 0 };
const result = (change: Partial<TaxInput>) => taxReturnResult({ ...base, ...change }, rules);

describe("imposto na declaração", () => {
  it("usa a regra do ano; sem tabela nova, a última, e diz de que ano ela é", () => {
    expect(taxRules(2026)).toMatchObject({ year: 2026 });
    expect(taxRules(2027)).toMatchObject({ year: 2026 });
    expect(taxRules(2025)).toBeNull();
  });

  // Perguntas e Respostas IRPF 2026, fundo de servidor público: os três exemplos resolvidos, com renda de R$ 100.000,00.
  // A última coluna é o que a Receita diz que dá para deduzir. O Fapi entra junto com o PGBL.
  it.each([[8000, 8000, 10000, "18000.00"], [6500, 7500, 10000, "17500.00"], [6500, 7500, 12000, "18500.00"]])(
    "patrocinador %d, servidor %d e PGBL %d: exemplo da Receita", (sponsor, fund, pgbl, expected) => {
      expect(result({ sponsor: D(sponsor), fund: D(fund), pgbl: D(pgbl) }).pension.toFixed(2)).toBe(expected);
    });

  it("compara as duas declarações", () => {
    // Simplificada: 20% dariam 20.000, acima do teto de 17.640. 82.360 × 27,5% − 10.904,66.
    // Completa: 100.000 − 10.000 − 2 × 2.275,08 − 5.000 − 3.561,50 = 76.888,34; × 27,5% − 10.904,66.
    const r = result({ dependents: 2, health: D(5000), education: D(9000), students: 1, withheld: D(11000) });
    expect([r.simplified.discount, r.simplified.base, r.simplified.due, r.simplified.balance].map((v) => v.toFixed(2))).toEqual(["17640.00", "82360.00", "11744.34", "744.34"]);
    expect([r.dependents, r.education, r.complete.base, r.complete.due, r.complete.balance].map((v) => v.toFixed(2))).toEqual(["4550.16", "3561.50", "76888.34", "10239.63", "-760.37"]);
  });

  it("aplica a redução do imposto para rendas até R$ 88.200,00", () => {
    // 60.000: a redução zera o imposto da simplificada, 48.000 × 22,5% − 8.105,85 = 2.694,15.
    expect(result({ income: D(60000) }).simplified).toMatchObject({ tax: D("2694.15"), reduction: D("2694.15"), due: D(0) });
    // 70.000: 56.000 × 27,5% − 10.904,66 = 4.495,34, menos 8.429,73 − 0,095575 × 70.000 = 1.739,48.
    expect(result({ income: D(70000) }).simplified.due.toFixed(2)).toBe("2755.86");
    expect(result({ income: D(88200.01) }).simplified.reduction.toFixed(2)).toBe("0.00");
    expect(result({ income: D(20000) }).simplified.due.toFixed(2)).toBe("0.00"); // nunca fica negativo
  });

  it("mostra quanto cabe em 12% da renda, e exige contribuição à previdência oficial", () => {
    expect(result({ pgbl: D(5000), fund: D(3000), sponsor: D(2000) })).toMatchObject({ limit: D(12000), room: D(6000) });
    expect(result({ pgbl: D(20000) })).toMatchObject({ room: D(0), pension: D(12000) });
    expect(result({ pgbl: D(5000), social: D(0) })).toMatchObject({ room: D(0), pension: D(0) });
  });

  it("reembolso maior que o gasto não aumenta a renda", () => {
    expect(result({ health: D(-500), education: D(-1), students: 1 })).toMatchObject({ health: D(0), education: D(0) });
  });

  it("imposto no resgate, tabela regressiva: muda depois de cada dois anos", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 40].map(redemptionRate)).toEqual([35, 35, 30, 30, 25, 25, 20, 20, 15, 15, 10, 10]);
  });

  it("recusa o que não dá para usar, e campo vazio não é erro", () => {
    const payer = { name: "Empresa Teste", income: "50000.00", repaid: null, social: "5000", withheld: null, health: null, healthBack: null };
    const ok = { ...NO_TAX_RETURN, payers: [payer] };
    expect(taxReturnProblem(NO_TAX_RETURN)).toBeNull();
    expect(taxReturnProblem({ ...ok, others: { a: "all", b: "none", c: "10.50" }, dependents: 0, students: 2, extra: "100", years: 10 })).toBeNull();
    expect(taxReturnProblem({ ...ok, payers: [{ ...payer, name: " " }] })).toMatch(/nome/);
    expect(taxReturnProblem({ ...ok, payers: [payer, payer] })).toMatch(/duas vezes/);
    expect(taxReturnProblem({ ...ok, payers: [{ ...payer, social: "x" }] })).toMatch(/Empresa Teste.*1\.234,00/);
    expect(taxReturnProblem({ ...ok, payers: [{ ...payer, repaid: "50000.01" }] })).toMatch(/Empresa Teste.*devolvido/);
    expect(taxReturnProblem({ ...ok, fund: "-1" })).toMatch(/1\.234,00/);
    expect(taxReturnProblem({ ...ok, dependents: 1.5 })).toMatch(/inteiro/);
    expect(taxReturnProblem({ ...ok, years: 0 })).toMatch(/anos/);
    expect(taxReturnProblem({ ...ok, others: { a: "talvez" } })).toMatch(/1\.234,00/);
    expect(taxReturnProblem({ ...ok, excluded: ["a", "a"] })).toMatch(/saúde e escola/);
  });
});
