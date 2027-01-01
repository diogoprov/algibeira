import { type Debt, NO_PROTECTION, type ProtectionPlan } from "@finapp/core";
import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import { type KnownForProtection, instalmentsPaid, protectionView } from "../src/protection";

// ⚠️ DADOS FICTÍCIOS e redondos.
const D = (v: number) => new Decimal(v);
const known: KnownForProtection = {
  spending: D(3000), withoutDebts: D(2000), invested: [{ name: "Conta Livre", amount: "50000" }, { name: "Previdência Teste", amount: "20000" }], lockedAccounts: ["Previdência Teste"],
  assets: [{ name: "Casa Teste", amount: "100000" }], debts: D(10000), reserve: D(6000), yearsToStop: 2, percent: null, on: "2026-12-15",
};
const death = { ...NO_PROTECTION.cases.death, length: 5 };
const withDeath = (change: Partial<ProtectionPlan> = {}, d = {}): ProtectionPlan => ({ ...NO_PROTECTION, cases: { ...NO_PROTECTION.cases, death: { ...death, ...d } }, ...change });
const text = (v: Decimal | null | undefined) => v?.toFixed(2) ?? null;
const of = (plan: ProtectionPlan, k = known) => Object.fromEntries(protectionView(plan, k).map((c) => [c.name, c]));

describe("riscos e proteção", () => {
  it("perda da renda: 12 meses do gasto com as parcelas, contra a reserva, sem rendimento", () => {
    const { job } = of(NO_PROTECTION, { ...known, percent: D(5) });
    expect([text(job!.spending), job!.months, text(job!.result!.need), text(job!.result!.wealth), text(job!.result!.debts), text(job!.result!.missing), job!.result!.withYield]).toEqual(["3000.00", 12, "36000.00", "6000.00", "0.00", "30000.00", null]);
  });

  it("invalidez e morte: a dívida sai do patrimônio, e a parcela, do gasto sugerido", () => {
    const { disability, death: d } = of(withDeath());
    // 2 anos até parar de trabalhar: 24 × 2.000. Patrimônio: só a conta livre.
    expect([text(disability!.spending), disability!.months, text(disability!.result!.need), text(disability!.result!.wealth), text(disability!.result!.debts), text(disability!.result!.missing)]).toEqual(["2000.00", 24, "48000.00", "50000.00", "10000.00", "8000.00"]);
    expect([text(d!.result!.need), text(d!.result!.missing)]).toEqual(["120000.00", "80000.00"]);
    // O gasto digitado vale como está.
    expect(text(of(withDeath({}, { spending: "1000" })).death!.result!.need)).toBe("60000.00");
  });

  it("conta travada e bem só entram se marcados", () => {
    expect(text(of(withDeath({ assets: ["Casa Teste", "Vendido"], locked: ["Previdência Teste"] })).death!.result!.wealth)).toBe("170000.00");
  });

  it("seguro: conta no caso que cobre, até vencer, e avisa se vence antes do fim", () => {
    const policy = { name: "Seguro Teste", amount: "30000", covers: ["death" as const], until: "2030-01" };
    const view = of(withDeath({ policies: [policy, { ...policy, name: "Vencido", until: "2026-11" }, { ...policy, name: "Longo", amount: "1000", until: "2031-12" }, { ...policy, name: "Sem data", amount: "500", until: null }] }));
    expect([text(view.death!.result!.insurance), text(view.death!.result!.missing), view.death!.endsEarly, view.death!.undated]).toEqual(["31500.00", "48500.00", ["Seguro Teste"], ["Sem data"]]);
    expect([text(view.disability!.result!.insurance), view.disability!.endsEarly, view.disability!.unknown]).toEqual(["0.00", [], ["benefício público", "outras rendas"]]); // informou seguros, e nenhum cobre este caso
  });

  it("com rendimento, mostra também quanto falta com ele", () => {
    const r = of(withDeath({}, { length: 1 }), { ...known, percent: D(100) }).death!.result!; // 2.000 × 8,408576 − 40.000
    expect([text(r.missing), text(r.withYield)]).toEqual(["-16000.00", "-23182.85"]);
  });

  it("diz o que falta para calcular e o que não foi informado", () => {
    const view = of(NO_PROTECTION, { ...known, spending: null, withoutDebts: null, yearsToStop: null, reserve: null });
    expect([view.job!.fields, view.disability!.fields, view.death!.fields]).toEqual([["o gasto por mês"], ["o gasto por mês", "por quantos anos"], ["o gasto por mês", "por quantos anos"]]);
    expect(view.death!.result).toBeNull();
    expect(view.job!.unknown).toEqual(["benefício público", "outras rendas", "reserva de emergência"]);
    expect(view.death!.unknown).toEqual(["benefício público", "outras rendas", "seguro"]);
    expect(of(withDeath({}, { benefit: "0", income: "0" })).death!.unknown).toEqual(["seguro"]);
    expect(of(NO_PROTECTION, { ...known, yearsToStop: 0 }).disability!.fields).toEqual(["por quantos anos"]); // já passou da idade de parar
  });

  it("parcelas pagas no mês: só das dívidas em aberto", () => {
    const debt = (name: string, open: boolean, paid: [string, string][]): Debt => ({
      id: name, name, start: "2026-01-01", quotes: [],
      installments: [...paid.map(([date, amount], i) => ({ number: i + 1, dueDate: date, amount, paid: { date, amount } })), ...(open ? [{ number: 99, dueDate: "2027-05-10", amount: "300.00", paid: null }] : [])],
    });
    const debts = [debt("Aberta", true, [["2026-09-10", "300.00"], ["2026-10-10", "300.00"], ["2026-11-10", "900.00"]]), debt("Quitada", false, [["2026-10-10", "5000.00"]])];
    expect(["2026-08", "2026-10", "2026-11"].map((m) => text(instalmentsPaid(debts, m, "2026-12-15")))).toEqual(["0.00", "300.00", "900.00"]);
  });
});
