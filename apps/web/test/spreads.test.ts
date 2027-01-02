// @vitest-environment jsdom
import type { DatabaseSync } from "node:sqlite";
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type BudgetCell, categorySpending, money, type Spread, type Transaction } from "@finapp/core";
import { setManualCell, setSpread } from "@finapp/store";
import { putTransactions } from "../../../packages/store/test/helpers.js";
import { monthlyAverage } from "../src/Expected";
import { goalStatus } from "../src/goals";
import type { BudgetResponse, GridCell } from "../src/grid";
import { monthlySpending } from "../src/reserve";
import { evened, leveledCells } from "../src/spreads";
import { card, click, E, goTo, open, shows, start, stop, WAIT } from "./demo";

// Gasto grande fora das médias, pelas contas e pela tela. ⚠️ DADOS FICTÍCIOS.

configure({ defaultHidden: true });
const ENERGY = E("Energia");
const INSURANCE = E("Seguro de Vida");

describe("contas", () => {
  const cell = (month: number, amount: string, over: Partial<GridCell> = {}): GridCell => ({ month, categoryId: ENERGY, amount, currency: "BRL", provenance: "manual", status: "realized", ...over });
  const spread = (kind: Spread["kind"], paid = true, month = "2099-02"): Spread & { paid: boolean } => ({ paid, txnId: null, kind, from: month, to: kind === "once" ? month : "2100-01", parts: [{ categoryId: ENERGY, amount: "1200" }] });
  const year = (cells: GridCell[], spreads: Spread[] = []): BudgetResponse => ({
    year: 2099, plan: [], cells, spreads: spreads as BudgetResponse["spreads"] & object,
    categories: [{ id: ENERGY, kind: "expense", group: "Habitação", name: "Energia", fixed: true }] as unknown as BudgetResponse["categories"],
  });
  const amounts = (b: BudgetResponse) => b.cells.toSorted((a, c) => a.month - c.month).map((c) => [c.month, c.amount, c.status]);

  it("evened: tira do mês pago, soma 1/12 daí em diante e não inventa mês sem dado", () => {
    const b = year([cell(1, "100"), cell(2, "1300"), cell(3, "100", { status: "projected" })]);
    expect(amounts(evened(b, "2099-03", [spread("yearly")]))).toEqual([[1, "100", "realized"], [2, "200", "realized"], [3, "200", "projected"]]);
    expect(evened(b, "2099-03", [spread("yearly")]).cells.find((c) => c.month === 3)!.done).toBe("100"); // a parte de março já foi paga
    expect(amounts(evened(b, "2099-03", [spread("once")]))).toEqual([[1, "100", "realized"], [2, "100", "realized"], [3, "100", "projected"]]);
    expect(amounts(b)).toEqual([[1, "100", "realized"], [2, "1300", "realized"], [3, "100", "projected"]]); // o original não muda
  });

  it("evened: no mês aberto, o que ainda não saiu não reduz o já gasto; mês só com previsão continua só com previsão", () => {
    const b = year([cell(1, "50", { status: "projected" }), cell(2, "2700", { status: "projected", done: "1500" })]);
    expect(evened(b, "2099-02", [spread("yearly", false)]).cells.find((c) => c.month === 2)).toMatchObject({ amount: "1600", done: "1500" });
    const other = E("Aluguel");
    const only = { ...b, cells: [cell(3, "50", { status: "projected", categoryId: other })], categories: [...b.categories, { ...b.categories[0]!, id: other }] };
    expect(evened(only, "2099-04", [spread("yearly")]).cells.map((c) => c.status)).toEqual(["projected", "projected"]);
  });

  it("leveledCells: um gasto anual recente pesa 1/12 na média, mesmo com poucos meses desde o pagamento", () => {
    const cells = [cell(1, "60"), cell(2, "1260"), cell(3, "60")].map((c) => ({ ...c, year: 2099, amount: money(c.amount, "BRL") })) as BudgetCell[];
    const months = ["2099-01", "2099-02", "2099-03"];
    const on = (s: Spread) => { const c = leveledCells(cells, [s], "2099-04"); return [categorySpending(c, months)[0]!.mean, monthlyAverage(c, ENERGY, "2099-04")!.amount]; };
    expect(on(spread("yearly"))).toEqual(["160.00", "160.00"]);
    expect(on(spread("once"))).toEqual(["60.00", "60.00"]);
  });

  it("monthlySpending: o gasto anual vale 1/12 assim que o mês fecha, e o de só desta vez some", () => {
    const cells = [cell(1, "100"), cell(2, "1300"), cell(3, "100")];
    const on = (s: Spread[]) => { const r = monthlySpending([year(cells, s)], "2099-04")!; return [r.total.toFixed(2), r.fixed.toFixed(2), r.yearly.toFixed(2)]; };
    expect(on([spread("yearly")])).toEqual(["200.00", "200.00", "100.00"]);
    expect(on([spread("once")])).toEqual(["100.00", "100.00", "0.00"]);
  });

  it("goalStatus: o anual entra na meta com 1/12, e o de só desta vez entra inteiro", () => {
    const goals = [{ target: "Habitação", amount: "500.00" }];
    const cells = [cell(2, "1300"), cell(3, "100")];
    const on = (s: Spread[], month: number) => goalStatus(year(cells, s), goals, month, "2099-04")[0];
    expect(on([spread("yearly")], 2)).toMatchObject({ spent: "200", yearly: "100", over: null });
    expect(on([spread("yearly")], 3)).toMatchObject({ spent: "200", yearly: "100" });
    expect(on([spread("once")], 2)).toMatchObject({ spent: "1300", over: "passou" });
  });
});

