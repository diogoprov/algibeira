import { readFileSync } from "node:fs";
import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import { type Debt, debtBalance, newDebt, parseDebt, payoffRate, payoffValue, simulatePrepayment, withPayment, withQuote } from "../src/debts.js";

// ⚠️ DADOS FICTÍCIOS (2098 em diante): 24 parcelas de 1.000,00, a última com 10.000 de residual, a 10% ao ano.
// As cotações foram calculadas fora do app: parcela ÷ 1,10 ^ (dias ÷ 365).
const due = (n: number) => new Date(Date.UTC(2098, 7 + n, 24)).toISOString().slice(0, 10);
const car: Debt = {
  id: "carro", name: "Carro", start: "2098-08-20",
  installments: Array.from({ length: 24 }, (_, k) => ({
    number: k + 1, dueDate: due(k + 1), amount: k === 23 ? "11000.00" : "1000.00",
    paid: k === 22 ? { date: "2098-08-25", amount: "833.38" } : null,
  })),
  quotes: [{ number: 5, payDate: "2098-12-21", amount: "991.16" }, { number: 24, payDate: "2098-12-21", amount: "9377.83" }],
};
const friend: Debt = {
  id: "amigo", name: "Amigo", start: "2099-01-10", quotes: [],
  installments: [{ number: 1, dueDate: "2099-05", amount: "100.00", paid: null }, { number: 2, dueDate: "2099-06", amount: "50.00", paid: null }],
};

describe("quitação antecipada", () => {
  const rate = payoffRate(car)!;
  it("taxa implícita de 10% ao ano", () => expect(rate.times(100).toFixed(2)).toBe("10.00"));
  it.each([[5, "991.16"], [9, "960.58"], [17, "901.06"], [22, "866.22"], [24, "9377.83"]])(
    "reproduz a cotação da parcela %i com até 5 centavos", (n, quote) => {
      const value = payoffValue(car.installments[n - 1]!, rate, "2098-12-21");
      expect(value.minus(quote).abs().lte("0.05")).toBe(true);
    });
  it("reproduz a parcela 23, paga por 833,38 em 25/08/2098", () => {
    expect(payoffValue(car.installments[22]!, rate, "2098-08-25").minus("833.38").abs().lte("0.05")).toBe(true);
  });
  it("vencida: valor contratual", () => expect(payoffValue(car.installments[0]!, rate, "2098-12-21").toFixed(2)).toBe("1000.00"));
});

describe("debtBalance", () => {
  it("antes do começo não há dívida; parcela paga depois da data ainda está em aberto", () => {
    expect(debtBalance(car, "2098-08-19")).toMatchObject({ nominal: "0.00", payoff: "0.00" });
    expect(debtBalance(car, "2098-08-24").open).toHaveLength(24);
    expect(debtBalance(car, "2098-08-25").open).toHaveLength(23);
  });
  it("sem cotação, quitar custa a soma das parcelas", () => {
    expect(debtBalance(friend, "2099-02-01")).toMatchObject({ nominal: "150.00", payoff: "150.00" });
  });
});

describe("simulatePrepayment", () => {
  const on = "2098-12-28";
  it("paga da última para a primeira o que cabe, sem passar do valor", () => {
    const s = simulatePrepayment(car, on, "2000", "14");
    expect(s.numbers).toEqual([22, 21]);
    expect(new Decimal(s.cost).lte(2000)).toBe(true);
    expect(new Decimal(s.cost).plus(s.saved).toFixed(2)).toBe("2000.00");
  });
  it("no ponto de equilíbrio, investir rende o mesmo que o desconto", () => {
    const s = simulatePrepayment(car, on, "2000", "14");
    const even = simulatePrepayment(car, on, "2000", s.breakEven!);
    expect(new Decimal(even.earned).minus(s.saved).abs().lte("0.50")).toBe(true); // taxa com 2 casas
    expect(new Decimal(s.breakEven!).gt("10.00")).toBe(true); // o IR exige render mais que a taxa da dívida
  });
  it("valor menor que qualquer parcela: nada a pagar", () => {
    expect(simulatePrepayment(car, on, "100", "14")).toMatchObject({ numbers: [], cost: "0.00", saved: "0.00", breakEven: null });
  });
});

