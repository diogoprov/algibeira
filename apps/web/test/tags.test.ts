// @vitest-environment jsdom
import type { DatabaseSync } from "node:sqlite";
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { money } from "@finapp/core";
import { putTransactions } from "../../../packages/store/test/helpers.js";
import { card, click, E, goTo, open, shows, start, stop, WAIT } from "./demo";

// Marcadores pela tela, com o servidor de verdade. ⚠️ DADOS FICTÍCIOS.

configure({ defaultHidden: true });
let db: DatabaseSync;
beforeEach(async () => void ({ db } = await start()));
afterEach(stop);

const until = (check: () => void) => waitFor(check, WAIT);
const type = (label: string | RegExp, value: string, box: HTMLElement = document.body) => fireEvent.change(within(box).getByLabelText(label), { target: { value } });
const marked = () => db.prepare("SELECT x.description, g.name FROM txn x JOIN tag g ON g.id = x.tag_id ORDER BY x.date, x.id").all().map((r) => `${r.description}: ${r.name}`);
const hotel = (n: number) => ({
  account: "Cartão Exemplo", date: `2026-1${n - 1}-03`, cashDate: `2026-1${n}-10`, amount: money("300.00", "BRL"), description: `Hotel Teste 0${n}/02`, categoryId: E("Hospedagem"), installment: { n, of: 2 },
});

describe("Lançamentos", () => {
  it("marca uma parcela com um marcador novo, oferece a outra e desfaz as duas", async () => {
    putTransactions(db, [hotel(1), hotel(2)]);
    await open("#lancamentos/2026");
    fireEvent.click(await screen.findByRole("button", { name: "Marcar Hotel Teste 01/02" }, WAIT));
    const form = screen.getByRole("form", { name: "Marcador de Hotel Teste 01/02" });
    type("Nome do marcador", "Viagem Teste", form);
    fireEvent.click(within(form).getByRole("button", { name: "Marcar" }));
    await until(() => expect(marked()).toEqual(["Hotel Teste 01/02: Viagem Teste"]));
    fireEvent.click(await screen.findByRole("button", { name: "Marcar a outra parcela" }, WAIT));
    await until(() => expect(marked()).toHaveLength(2));
    await until(() => expect(screen.getAllByText("Viagem Teste", { selector: ".tag" })).toHaveLength(2));
    click("Desfazer");
    await until(() => expect(marked()).toEqual([]));
  });

  it("se marcar a outra parcela falhar, ainda dá para desfazer a primeira", async () => {
    putTransactions(db, [hotel(1), hotel(2)]);
    await open("#lancamentos/2026");
    fireEvent.click(await screen.findByRole("button", { name: "Marcar Hotel Teste 01/02" }, WAIT));
    type("Nome do marcador", "Viagem Teste");
    click("Marcar");
    const more = await screen.findByRole("button", { name: "Marcar a outra parcela" }, WAIT);
    db.exec("CREATE TRIGGER falha BEFORE UPDATE OF tag_id ON txn WHEN NEW.description = 'Hotel Teste 02/02' BEGIN SELECT RAISE(ABORT, 'falha de teste'); END");
    fireEvent.click(more);
    await screen.findByRole("alert", {}, WAIT);
    click("Desfazer");
    await until(() => expect(marked()).toEqual([]));
  });

  it("marca várias pela data da compra, menos a que o usuário tirou, e avisa quais trocam", async () => {
    db.exec("INSERT INTO tag (name) VALUES ('Viagem Teste'), ('Outro'); UPDATE txn SET tag_id = 2 WHERE description = 'Mercado Teste' AND date = '2026-10-20'");
    await open("#lancamentos/2026");
    await screen.findByLabelText("Buscar", {}, WAIT);
    type(/^Comprado de/, "2026-10-01");
    type("Comprado até", "2026-11-30");
    click("Marcar várias");
    await shows("4 de 4 selecionadas.");
    await shows("1 já tem marcador e vai trocar");
    fireEvent.click(screen.getAllByRole("checkbox", { name: "Restaurante Teste" })[0]!);
    type(/^Marcador/, "1", screen.getByRole("form", { name: "Marcador de várias compras" }));
    click("Marcar as 3");
    await until(() => expect(marked()).toEqual(["Mercado Teste: Viagem Teste", "Restaurante Teste: Viagem Teste", "Mercado Teste: Viagem Teste"]));
    fireEvent.click(await screen.findByRole("button", { name: "Desfazer" }, WAIT));
    await until(() => expect(marked()).toEqual(["Mercado Teste: Outro"]));
  });

  it("nome repetido: explica e não marca", async () => {
    db.exec("INSERT INTO tag (name) VALUES ('Viagem Teste')");
    await open("#lancamentos/2026");
    fireEvent.click((await screen.findAllByRole("button", { name: "Marcar Mercado Teste" }, WAIT))[0]!);
    type(/^Marcador/, "new", screen.getByRole("form", { name: /^Marcador de/ }));
    type("Nome do marcador", "viagem teste");
    click("Marcar");
    await until(() => expect(screen.getByRole("alert").textContent).toContain("Já existe"));
    expect(marked()).toEqual([]);
  });
});

