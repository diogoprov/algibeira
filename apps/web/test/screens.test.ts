// @vitest-environment jsdom
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { findCategory, money, newDebt } from "@finapp/core";
import {
  addAccount, openStore, saveAllocation, saveDebt, saveDueDay, saveGoals, saveRules, setAccountReturns, setAssetValue, setManualCell,
} from "@finapp/store";
import { createApp, listen } from "../../server/src/server.js";
import { putTransactions } from "../../../packages/store/test/helpers.js";

// Abre cada tela num navegador simulado, com o servidor de verdade e um banco em memória. Todos os dados são fictícios e redondos,
// para dar para conferir a conta de cabeça: por mês, entram 5.000 e saem 1.500 + 200 + 800 + 100 = 2.600; sobram 2.400.

const WAIT = { timeout: 10_000 };
const db = openStore(":memory:");
const inbox = mkdtempSync(join(tmpdir(), "finapp-entrada-"));
const server = createApp(db, undefined, undefined, inbox);
const E = (name: string) => findCategory("expense", name)!.id;
const I = (name: string) => findCategory("income", name)!.id;
const realFetch = globalThis.fetch;
let App: () => React.ReactNode;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-15T15:00:00Z") });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  window.scrollTo = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
  seed();
  const port = await listen(server, 0);
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => realFetch(`http://127.0.0.1:${port}${path.replace(/^\/api/, "")}`, init));
  ({ App } = await import("../src/App")); // só agora: o App lê a data e o modo do sistema ao carregar
});
afterEach(cleanup);
afterAll(() => {
  server.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function seed() {
  const put = (category: string, m: number, amount: string) => setManualCell(db, { category, month: `2026-${String(m).padStart(2, "0")}`, amount }, true);
  const buy = (m: number, description: string, category: string, amount: string) => ({
    account: "Cartão Exemplo", date: m === 1 ? "2025-12-20" : `2026-${String(m - 1).padStart(2, "0")}-20`, cashDate: `2026-${String(m).padStart(2, "0")}-10`,
    amount: money(amount, "BRL"), description, categoryId: E(category), installment: null,
  });
  addAccount(db, "Conta Teste", { locked: false, goals: { 2026: "4,00" } });
  for (let m = 1; m <= 12; m++) {
    put(I("Salário"), m, "5000.00");
    put(E("Aluguel"), m, "1500.00");
    put(E("Energia"), m, "200.00");
    put("investBalance/Investimentos/Conta Teste", m, `${10000 + 1000 * m}.00`);
    put("investContribution/Investimentos/Conta Teste", m, "900.00");
  }
  putTransactions(db, Array.from({ length: 12 }, (_, i) => [buy(i + 1, "Mercado Teste", "Supermercado", "800.00"), buy(i + 1, "Restaurante Teste", "Restaurantes", "100.00")]).flat());
  setAccountReturns(db, "Conta Teste", Array.from({ length: 11 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, "0")}`, percent: "1,00" })), true);
  saveAllocation(db, { classes: [], goals: [{ className: "Renda fixa", percent: "100" }] });
  saveDebt(db, newDebt("teste", { name: "Empréstimo Teste", start: "2026-06-10", first: "2026-07-10", count: 12, amount: "300.00", paid: 6 }, "2026-12-15"));
  setAssetValue(db, "Carro Teste", "2026-12-01", "40.000,00", true);
  saveGoals(db, [{ target: "", amount: "3000.00" }]);
  saveRules(db, [[I("Salário"), "5000.00"], [E("Aluguel"), "1500.00"], [E("Supermercado"), "800.00"]].map(([categoryId, amount]) => ({ categoryId: categoryId!, from: "2027-01", to: "2028-12", amount: amount!, variable: false, adjusts: false })));
  // Um fundo imobiliário inventado: preço 100, valor patrimonial 125 e 1,00 por mês.
  const asset = db.prepare("INSERT INTO holding (account, month, as_of, name, value, currency, import_batch_id) VALUES ('Conta Teste', '2026-12', '2026-12-14', ?, ?, 'BRL', ?)");
  const { id: batch } = db.prepare("SELECT id FROM import_batch").get() as { id: number };
  asset.run("TEST11 · Fundos Imobiliários", "4000.00", batch);
  asset.run("Título Teste", "18000.00", batch);
  db.prepare("INSERT INTO setting (name, value) VALUES ('fii-data/TEST11', ?)").run(JSON.stringify({
    ticker: "TEST11", name: "FUNDO FICTICIO", priceDate: "2026-12-14", price: "100.00", priceYearAgo: "100.00", navs: [{ month: "2026-11", value: "125.00" }],
    payments: Array.from({ length: 12 }, (_, i) => ({ id: i + 1, date: i === 0 ? "2025-12-20" : `2026-${String(i).padStart(2, "0")}-20`, amount: "1.00" })),
  }));
  // Conta corrente: 1.000 no começo de novembro, 3.400 no fim dele e 7.450 em 14/12, com um Pix que ainda não está em nenhuma categoria.
  const statement = db.prepare("INSERT INTO statement (account, holder, from_date, to_date, opening_balance, import_batch_id) VALUES ('Conta Exemplo', NULL, ?, ?, ?, ?)");
  statement.run("2026-11-01", "2026-11-30", "1000.00", batch);
  statement.run("2026-12-01", "2026-12-14", "3400.00", batch);
  const line = db.prepare("INSERT INTO statement_line (account, date, amount, description, dedupe_key, import_batch_id) VALUES ('Conta Exemplo', ?, ?, ?, ?, ?)");
  const lines: [string, string, string][] = [
    ["2026-11-05", "5000.00", "Salário Teste"], ["2026-11-10", "-900.00", "Pagamento de fatura Cartão Exemplo"], ["2026-11-12", "-200.00", "Débito Energia Teste"],
    ["2026-11-20", "-1500.00", "Pix Imobiliária Teste"], ["2026-12-05", "5000.00", "Salário Teste"], ["2026-12-10", "-900.00", "Pagamento de fatura Cartão Exemplo"],
    ["2026-12-11", "-50.00", "Pix Desconhecido Teste"],
  ];
  for (const [i, [date, amount, description]] of lines.entries()) line.run(date, amount, description, `teste-${i}`, batch);
  db.prepare("INSERT INTO invoice (account, due_date, total, import_batch_id) VALUES ('Cartão Exemplo', '2026-12-10', '900.00', ?)").run(batch);
  saveDueDay(db, { categoryId: E("Aluguel"), day: 20, account: "Conta Exemplo" });
}

// Abre o app no endereço e devolve a parte principal da tela.
async function open(hash: string): Promise<HTMLElement> {
  location.hash = hash;
  render(createElement(App));
  return screen.getByRole("main");
}
// Espera o cartão com este título aparecer com o texto pedido, e devolve o cartão.
async function card(title: string | RegExp, ...texts: string[]): Promise<HTMLElement> {
  return waitFor(() => {
    const box = screen.getByRole("heading", { name: title }).closest<HTMLElement>("section, details, form")!;
    for (const text of texts) expect(box.textContent).toContain(text);
    return box;
  }, WAIT);
}
const shows = (text: string) => waitFor(() => expect(screen.getByRole("main").textContent).toContain(text), WAIT);
const click = (name: string | RegExp, role = "button") => fireEvent.click(screen.getByRole(role, { name }));

describe("cada tela abre com os valores certos", () => {
  it("Início: sobra, vencimentos, meta, despesas e patrimônio", async () => {
    await open("");
    await shows("Sobrou no mêsR$ 2.400,00Entraram R$ 5.000,00 e saíram R$ 2.600,00.");
    await shows("Sobra: 48%");
    await card("Próximos vencimentos", "O menor saldo é R$ 5.650,00, em 10/01.", "Aluguel · Conta Exemplo− 1.500,005.950,00", "Empréstimo Teste− 300,005.650,00");
    await card("Metas de custos fixos", "2.600,00 de 3.000,00", "restam R$ 400,00");
    await card("Onde foi o dinheiro", "Despesas de novembro", "Habitação2.500,0096,2%");
    await card("Sobra em cada mês", "R$ 26.400,00, 48,0% da renda"); // 11 meses fechados × 2.400
    await shows("Patrimônio em dezembroR$ 67.650,00Tem R$ 69.450,00, deve R$ 1.800,00");
    await shows("Sobra prevista até dez/2028R$ 64.800,00"); // 24 × (5.000 − 2.300)
  });

  it("Início: troca de mês pela seta e pela lista, e o endereço acompanha", async () => {
    await open("#inicio/2026-11");
    await card("Onde foi o dinheiro", "Despesas de novembro");
    click("Mês anterior");
    await card("Onde foi o dinheiro", "Despesas de outubro");
    expect(location.hash).toBe("#inicio/2026-10");
    click("Próximo mês");
    await waitFor(() => expect(location.hash).toBe("#inicio/2026-11"), WAIT);
  });

  it("Lançamentos: lista por dia, e a busca e os filtros mudam o total", async () => {
    await open("#lancamentos/2026");
    await shows("24 lançamentos · R$ 10.800,00"); // 12 × (800 + 100)
    await shows("sexta-feira, 20 de novembro de 2026R$ 900,00");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "restaurante" } });
    await shows("12 lançamentos · R$ 1.200,00");
    fireEvent.change(screen.getByLabelText(/^Sai da conta em/), { target: { value: "2026-12" } });
    await shows("1 lançamento · R$ 100,00");
  });

  it("Planilha: um valor por mês e o total de cada parte", async () => {
    await open("#planilha/2026");
    await screen.findByRole("button", { name: "Supermercado, Nov: 800,00. Editar" }, WAIT);
    const totals = screen.getAllByRole("row", { name: /^Total/ }).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent));
    expect(totals.map((r) => [r.length, r[10]])).toEqual([[12, "5.000,00"], [12, "2.600,00"], [12, "900,00"], [12, "21.000,00"]]);
    click("Supermercado, Nov: 800,00. Editar");
    expect(await screen.findByRole("button", { name: "Cancelar" }, WAIT)).toBeTruthy(); // abre a edição, sem gravar
  });

  it("Planejar: projeção de dois anos, e um cenário muda a sobra sem gravar", async () => {
    await open("#planejar/2026");
    await card(/^Sobra acumulada/, "R$ 64.800,00", "Nenhum mês fica no vermelho.", "202760.000,0027.600,0032.400,00");
    fireEvent.click(await screen.findByLabelText("Contar com uma renda extra"));
    fireEvent.change(screen.getByLabelText("Valor da renda extra em reais"), { target: { value: "100,00" } });
    fireEvent.change(within(screen.getByLabelText("Valor da renda extra em reais").closest("div")!).getByRole("combobox"), { target: { value: "2027-10" } });
    await card(/^Sobra acumulada/, "R$ 65.800,00", "no cenário. Na base: R$ 64.800,00."); // 10 meses × 100
    await shows("Mercado Teste");
  });

  it("Planejar: à vista ou parcelado", async () => {
    await open("#planejar/2026");
    const box = await card("À vista ou parcelado");
    const [cash, count, amount] = within(box).getAllByRole("textbox", { hidden: true });
    for (const [field, value] of [[cash, "1.000,00"], [count, "10"], [amount, "100,00"], [within(box).getAllByRole("textbox", { hidden: true }).at(-1), "10"]] as const) fireEvent.change(field!, { target: { value } });
    await card("À vista ou parcelado", "Parcelado sai R$ 34,86 mais barato", "965,14"); // soma de 100 ÷ 1,10^(k/12), k de 0 a 9
  });

  it("Investimentos: patrimônio, carteira, prazos, rentabilidade e fundos imobiliários", async () => {
    await open("#investimentos/2026");
    await card("Patrimônio", "R$ 67.650,00", "Investimentos22.000,00", "Conta Exemplo7.450,00", "Carro Teste40.000,00", "Dívida: Empréstimo Teste-1.800,00");
    await card("Carteira por instituição", "Conta Teste22.000,00100,0%");
    await card("Liquidez", "R$ 29.450,00 no total");
    await card("Reserva de emergência", "Despesa de um mês típico: R$ 2.600,00.");
    await card(/^Rentabilidade/, "11,57%"); // 1,01 elevado a 11
    await card("Liberdade financeira", "Fev110,002.600,004,2%"); // 11.000 × 1% ÷ 2.600
    await card("Fundos imobiliários", "TEST11 na carteira100,000,0%12,00%0,80Renda + desconto"); // 12 × 1,00 ÷ 100 e 100 ÷ 125
  });

  it("Dívidas e bens: quanto falta e a próxima parcela", async () => {
    await open("#dividas/2026");
    await shows("Quanto devoR$ 1.800,00"); // 6 × 300
    await shows("Meus bensR$ 40.000,00");
    await shows("Próxima parcelaR$ 300,00Empréstimo Teste, 10/01/2027");
    await shows("Parcelas6 em aberto");
    expect(screen.getAllByText("em aberto")).toHaveLength(6);
  });

  it("Relatório: ano, mês e resumo para o IR", async () => {
    await open("#relatorio/2026-11");
    await card("Relatório de 2026", "receita de R$ 60.000,00 e despesa de R$ 31.200,00", "Devem sobrar R$ 28.800,00");
    await card(/^Despesas: /, "R$ 31.200,00", "Habitação › Aluguel18.000,0057,7%");
    click("Mês");
    await shows("Demonstrativo de novembro de 2026");
    await shows("Habitação2.500,002.500,000,000,0%");
    expect(screen.getByRole<HTMLSelectElement>("combobox").value).toBe("2026-11");
    click("Resumo para o IR");
    await card(/^O que você devia em/, "Empréstimo Teste1.800,00");
    await card("O que você tinha", "TEST11");
  });

  it("Extratos: o Pix sem categoria espera a decisão; o resto já está ligado", async () => {
    await open("#extratos/2026");
    await shows("Dez/2026 (1 a decidir)");
    await shows("Pix Desconhecido Teste-50,00");
    await shows("Pagamento de fatura Cartão Exemplo-900,00Pagamento de fatura");
    await shows("Salário Teste5.000,00No orçamento · Salário");
    click(/^Nov\/2026/);
    await shows("Pix Imobiliária Teste-1.500,00No orçamento · Aluguel");
  });

  it("Importar: explica o que aceita e olha a pasta de entrada vazia", async () => {
    await open("#importar/2026");
    await shows("Solte um ou mais arquivos aqui");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull(), WAIT);
  });

  it("Ajustes: contas e categorias; os formulários abrem e fecham", async () => {
    await open("#ajustes/2026");
    await card("Contas de investimento", "Conta Testemeta de 2026: IPCA + 4,00%");
    click("Editar Aluguel");
    expect(screen.getByLabelText<HTMLInputElement>("Nome").value).toBe("Aluguel");
    click("Cancelar");
    click("Editar Conta Teste");
    expect(screen.getByLabelText<HTMLInputElement>("Nome da conta").value).toBe("Conta Teste");
    click("Cancelar");
    expect(screen.queryByRole("button", { name: "Cancelar" })).toBeNull();
  });
});

describe("menu, ano vazio e servidor fora do ar", () => {
  it("o menu troca de tela, e a tela aberta fica marcada", async () => {
    await open("");
    await shows("Entraram R$ 5.000,00");
    click("Relatório");
    await card("Relatório de 2026");
    expect(screen.getByRole("button", { name: "Relatório" }).getAttribute("aria-current")).toBe("page");
  });

  it("ano só com valores esperados: a Planilha fica vazia e o Relatório mostra a previsão", async () => {
    await open("#planilha/2028");
    await shows("Nada em 2028 ainda");
    click("Relatório");
    await card("Relatório de 2028", "Devem sobrar R$ 32.400,00"); // 12 × (5.000 − 2.300)
  });

  it("sem servidor, avisa em vez de mostrar zero", async () => {
    const working = globalThis.fetch;
    vi.stubGlobal("fetch", () => Promise.reject(new Error("fora do ar")));
    try {
      await open("");
      await shows("Não consegui falar com o servidor local. Ele está rodando?");
      expect(screen.getByRole("main").textContent).not.toContain("R$");
    } finally {
      vi.stubGlobal("fetch", working);
    }
  });
});
