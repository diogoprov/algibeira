import { describe, expect, it } from "vitest";
import { accumulated, againstGoal, assetsAndDebts, assetTotal, netWorth, nextInstalment, ownedAndOwed, returnSeries } from "../src/netWorth";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const b = (account: string, month: string, amount: string) => ({ account, month, asOf: `${month}-28`, amount });

describe("netWorth", () => {
  it("soma investimentos e contas do mesmo mês", () => {
    const n = netWorth("100.10", "2099-02", [b("Conta A", "2099-01", "9"), b("Conta A", "2099-02", "0.20"), b("Conta B", "2099-02", "-5")]);
    expect(n).toMatchObject({ total: "95.3", missing: [] });
    expect(n.parts.map((p) => p.name)).toEqual(["Investimentos", "Conta A", "Conta B"]);
  });

  it("conta sem saldo no mês: sem total, e diz qual falta", () => {
    expect(netWorth("100", "2099-02", [b("Conta A", "2099-02", "1"), b("Conta B", "2099-01", "1")])).toMatchObject({ total: null, missing: ["Conta B"] });
    expect(netWorth("100", "2099-02", []).total).toBeNull();
  });
});

describe("topo de Dívidas e bens", () => {
  const debt = (name: string, dates: [string, boolean][]) => ({
    id: name, name, start: "2099-01-01", quotes: [],
    installments: dates.map(([dueDate, paid], i) => ({ number: i + 1, dueDate, amount: `${i + 1}00.00`, paid: paid ? { date: "2099-01-15", amount: "1.00" } : null })),
  });
  it("bens: o último valor de cada um até a data", () => {
    const values = [{ name: "Casa", asOf: "2099-01-01", amount: "100" }, { name: "Casa", asOf: "2099-02-01", amount: "120.5" }, { name: "Casa", asOf: "2099-09-01", amount: "999" }, { name: "Carro", asOf: "2099-01-01", amount: "10" }];
    expect(assetTotal(values, "2099-03-01")).toBe("130.50");
    expect(assetTotal([], "2099-03-01")).toBe("0.00");
  });
  it("próxima parcela: a que vence primeiro entre as abertas; vencida também conta", () => {
    const debts = [debt("A", [["2099-02-10", true], ["2099-05-10", false]]), debt("B", [["2099-04", false]])];
    expect(nextInstalment(debts, "2099-04-20")).toEqual({ debt: "B", dueDate: "2099-04", amount: "100.00" });
    expect(nextInstalment(debts.slice(0, 1), "2099-02-20")).toEqual({ debt: "A", dueDate: "2099-05-10", amount: "200.00" });
    expect(nextInstalment([], "2099-02-20")).toBeNull();
  });
});

describe("assetsAndDebts", () => {
  const debt = {
    id: "d", name: "Amigo", start: "2099-02-01", quotes: [],
    installments: [{ number: 1, dueDate: "2099-05", amount: "30.00", paid: { date: "2099-05-02", amount: "30.00" } }],
  };
  const car = [{ name: "Carro", asOf: "2099-03-31", amount: "90.00" }, { name: "Carro", asOf: "2099-01-31", amount: "100.00" }];
  it("usa o último valor até a data, e a dívida só enquanto existe", () => {
    expect(assetsAndDebts(car, [debt], "2099-01-15")).toEqual([]);
    expect(assetsAndDebts(car, [debt], "2099-02-28")).toEqual([{ name: "Carro", amount: "100.00" }, { name: "Dívida: Amigo", amount: "-30.00" }]);
    expect(assetsAndDebts(car, [debt], "2099-05-31")).toEqual([{ name: "Carro", amount: "90.00" }]);
  });
  it("fatura em aberto entra negativa, com o vencimento", () => {
    expect(assetsAndDebts([], [], "2099-01-15", [{ account: "Cartão X", dueDate: "2099-02-10", amount: "12.30" }])).toEqual([
      { name: "Fatura: Cartão X (10/02)", amount: "-12.30" },
    ]);
  });
  it("entra na soma do patrimônio", () => {
    expect(netWorth("100", "2099-02", [b("Conta A", "2099-02", "1")], assetsAndDebts(car, [debt], "2099-02-28")).total).toBe("171");
  });
});

describe("accumulated", () => {
  it("juros compostos", () => expect(accumulated(["10", "10"])).toBe("21.00"));
  it("sem meses: sem valor", () => expect(accumulated([])).toBeNull());
});

describe("returnSeries", () => {
  const rate = (month: string, cdi: string | null, ipca: string | null) => ({ month, cdi, ipca, usd: null });
  const xp = { account: "XP", from: "", to: "", percent: "", cdi: null, ofCdi: null, goal: null, locked: false, byShare: false, months: [{ month: "2099-01", percent: "3.00" }, { month: "2099-03", percent: "4.00" }] };

  it("acumula CDI e IPCA, para na lacuna e deixa o mês aberto de fora", () => {
    const rates = [rate("2099-01", "10", "1"), rate("2099-02", "10", null), rate("2099-03", "5", "1")];
    const s = returnSeries(2099, "2099-03", [xp], rates).map((x) => [x.name, ...x.points.slice(0, 4)]);
    expect(s).toEqual([
      ["CDI", "10.00", "21.00", null, null],
      ["IPCA", "1.00", null, null, null],
      ["XP", "3.00", null, null, null],
    ]);
  });

  it("meta da conta: IPCA + juro real do ano, proporcional aos meses; sem a taxa do ano, sem meta", () => {
    const months = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));
    const pension = (y: number, goal: string | null) => ({ ...xp, account: "Previdência", goal, months: months.map((m) => ({ month: `${y}-${m}`, percent: "16.00" })) });
    const zero = (y: number) => months.map((m) => rate(`${y}-${m}`, null, m === "01" ? "10" : "0"));
    const s = returnSeries(2098, "2099-01", [xp, pension(2098, "5.00")], zero(2098));
    expect(s.find((x) => x.name === "Meta Previdência")!.points.at(-1)).toBe("15.50"); // 1,10 × 1,05
    expect(againstGoal(s, "XP")).toBeNull();
    expect(againstGoal(s, "Previdência")).toEqual({ month: 12, percent: "16.00", goal: "15.50", difference: "0.50" });
    expect(againstGoal(returnSeries(2099, "2100-01", [pension(2099, null)], zero(2099)), "Previdência")).toBeNull();
  });

  it("série sem nenhum dado não aparece", () => expect(returnSeries(2099, "2099-03", [], [])).toEqual([]));
});

describe("ownedAndOwed", () => {
  it("separa o que se tem do que se deve; conta negativa é dívida", () => {
    expect(ownedAndOwed([{ name: "A", amount: "100.10" }, { name: "Conta", amount: "-5" }, { name: "Dívida: B", amount: "-30.05" }])).toEqual({ owned: "100.1", owed: "35.05" });
  });
});