it("tirar o marcador de uma parcela oferece tirar da outra; a data da compra vale para as duas", async () => {
  putTransactions(db, [hotel(1), hotel(2)]);
  db.exec("INSERT INTO tag (name) VALUES ('Viagem Teste'); UPDATE txn SET tag_id = 1 WHERE installment_n IS NOT NULL");
  await open("#lancamentos/2026");
  await screen.findByLabelText("Buscar", {}, WAIT);
  type(/^Comprado de/, "2026-10-03");
  type("Comprado até", "2026-10-03");
  await shows("2 lançamentos");
  click("Mudar o marcador de Hotel Teste 01/02");
  click("Tirar o marcador");
  fireEvent.click(await screen.findByRole("button", { name: "Tirar da outra parcela" }, WAIT));
  await until(() => expect(marked()).toEqual([]));
  fireEvent.click(await screen.findByRole("button", { name: "Desfazer" }, WAIT));
  await until(() => expect(marked()).toHaveLength(2));
});

describe("Conferir extratos", () => {
  it("marca e tira o marcador de um Pix; pagamento de fatura não oferece", async () => {
    db.exec("INSERT INTO tag (name) VALUES ('Viagem Teste')");
    await open("#extratos/2026");
    fireEvent.click(await screen.findByRole("button", { name: "Marcar Pix Desconhecido Teste" }, WAIT));
    expect(screen.queryByRole("button", { name: /^Marcar Pagamento de fatura/ })).toBeNull();
    type(/^Marcador/, "1", screen.getByRole("form", { name: /^Marcador de/ }));
    click("Marcar");
    const tagged = () => db.prepare("SELECT description FROM statement_line WHERE tag_id = 1").all().map((r) => r.description);
    await until(() => expect(tagged()).toEqual(["Pix Desconhecido Teste"]));
    fireEvent.click(await screen.findByRole("button", { name: "Mudar o marcador de Pix Desconhecido Teste" }, WAIT));
    click("Tirar o marcador");
    await until(() => expect(tagged()).toEqual([]));
  });
});

it("recusado pelo servidor: o marcador novo não fica sobrando", async () => {
  putTransactions(db, [{ ...hotel(1), account: "Conta Exemplo", date: "2026-12-11", cashDate: "2026-12-11", amount: money("50.00", "BRL"), installment: null }]);
  await open("#extratos/2026");
  fireEvent.click(await screen.findByRole("button", { name: "Marcar Pix Desconhecido Teste" }, WAIT));
  type("Nome do marcador", "Viagem Teste");
  click("Marcar");
  await until(() => expect(screen.getByRole("alert").textContent).toContain("também está em Lançamentos"));
  expect(db.prepare("SELECT * FROM tag").all()).toEqual([]);
});

describe("tela Marcadores", () => {
  it("vazia: explica e leva a Lançamentos", async () => {
    await open("#marcadores/2026");
    await shows("Nenhum marcador ainda");
    click("Ir a Lançamentos");
    await screen.findByLabelText("Buscar", {}, WAIT);
  });

  it("mostra total, devolução, categorias e lançamentos; renomeia e apaga só depois de confirmar", async () => {
    db.exec("INSERT INTO tag (name) VALUES ('Viagem Teste'); UPDATE txn SET tag_id = 1 WHERE date = '2026-11-20'");
    putTransactions(db, [{ ...hotel(1), amount: money("-50.00", "BRL"), description: "Estorno Teste" }, { ...hotel(1), cashDate: null, amount: money("10.00", "USD"), description: "Passeio Teste" }]);
    db.exec("UPDATE txn SET tag_id = 1 WHERE description IN ('Estorno Teste', 'Passeio Teste')");
    await open("#ano/2026");
    goTo("Marcadores");
    const box = await card("Viagem Teste", "4 lançamentos, de 03/10/2026 a 20/11/2026", "R$ 850,00", "gasto R$ 900,00, devolvido R$ 50,00", "Supermercado", "US$ 10,00", "Passeio Teste");
    fireEvent.click(within(box).getByRole("button", { name: /^Renomear/ }));
    type("Nome", "Praia Teste", box);
    fireEvent.click(within(box).getByRole("button", { name: "Gravar nome" }));
    const renamed = await card("Praia Teste");
    fireEvent.click(within(renamed).getByRole("button", { name: /^Apagar/ }));
    expect(renamed.textContent).toContain("4 lançamentos ficam no app, sem ele.");
    expect(marked()).toHaveLength(4);
    const count = db.prepare("SELECT count(*) AS n FROM txn").get();
    fireEvent.click(within(renamed).getByRole("button", { name: "Apagar marcador" }));
    await shows("Nenhum marcador ainda");
    expect(marked()).toEqual([]);
    expect(db.prepare("SELECT count(*) AS n FROM txn").get()).toEqual(count);
  });
});
