import { describe, expect, it } from "vitest";
import { money, sameDay, type TransactionPart } from "../src/index.js";

// Compras inventadas, com valores redondos para conferir de cabeça.
let id = 0;
const buy = (date: string, amount: string, more: { categoryId?: string; account?: string; installment?: { n: number; of: number }; parts?: TransactionPart[] } = {}) => ({
  id: ++id, account: "Cartão A", date, cashDate: null, amount: money(amount, "BRL"), description: "Loja Teste", categoryId: "expense/Casa/Mercado", installment: null, parts: [], ...more,
});
const none = new Set<number>();
// Um mês anterior com compras só para o histórico não começar no mês comparado.
const start = buy("2026-07-20", "1");

describe("sameDay", () => {
  it("compara até o dia da última compra do mês, e não até hoje", () => {
    const r = sameDay([start, buy("2026-11-05", "100"), buy("2026-11-12", "50"), buy("2026-11-13", "900"), buy("2026-12-03", "200"), buy("2026-12-12", "30")], none, "2026-12-20");
    expect(r).toMatchObject({ until: "2026-12-12", total: "230.00", before: "150.00" });
  });

  it("o mês da fatura não importa, e compra com data depois de hoje não conta", () => {
    const paidLater = { ...buy("2026-12-03", "200"), cashDate: "2027-01-10" };
    const paidNow = { ...buy("2026-11-20", "70"), cashDate: "2026-12-10" };
    expect(sameDay([start, paidNow, paidLater, buy("2026-12-25", "500")], none, "2026-12-20")).toMatchObject({ until: "2026-12-03", total: "200.00", before: "0.00" });
  });

  it("no último dia de um mês curto, o mês anterior vai até o mesmo dia; num mês longo, o curto entra inteiro", () => {
    const list = [start, buy("2027-01-28", "10"), buy("2027-01-31", "90"), buy("2027-02-28", "40"), buy("2027-03-31", "5")];
    expect(sameDay(list, none, "2027-02-28")).toMatchObject({ total: "40.00", before: "10.00" });
    expect(sameDay(list, none, "2027-03-31")).toMatchObject({ total: "5.00", before: "40.00" });
  });

  it("da compra parcelada conta só a primeira parcela", () => {
    const r = sameDay([start, buy("2026-11-02", "60", { installment: { n: 2, of: 5 } }), buy("2026-11-02", "10"), buy("2026-12-02", "80", { installment: { n: 1, of: 3 } }), buy("2026-12-09", "60", { installment: { n: 3, of: 5 } })], none, "2026-12-20");
    expect(r).toMatchObject({ until: "2026-12-02", total: "80.00", before: "10.00" });
  });

  it("só conta cartão: o que saiu da conta fica fora", () => {
    expect(sameDay([start, buy("2026-12-02", "10"), buy("2026-12-05", "900", { account: "Conta A" })], none, "2026-12-20")).toMatchObject({ until: "2026-12-02", total: "10.00" });
  });

  it("estorno abate, e o que foi classificado como receita fica fora", () => {
    const r = sameDay([start, buy("2026-12-02", "100"), buy("2026-12-02", "-30"), buy("2026-12-02", "-500", { categoryId: "income/Variável/Reembolsos" })], none, "2026-12-20");
    expect(r).toMatchObject({ total: "70.00" });
  });

  it("o dia vem da última compra: estorno depois dela não estica a comparação, e só estorno é mês sem compra", () => {
    const list = [start, buy("2026-11-05", "100"), buy("2026-11-15", "900"), buy("2026-12-05", "100"), buy("2026-12-18", "-10"), buy("2026-12-19", "-5", { categoryId: "income/Variável/Reembolsos" })];
    expect(sameDay(list, none, "2026-12-20")).toMatchObject({ until: "2026-12-05", total: "100.00", before: "100.00", cards: [{ account: "Cartão A", last: "2026-12-05" }] });
    expect(sameDay([start, buy("2026-12-03", "-30")], none, "2026-12-20")).toBeNull();
  });

  it("avisa do cartão que só tem compras desde o mês anterior, porque ele infla a diferença", () => {
    const B = { account: "Cartão B" };
    const list = [start, buy("2026-11-05", "100"), buy("2026-11-25", "10", B), buy("2026-12-05", "100"), buy("2026-12-05", "500", B)];
    expect(sameDay(list, none, "2026-12-20")).toMatchObject({ total: "600.00", before: "100.00", newCards: ["Cartão B"] });
    expect(sameDay([...list, buy("2026-10-05", "10", B)], none, "2026-12-20")).toMatchObject({ newCards: [] });
  });

  it("o normal é a mediana dos seis meses anteriores até o mesmo dia, com três ou mais", () => {
    const months = ["2026-08", "2026-09", "2026-10", "2026-11"].map((m, i) => buy(`${m}-05`, String([100, 400, 200, 1000][i])));
    const now = buy("2026-12-05", "50");
    expect(sameDay([start, ...months, now], none, "2026-12-20")).toMatchObject({ usual: "300.00", usualMonths: 4 });
    expect(sameDay([start, ...months.slice(2), now], none, "2026-12-20")).toMatchObject({ before: "1000.00", usual: null, usualMonths: 2 });
    const older = buy("2026-05-05", "9999"); // sete meses antes
    expect(sameDay([buy("2026-04-05", "1"), older, ...months, now], none, "2026-12-20")).toMatchObject({ usual: "300.00", usualMonths: 4 });
  });

  it("o primeiro mês do histórico pode estar pela metade: não serve de comparação", () => {
    expect(sameDay([buy("2026-11-25", "100"), buy("2026-12-26", "50")], none, "2026-12-28")).toMatchObject({ total: "50.00", before: null, usual: null, rose: [], newCards: [] });
  });

  it("sem compra no mês anterior, não há com o que comparar", () => {
    expect(sameDay([start, buy("2026-12-05", "50")], none, "2026-12-20")).toMatchObject({ before: null });
  });

  it("gasto diluído sai dos dois lados, e diz quanto saiu", () => {
    const [insurance, old] = [buy("2026-12-04", "5000"), buy("2026-11-04", "700")];
    const r = sameDay([start, buy("2026-11-03", "40"), old, insurance, buy("2026-12-03", "60")], new Set([insurance.id, old.id]), "2026-12-20");
    expect(r).toMatchObject({ until: "2026-12-04", total: "60.00", before: "40.00", spread: "5000.00", spreadBefore: "700.00" });
  });

  it("as três categorias que mais subiram, contando a compra dividida em cada parte", () => {
    const at = (c: string) => `expense/Casa/${c}`;
    const split = buy("2026-12-02", "100", { categoryId: at("A"), parts: [{ categoryId: at("B"), amount: money("70", "BRL") }] });
    const list = [start, buy("2026-11-02", "10", { categoryId: at("B") }), buy("2026-11-02", "90", { categoryId: at("E") }), split, buy("2026-12-02", "20", { categoryId: at("C") }), buy("2026-12-02", "25", { categoryId: at("D") }), buy("2026-12-02", "80", { categoryId: at("E") })];
    expect(sameDay(list, none, "2026-12-20")!.rose).toEqual([
      { categoryId: at("B"), now: "70.00", before: "10.00" },
      { categoryId: at("A"), now: "30.00", before: "0.00" },
      { categoryId: at("D"), now: "25.00", before: "0.00" },
    ]);
  });

  it("diz até quando vai cada cartão, para o que falta importar não parecer economia", () => {
    const r = sameDay([start, buy("2026-11-02", "10", { account: "Cartão B" }), buy("2026-11-02", "10"), buy("2026-12-02", "10"), buy("2026-12-09", "10"), buy("2026-08-02", "10", { account: "Cartão C" })], none, "2026-12-20");
    expect(r!.cards).toEqual([{ account: "Cartão A", last: "2026-12-09" }, { account: "Cartão B", last: null }]);
  });

  it("sem compra no mês, nada a comparar", () => {
    expect(sameDay([start, buy("2026-11-02", "10")], none, "2026-12-20")).toBeNull();
    expect(sameDay([], none, "2026-12-20")).toBeNull();
  });
});
