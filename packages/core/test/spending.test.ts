import { describe, expect, it } from "vitest";
import type { BudgetCell } from "../src/budget.js";
import { findCategory } from "../src/categories.js";
import { money } from "../src/money.js";
import { categorySpending, itemizedMonths, repeatedCharges, type ReviewTransaction, reviewSpending, unusualMonths } from "../src/spending.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const food = findCategory("expense", "Supermercado").id;
const t = (date: string, amount: string, description = "SERVIÇO", over: Partial<ReviewTransaction> = {}): ReviewTransaction => ({
  account: "Cartão", date, cashDate: `${date.slice(0, 7)}-28`, amount: money(amount, "BRL"), description, bankDescription: null, categoryId: food, installment: null, ...over,
});
const subs = (list: ReviewTransaction[], on = "2099-05-10") => reviewSpending(list, on).subscriptions;
const three = (amounts: [string, string, string]) => amounts.map((a, i) => t(`2099-0${i + 1}-05`, a));

describe("cobranças mensais", () => {
  it("três meses seguidos com até 10% de variação; o custo é o da última", () => {
    expect(subs(three(["10", "10", "11"]))).toMatchObject([{ name: "SERVIÇO", amount: "11.00", yearly: "132.00", count: 3, since: "2099-01-05", last: "2099-03-05" }]);
    expect(subs(three(["10", "10", "11.10"]))).toEqual([]);
    expect(subs(three(["10", "10", "10"]).slice(0, 2))).toEqual([]); // poucos meses: sem conclusão
    expect(subs([t("2099-01-05", "10"), t("2099-02-05", "10"), t("2099-04-05", "10")])).toEqual([]);
  });
  it("duas cobranças na mesma fatura não viram aumento", () => {
    const list = [t("2099-01-30", "10"), t("2099-02-28", "10", "SERVIÇO", { cashDate: "2099-04-10" }), t("2099-03-30", "10", "SERVIÇO", { cashDate: "2099-04-10" })];
    expect(subs(list)).toMatchObject([{ amount: "10.00", count: 3 }]);
  });
  it("IOF soma à compra, com ou sem o nome dela", () => {
    const named = [...three(["100", "100", "100"]), t("2099-03-05", "3.50", "SERVIÇO (IOF de compra internacional)")];
    expect(subs(named)[0]).toMatchObject({ amount: "103.50", yearly: "1242.00" });
    const plain = [...three(["100", "100", "100"]), t("2099-03-06", "3.50", "IOF INTERNACIONAL"), t("2099-03-06", "9", "IOF INTERNACIONAL")];
    expect(subs(plain)[0]!.amount).toBe("103.50");
  });
  it("junta nomes diferentes pelo nome no banco", () => {
    const [a, b, c] = three(["10", "10", "10"]) as [ReviewTransaction, ReviewTransaction, ReviewTransaction];
    expect(subs([{ ...a, bankDescription: "X*1" }, { ...b, description: "Bonito", bankDescription: "X*1" }, { ...c, description: "Bonito" }])).toMatchObject([{ name: "Bonito", count: 3 }]);
  });
  it("compra estornada não conta", () => {
    expect(subs([...three(["10", "10", "10"]), t("2099-03-08", "-10")])).toEqual([]);
  });
  it("loja frequente com valores parecidos não é assinatura; com valor idêntico, é", () => {
    const noise = ["1", "2", "3", "4", "5", "6"].map((a, i) => t(`2099-0${(i % 3) + 1}-20`, `${a}00`));
    expect(subs([...three(["10", "10.5", "11"]), ...noise])).toEqual([]);
    expect(subs([...three(["10", "10", "10"]), ...noise])).toHaveLength(1);
  });
  it("sem cobrança há mais de 45 dias dos últimos dados da conta: talvez encerrada", () => {
    const list = three(["10", "10", "10"]);
    expect(subs(list, "2099-12-31")[0]!.stopped).toBe(false); // nada importado depois
    expect(subs([...list, t("2099-04-19", "1", "OUTRA")])[0]!.stopped).toBe(false);
    expect(subs([...list, t("2099-04-20", "1", "OUTRA")])[0]!.stopped).toBe(true);
  });
});

