// @vitest-environment jsdom
import type { DatabaseSync } from "node:sqlite";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { money } from "@finapp/core";
import { saveRules, setManualCell } from "@finapp/store";
import { putTransactions } from "../../../packages/store/test/helpers.js";
import { card, click, E, open, shows, start, stop, WAIT } from "./demo";

// Os atalhos de uma tela para outra: cada botão tem de abrir a tela que diz.

afterEach(cleanup);
const at = (title: string) => waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(title), WAIT);
const press = async (name: RegExp | string) => fireEvent.click(await screen.findByRole("button", { name }, WAIT));

describe("com dados", () => {
  let db: DatabaseSync;
  beforeAll(async () => {
    ({ db } = await start());
    setManualCell(db, { category: E("Energia"), month: "2026-11", amount: "4000.00" }, true); // novembro: 6.400, acima da meta e do normal
  });
  afterAll(stop);

  it.each([
    ["Ajustar metas", "Metas e cortes"],
    [/^Mês fora do normal/, "Relatório do ano"],
    [/^Patrimônio em dezembro/, "Carteira"],
    [/^Investido em/, "Carteira"],
    [/^Sobra prevista até/, "Projeção"],
  ])("Início: %s abre %s", async (button, title) => {
    await open("#inicio/2026-11");
    await press(button);
    await at(title);
  });

  it("Início: a meta do mês na tela fica só no cartão; a do mês corrente vira aviso nos outros meses", async () => {
    await open("#inicio/2026-11");
    await card("Metas de custos fixos", "passou em R$ 3.400,00");
    expect(screen.queryByRole("button", { name: /^Gastos de/ })).toBeNull();
    cleanup();
    db.prepare("UPDATE spending_goal SET amount = '2000.00'").run();
    await open("#inicio/2026-10");
    await press(/^Gastos de dezembro/);
    await card("Metas de custos fixos", "Gasto de dezembro");
    expect(screen.queryByRole("button", { name: /^Gastos de/ })).toBeNull();
  });

  it("Relatório do ano: o mês fora do normal abre o relatório daquele mês, e a lista troca de mês", async () => {
    await open("#ano/2026");
    await press("novembro");
    await at("Relatório do mês");
    await card("Demonstrativo de novembro de 2026");
    fireEvent.change(screen.getByRole("main").querySelector("select")!, { target: { value: "2026-10" } });
    await card("Demonstrativo de outubro de 2026");
  });

  it("o atalho para pular o menu leva o foco ao título", async () => {
    await open("#carteira/2026");
    await at("Carteira");
    click("Pular para o conteúdo", "link");
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  });
});

describe("com avisos", () => {
  let db: DatabaseSync;
  beforeAll(async () => {
    ({ db } = await start());
    // Assinatura que subiu, meses futuros no vermelho e um mês com estorno maior que o gasto.
    putTransactions(db, ["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"].map((m, i) => ({
      account: "Cartão Exemplo", date: `${m}-01`, cashDate: `${m}-10`, amount: money(i < 5 ? "20.00" : "30.00", "BRL"), description: "Música Teste", categoryId: E("Streaming"), installment: null,
    })));
    saveRules(db, [{ categoryId: E("Aluguel"), from: "2027-01", to: "2028-12", amount: "1500.00", variable: false, adjusts: false }]);
    setManualCell(db, { category: E("Vestuário"), month: "2026-11", amount: "-40.00" }, true);
  });
  afterAll(stop);

  it("Início: assinatura que subiu abre Metas e cortes", async () => {
    await open("#inicio/2026-11");
    await card("Onde foi o dinheiro", "Fora do gráfico, por ser negativo");
    await press(/^Uma assinatura subiu de preço\..*Música Teste: de R\$ 20,00 para R\$ 30,00/);
    await at("Metas e cortes");
  });

  it("Início: a fatura que falta para fechar o mês abre Importar", async () => {
    db.prepare("INSERT INTO invoice (account, due_date, total, import_batch_id) SELECT account, '2026-10-10', total, import_batch_id FROM invoice").run(); // teve em outubro, falta em novembro
    await open("#inicio/2026-11");
    await card("Falta para fechar novembro", "Fatura: Cartão Exemplo");
    await press("Importar arquivos");
    await at("Importar");
  });

  it("Projeção: diz quantos meses ficam no vermelho", async () => {
    await open("#projecao/2026");
    await card(/^Sobra acumulada/, "24 meses gastam mais do que recebem: Jan/2027, Fev/2027", "e Dez/2028.", "Faixa provável: de −R$ 36 mil a −R$ 36 mil");
  });
});

describe("sem dados", () => {
  beforeAll(async () => void (await start(false)));
  afterAll(stop);

  it.each([
    ["projecao/2026", "Ainda não dá para projetar", "Preencher renda e gastos", "Renda e gastos esperados"],
    ["carteira/2026", "Nenhum saldo de investimento em 2026", "Digitar saldo", "Contas"],
    ["carteira/2026", "Nenhum saldo de investimento em 2026", "Importar extrato", "Importar"],
    ["liquidez/2026", "Nenhum saldo ainda", "Digitar saldo", "Contas"],
    ["liquidez/2026", "Nenhum saldo ainda", "Importar extrato", "Importar"],
    ["aposentadoria/2026", "Nenhum saldo de investimento ainda", "Digitar saldo", "Contas"],
    ["aposentadoria/2026", "Nenhum saldo de investimento ainda", "Importar extrato", "Importar"],
  ])("%s: diz “%s”, e “%s” abre %s", async (hash, message, button, title) => {
    await open(`#${hash}`);
    await shows(message);
    await press(button);
    await at(title);
  });
});
