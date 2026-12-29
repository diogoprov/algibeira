import { describe, expect, it } from "vitest";
import { typed, yearlyPortfolios } from "../src/Debts";
import type { AccountReturn, MonthRates } from "../src/netWorth";

describe("typed", () => {
  it("ponto separa milhar só em grupos de três; senão, é decimal", () => {
    expect(["6.000,00", "14,5", "6.000", "1.234.567,8", "14.5", "6000.00", " 900 "].map(typed)).toEqual(
      ["6000.00", "14.5", "6000", "1234567.8", "14.5", "6000.00", "900"],
    );
  });
  it("recusa o que é ambíguo, zero ou não é número", () => {
    expect(["1.234.56", "12.34,5", "0.500", "1,234", "0", "", "-5", "abc"].map(typed)).toEqual(Array(8).fill(null));
  });
});

describe("yearlyPortfolios", () => {
  // ⚠️ DADOS FICTÍCIOS (2098 e 2099). `percent` = acumulado no ano, como o servidor manda.
  const xp = (year: number, from: number, percents: string[]): AccountReturn => ({
    account: "XP", from: "", to: "", percent: "", cdi: null, ofCdi: null, goal: null, locked: false, byShare: false,
    months: percents.map((percent, i) => ({ month: `${year}-${String(from + i).padStart(2, "0")}`, percent })),
  });
  const yearlyPortfolio = (...args: Parameters<typeof yearlyPortfolios>) => yearlyPortfolios(...args)[0];
  const ipca = (months: string[]): MonthRates[] => months.map((month) => ({ month, cdi: null, ipca: "1", usd: null }));

  it("leva os meses fechados a 12 meses, com e sem a inflação dos mesmos meses", () => {
    const r = yearlyPortfolio([xp(2099, 1, ["2", "4.04", "50"])], ipca(["2099-01", "2099-02"]), "2099-03-15");
    expect(r).toEqual({ account: "XP", percent: "26.82", real: "12.55", from: "2099-01", to: "2099-02", months: 2 }); // 1,0404^6; ÷ 1,0201^6
    expect(yearlyPortfolio([xp(2099, 1, ["2", "4.04"])], ipca(["2099-01"]), "2099-03-15")!.real).toBeNull();
  });
  it("junta dois anos até 12 meses e para na primeira lacuna", () => {
    const last = xp(2098, 1, Array<string>(12).fill("0"));
    expect(yearlyPortfolio([last, xp(2099, 1, ["10"])], [], "2099-02-01")).toMatchObject({ percent: "10.00", from: "2098-02", to: "2099-01", months: 12 });
    expect(yearlyPortfolio([xp(2098, 1, ["1"]), xp(2099, 1, ["10"])], [], "2099-02-01")).toMatchObject({ months: 1 });
  });
  it("cada conta em separado; a que não dá para resgatar fica fora", () => {
    const list = yearlyPortfolios([xp(2099, 1, ["2"]), { ...xp(2099, 1, ["1"]), account: "Azul" }, { ...xp(2099, 1, ["2"]), account: "Previdência", locked: true }], [], "2099-03-15");
    expect(list.map((o) => [o.account, o.percent])).toEqual([["XP", "26.82"], ["Azul", "12.68"]]);
  });
});