describe("assinatura que subiu de preço", () => {
  const months = (amounts: string[], day = "05") => amounts.map((a, i) => t(`2099-0${i + 1}-${day}`, a));
  it("aumento pequeno: preço de antes, de agora e o dia da primeira cobrança mais cara", () => {
    expect(subs(months(["10", "10", "10.50", "10.50"]), "2099-04-10")[0]!.rise).toEqual({ before: "10.00", after: "10.50", date: "2099-03-05" });
  });
  it("aumento grande continua a mesma assinatura, com o preço novo", () => {
    expect(subs(months(["10", "10", "10", "15"]))).toMatchObject([{ amount: "15.00", count: 4, since: "2099-01-05", rise: { before: "10.00", after: "15.00", date: "2099-04-05" } }]);
    expect(subs(months(["10", "10", "10", "15", "15", "15"]), "2099-06-10")).toMatchObject([{ count: 6, amount: "15.00" }]); // uma só, não duas
  });
  it("mais que o dobro, ou em outra época do mês, pode ser outra compra", () => {
    expect(subs(months(["10", "10", "10", "20.01"]))).toMatchObject([{ amount: "10.00", count: 3, rise: null }]);
    expect(subs([...months(["10", "10", "10"]), t("2099-04-20", "15")])).toMatchObject([{ amount: "10.00", count: 3, rise: null }]);
  });
  it("compra mais cara no mesmo lugar não conta se a cobrança normal veio", () => {
    expect(subs([...months(["10", "10", "10"]), t("2099-04-04", "15"), t("2099-04-05", "10")])).toMatchObject([{ amount: "10.00", count: 4, rise: null }]);
  });
  it("sem aviso: preço que varia com o câmbio, queda, preço igual e aumento de mais de 60 dias", () => {
    for (const list of [["10", "10.10", "10.40"], ["10", "10", "9.50"], ["10", "10", "10"]]) expect(subs(months(list))[0]!.rise).toBeNull();
    const old = months(["10", "10", "10.50", "10.50"]);
    expect(subs(old, "2099-05-04")[0]!.rise).not.toBeNull(); // 60 dias
    expect(subs(old, "2099-05-05")[0]!.rise).toBeNull();
  });
  it("o IOF não entra na comparação", () => {
    const list = [...months(["100", "100", "105"]), t("2099-03-05", "3.68", "SERVIÇO (IOF de compra internacional)")];
    expect(subs(list, "2099-04-10")[0]).toMatchObject({ amount: "108.68", rise: { before: "100.00", after: "105.00" } });
  });
});

describe("parcelas e avulsas", () => {
  const p = (n: number, amount: string, name = "LOJA") => t(`2099-0${n}-05`, amount, name, { installment: { n, of: 4 } });
  it("mostra a última parcela vista e o mês em que acaba; quitada sai", () => {
    expect(reviewSpending([p(1, "50.02", "OUTRO NOME"), p(2, "50", "LOJA 02/04")], "2099-02-20").instalments).toEqual([{ name: "LOJA", categoryId: food, amount: "50.00", n: 2, of: 4, end: "2099-04" }]);
    expect(reviewSpending([p(4, "50")], "2099-04-20").instalments).toEqual([]);
    expect(reviewSpending([p(1, "50"), p(2, "50")], "2099-05-01").instalments).toEqual([]);
  });
  it("avulsas: sem mensais, parcelas nem linhas sem fatura; maior primeiro", () => {
    const list = [...three(["10", "10", "10"]), p(1, "50"), t("2099-01-01", "7", "A"), t("2099-01-01", "9", "B"), t("2099-01-01", "99", "C", { cashDate: null })];
    expect(reviewSpending(list, "2099-04-01").oneOffs.map((o) => o.name)).toEqual(["B", "A"]);
  });
});

