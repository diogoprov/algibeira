import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import { lifeCycle, lifeFlows, type LifeInput } from "../src/lifeCycle.js";
import { withdrawal } from "../src/retirement.js";

// ⚠️ Números inventados e pequenos, para conferir à mão.
const D = (v: number | string) => new Decimal(v);
const base: Omit<LifeInput, "balance"> = { spending: D(10), work: D(15), stop: 3, until: 6, pension: D(4), pensionFrom: 4, changes: [] };
const text = (v: Decimal[]) => v.map(String).join(" ");
const life = (change: Partial<typeof base>, balance = 6, percent = 0) => lifeCycle(D(balance), D(percent), lifeFlows({ ...base, ...change }));

describe("renda e despesa por mês", () => {
  it("o trabalho acaba ao parar e a aposentadoria começa na idade dela", () => {
    const f = lifeFlows(base);
    expect([text(f.income), text(f.expense), text(f.once)]).toEqual(["15 15 15 0 4 4", "10 10 10 10 10 10", "0 0 0 0 0 0"]);
  });
  it("cada mudança vale a partir do seu mês; a do trabalho para junto com ele", () => {
    const f = lifeFlows({ ...base, changes: [
      { at: 1, kind: "expense", amount: D(-2) }, { at: 2, kind: "expense", amount: D(1) }, { at: 2, kind: "work", amount: D(-5) },
      { at: 3, kind: "other", amount: D(7) }, { at: 5, kind: "once", amount: D(100) }, { at: 0, kind: "once", amount: D(-1) },
    ] });
    expect([text(f.income), text(f.expense), text(f.once)]).toEqual(["15 15 10 7 11 11", "10 8 9 9 9 9", "-1 0 0 0 0 100"]);
  });
  it("mudança que já passou não conta", () => {
    expect(lifeFlows({ ...base, changes: [{ at: -1, kind: "expense", amount: D(-2) }, { at: -1, kind: "once", amount: D(9) }] })).toEqual(lifeFlows(base));
  });
});

describe("patrimônio", () => {
  it("sobe até parar, desce depois e não fica negativo", () => {
    const l = life({}); // 6 + 5 + 5 + 5 = 21; −10 = 11; −6 = 5; −6 não cabe
    expect([text(l.wealth), l.out]).toEqual(["6 11 16 21 11 5 0", 5]);
    expect(life({}, 7).out).toBeNull(); // sobra zero, mas paga tudo
  });
  it("guarda o primeiro mês sem dinheiro, mesmo que ele volte", () => {
    const l = life({ changes: [{ at: 5, kind: "once", amount: D(50) }] }, 0); // 15; 5; −1 → 0; +4 + 50 − 10 = 44
    expect([text(l.wealth), l.out]).toEqual(["0 5 10 15 5 0 44", 4]);
  });
  it("na teoria, a despesa é igual todo mês e o dinheiro acaba no último", () => {
    const l = life({}); // (6 + 45 + 8) ÷ 6
    expect(l.theory.expense.toFixed(6)).toBe("9.833333");
    expect(l.theory.wealth.at(-1)!.abs().lt("1e-12")).toBe(true);
    const r = life({}, 6, 5);
    expect(r.theory.wealth.at(-1)!.abs().lt("1e-12")).toBe(true);
    expect(r.theory.expense.gt(l.theory.expense)).toBe(true);
  });
  it("na teoria, quem vai ganhar mais depois se endivida antes", () => {
    const l = life({ work: D(0), pensionFrom: 0, pension: D(0), changes: [{ at: 5, kind: "once", amount: D(60) }] }, 0);
    expect(text(l.theory.wealth)).toBe("0 -10 -20 -30 -40 -50 0");
  });
  it("com juro, bate com a calculadora de retirada", () => {
    // 12% em 12 meses: 100 vira 112, sem nada entrar.
    const still = lifeCycle(D(100), D(12), lifeFlows({ ...base, spending: D(0), work: D(0), pension: D(0), until: 12 }));
    expect(still.wealth.at(-1)!.toFixed(8)).toBe("112.00000000");
    const w = withdrawal({ balance: D(1000), monthly: D(50), percent: D(4), stop: 60, until: 120 });
    const l = lifeCycle(D(1000), D(4), lifeFlows({ spending: D(30), work: D(80), stop: 60, until: 120, pension: D(0), pensionFrom: 0, changes: [] }));
    expect(l.wealth[60]!.toFixed(8)).toBe(w.wealth.toFixed(8));
    // Só com o patrimônio, sem trabalhar, a despesa constante da teoria é a retirada até o fim.
    const only = lifeCycle(w.wealth, D(4), lifeFlows({ spending: D(30), work: D(0), stop: 0, until: 60, pension: D(0), pensionFrom: 0, changes: [] }));
    expect(only.theory.expense.toFixed(8)).toBe(w.spend.toFixed(8));
  });
});