describe("parseDebt", () => {
  it("lê o que foi escrito", () => expect(parseDebt(JSON.stringify(car))).toEqual(car));
  it("recusa valor sem centavos, parcela repetida, mês sem dia com cotação e cotação sem parcela", () => {
    const bad = (change: Partial<Debt>) => () => parseDebt(JSON.stringify({ ...car, ...change }));
    const [first] = car.installments;
    expect(bad({ installments: [{ ...first!, amount: "10" }] })).toThrow("parcela 1");
    expect(bad({ quotes: [], installments: [first!, first!] })).toThrow("repetida");
    expect(bad({ installments: [{ ...first!, dueDate: "2098-09" }] })).toThrow("parcela 1");
    expect(bad({ quotes: [{ number: 99, payDate: "2098-12-21", amount: "1.00" }] })).toThrow("cotação da parcela 99");
  });
});

// Golden (dado real, fora do git): contrato e cotações do credor em FINAPP_AMOSTRAS/esperado.json.
const samples = process.env.FINAPP_AMOSTRAS;
it.skipIf(!samples)("cotações reais: reproduz cada uma com até 5 centavos", () => {
  const { debt } = JSON.parse(readFileSync(`${samples}/esperado.json`, "utf8")) as { debt: { contract: unknown; rate: string; quotedOn: string; quotes: [number, string][] } };
  const real = parseDebt(JSON.stringify(debt.contract));
  const rate = payoffRate(real)!;
  expect(rate.times(100).toFixed(2)).toBe(debt.rate);
  const near = (n: number, on: string, amount: string) => expect(payoffValue(real.installments[n - 1]!, rate, on).minus(amount).abs().lte("0.05")).toBe(true);
  for (const [n, amount] of debt.quotes) near(n, debt.quotedOn, amount);
  for (const i of real.installments) if (i.paid) near(i.number, i.paid.date, i.paid.amount);
});

describe("cadastro pela tela", () => {
  // ⚠️ DADOS FICTÍCIOS (ano 2099).
  const input = { name: " Meu  carro ", start: "2098-12-20", first: "2099-01-31", count: 4, amount: "100.00", paid: 1 };
  const on = "2099-02-15";
  const make = (over = {}) => newDebt("x", { ...input, ...over }, on);

  it("parcelas iguais e mensais; dia 31 cai no fim dos meses curtos; as já pagas entram pagas", () => {
    const d = make();
    expect(d.name).toBe("Meu carro");
    expect(d.installments.map((i) => i.dueDate)).toEqual(["2099-01-31", "2099-02-28", "2099-03-31", "2099-04-30"]);
    expect(d.installments.map((i) => i.paid)).toEqual([{ date: "2099-01-31", amount: "100.00" }, null, null, null]);
    expect(parseDebt(JSON.stringify(d))).toEqual(d);
    expect(debtBalance(d, on).payoff).toBe("300.00");
    expect(make({ first: "2098-12-30", count: 2, paid: 0 }).installments[1]!.dueDate).toBe("2099-01-30");
  });
  it("recusa dados que não fecham", () => {
    const bad: [object, string][] = [[{ name: " " }, "nome"], [{ start: "2099-02-31" }, "datas"], [{ start: "2099-02-01" }, "antes"], [{ count: 0 }, "parcelas"], [{ count: 1.5 }, "parcelas"], [{ amount: "0.00" }, "valor"], [{ paid: 5 }, "total"], [{ paid: 2 }, "futuro"]];
    for (const [over, message] of bad) expect(() => make(over)).toThrow(message);
  });
  it("pagar e desfazer", () => {
    const paid = withPayment(make(), 4, { date: "2099-02-10", amount: "95.00" }, on);
    expect(debtBalance(paid, on)).toMatchObject({ payoff: "200.00" });
    expect(withPayment(paid, 4, null, on)).toEqual(make());
    expect(() => withPayment(make(), 9, null, on)).toThrow("não existe");
    expect(() => withPayment(make(), 2, { date: "2099-02-16", amount: "1.00" }, on)).toThrow("futura");
    expect(() => withPayment(make(), 2, { date: "2098-01-01", amount: "1.00" }, on)).toThrow("contrato");
  });
  it("cotação dá a taxa; a do mesmo dia é trocada", () => {
    const once = withQuote(make(), { number: 4, payDate: on, amount: "90.00" });
    expect(payoffRate(once)!.gt(0)).toBe(true);
    expect(withQuote(once, { number: 4, payDate: on, amount: "95.00" }).quotes).toEqual([{ number: 4, payDate: on, amount: "95.00" }]);
    expect(() => withQuote(make(), { number: 4, payDate: on, amount: "100.00" })).toThrow("menor");
    expect(() => withQuote(make(), { number: 4, payDate: "2099-04-30", amount: "90.00" })).toThrow("anterior");
    const noDay = { ...make(), installments: [{ number: 1, dueDate: "2099-05", amount: "10.00", paid: null }] };
    expect(() => withQuote(noDay, { number: 1, payDate: on, amount: "9.00" })).toThrow("dia de cada");
  });
});