describe("média por categoria", () => {
  it("só meses fechados e seguidos com compras lançadas", () => {
    const list = ["2099-01-05", "2099-03-05", "2099-04-05", "2099-05-05"].map((d) => t(d, "1"));
    expect(itemizedMonths(list, "2099-05")).toEqual(["2099-03", "2099-04"]);
    expect(itemizedMonths([], "2099-05")).toEqual([]);
  });
  it("mês sem gasto entra como zero na média", () => {
    const cell = (month: number, amount: string): BudgetCell => ({ year: 2099, month, categoryId: food, amount: money(amount, "BRL"), provenance: "import", status: "realized" });
    expect(categorySpending([cell(1, "500"), cell(3, "30")], ["2099-02", "2099-03"])).toEqual([{ categoryId: food, mean: "15.00", low: "0.00", high: "30.00" }]);
  });
});

describe("alertas", () => {
  const months = ["2099-01", "2099-02", "2099-03", "2099-04"];
  const cells = (...values: string[]): BudgetCell[] => values.map((v, i) => ({ year: 2099, month: i + 1, categoryId: food, amount: money(v, "BRL"), provenance: "imported" }) as BudgetCell);
  it("mês com o dobro da mediana dos outros e R$ 100 a mais", () => {
    expect(unusualMonths([], cells("100", "100", "100", "200"), months)).toMatchObject([{ categoryId: food, month: "2099-04", total: "200.00", usual: "100.00" }]);
    expect(unusualMonths([], cells("100", "100", "100", "199.99"), months)).toEqual([]);
    expect(unusualMonths([], cells("50", "50", "50", "149.99"), months)).toEqual([]); // o triplo, mas pouco dinheiro
    expect(unusualMonths([], cells("300", "300", "300", "500"), months)).toEqual([]);
  });
  it("um mês alto não esconde outro na comparação; mostra só o que mais fugiu", () => {
    expect(unusualMonths([], cells("100", "900", "100", "1000"), months)).toMatchObject([{ month: "2099-04", usual: "100.00" }]);
  });
  it("categoria que costuma ficar em zero e histórico curto não geram alerta", () => {
    expect(unusualMonths([], cells("0", "0", "0", "5000"), months)).toEqual([]);
    expect(unusualMonths([], cells("100", "5000"), months.slice(0, 2))).toEqual([]);
  });
  it("mostra as compras do mês, com IOF, e o que não tem compra lançada", () => {
    const list = [t("2099-04-02", "100", "A"), t("2099-04-02", "3.50", "A (IOF de compra internacional)"), t("2099-04-03", "200", "B"), t("2099-03-03", "999", "OUTRO MÊS")];
    expect(unusualMonths(list, cells("100", "100", "100", "503.50"), months)[0]).toMatchObject({
      purchases: [{ name: "B", amount: "200.00" }, { name: "A", amount: "103.50" }], unlisted: "200.00",
    });
  });
  it("cobrança repetida: mesmo lugar e valor em até três dias", () => {
    expect(repeatedCharges([t("2099-01-05", "10"), t("2099-01-08", "10")])).toEqual([{ name: "SERVIÇO", categoryId: food, amount: "10.00", dates: ["2099-01-05", "2099-01-08"] }]);
    expect(repeatedCharges([t("2099-01-05", "10"), t("2099-01-09", "10")])).toEqual([]);
    expect(repeatedCharges([t("2099-01-05", "10"), t("2099-01-05", "10.01")])).toEqual([]);
    expect(repeatedCharges([t("2099-01-05", "10"), t("2099-01-05", "10", "OUTRO")])).toEqual([]);
  });
  it("estornada ou parcelada não é repetida", () => {
    expect(repeatedCharges([t("2099-01-05", "10"), t("2099-01-05", "10"), t("2099-01-06", "-10")])).toEqual([]);
    const p = (n: number) => t("2099-01-05", "10", "LOJA", { installment: { n, of: 2 } });
    expect(repeatedCharges([p(1), p(2)])).toEqual([]);
  });
});