describe("telas", () => {
  let db: DatabaseSync;
  beforeEach(async () => void ({ db } = await start()));
  afterEach(stop);
  const until = (check: () => void) => waitFor(check, WAIT);
  const kinds = () => db.prepare("SELECT kind FROM spread ORDER BY id").all().map((r) => r.kind);
  const insurance = (over: Partial<Transaction> = {}): Transaction => ({
    account: "Cartão Exemplo", date: "2026-10-20", cashDate: "2026-11-10", amount: money("1200", "BRL"), description: "Seguradora Teste", categoryId: INSURANCE, installment: null, ...over,
  });

  it("Lançamentos: dilui uma compra grande, desfaz, e a pequena não tem o botão", async () => {
    putTransactions(db, [insurance()]);
    await open("#lancamentos/2026");
    fireEvent.click(await screen.findByRole("button", { name: "Diluir Seguradora Teste" }, WAIT));
    expect(screen.queryByRole("button", { name: "Diluir Restaurante Teste" })).toBeNull();
    fireEvent.click(within(screen.getByRole("group", { name: "Diluir Seguradora Teste" })).getByRole("button", { name: /^Todo ano: 12 partes de R\$\s100,00$/ }));
    await screen.findByRole("button", { name: "Seguradora Teste: em 12 partes. Mudar" }, WAIT);
    expect(kinds()).toEqual(["yearly"]);
    click("Desfazer");
    await screen.findByRole("button", { name: "Diluir Seguradora Teste" }, WAIT);
    expect(kinds()).toEqual([]);
  });

  it("Planilha: dilui a parte da conta sem mudar o valor do mês", async () => {
    setManualCell(db, { category: ENERGY, month: "2026-11", amount: "1400,00" }, true);
    await open("#planilha/2026");
    fireEvent.click(await screen.findByRole("button", { name: "Energia, Nov: 1.400,00. Editar" }, WAIT));
    click("Diluir nas médias");
    click("Só desta vez: fora da média");
    await screen.findByRole("button", { name: "Nas médias: fora da média" }, WAIT);
    expect(kinds()).toEqual(["once"]);
    await screen.findByText(/^Energia: fora da média/, {}, WAIT);
    expect(screen.getByRole("button", { name: "Energia, Nov: 1.400,00. Editar" })).toBeTruthy();
  });

  it("Metas e cortes: o quadro mostra, muda e para de diluir; a reserva conta 1/12", async () => {
    putTransactions(db, [insurance()]);
    setSpread(db, { txnId: 25 }, "yearly");
    await open("#metas/2026");
    await card("Gastos diluídos", "Seguradora Teste", "por mês, até Out/2027");
    goTo("Liquidez e reserva");
    await card("Reserva de emergência", "2.700,00", "gastos anuais diluídos");
    goTo("Metas e cortes");
    await card("Gastos diluídos", "Seguradora Teste");
    click("Mudar Seguradora Teste, Nov/2026");
    click("Só desta vez: fora da média");
    await card("Gastos diluídos", "Fora da média", "Seguradora Teste: fora da média.");
    click("Mudar Seguradora Teste, Nov/2026");
    click("Parar de diluir");
    await card("Gastos diluídos", "Para começar");
    click("Desfazer");
    await until(() => expect(kinds()).toEqual(["once"]));
  });

  it("pergunta quando o gasto anual parece ter voltado, e só dilui depois da resposta", async () => {
    putTransactions(db, [insurance({ date: "2025-10-20", cashDate: "2025-11-10" }), insurance({ amount: money("1300", "BRL") })]);
    setSpread(db, { txnId: 25 }, "yearly");
    await open("#metas/2026");
    await card("Gastos diluídos", "Seguradora Teste parece ter voltado:", "1.300,00 em Nov/2026");
    expect(kinds()).toEqual(["yearly"]);
    click("Não diluir");
    await until(() => expect(screen.queryByText(/parece ter voltado/)).toBeNull());
    expect(kinds()).toEqual(["yearly", "none"]);
  });

  it("Maiores compras avulsas: dilui e desfaz ali mesmo", async () => {
    putTransactions(db, [insurance()]);
    await open("#metas/2026");
    fireEvent.click(await screen.findByRole("button", { name: "Diluir Seguradora Teste" }, WAIT));
    click("Só desta vez: fora da média");
    await screen.findByRole("button", { name: "Seguradora Teste: fora da média. Mudar" }, WAIT);
    click("Desfazer");
    await until(() => expect(kinds()).toEqual([]));
  });

  it("Importar: a prévia aponta o gasto anual, e só dilui com a caixa marcada", async () => {
    putTransactions(db, [insurance({ account: "Cartão XP", date: "2025-12-20", cashDate: "2026-01-10", description: "LOJA FICTICIA" })]);
    setSpread(db, { txnId: 25 }, "yearly");
    await open("#importar/2026");
    const zone = (await screen.findByText("Solte um ou mais arquivos aqui", {}, WAIT)).parentElement!;
    const file = new File(["Data;Estabelecimento;Portador;Valor;Parcela\n20/12/2026;LOJA FICTICIA;FULANO;R$ 1.250,00;-\n"], "Fatura2027-01-10.csv", { lastModified: 1 });
    fireEvent.drop(zone, { dataTransfer: { files: [file] } });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Contar também em 12 partes nas médias" }, WAIT));
    await shows("parece o gasto anual de 01/2026.");
    click("Gravar fatura");
    await card("Fatura gravada");
    expect(kinds()).toEqual(["yearly", "yearly"]);
  });

  it("Início: a meta avisa quanto é de gasto anual", async () => {
    putTransactions(db, [insurance({ categoryId: ENERGY })]); // as metas são de custos fixos
    setSpread(db, { txnId: 25 }, "yearly");
    await open("#inicio/2026-12");
    await shows("inclui R$ 100,00 de gasto anual");
  });
});
