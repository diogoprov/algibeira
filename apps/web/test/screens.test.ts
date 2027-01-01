// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { card, click, goTo, open, shows, start, stop, WAIT } from "./demo";

// Abre cada tela e confere os valores principais. O que grava pela tela está em saving.test.ts.

beforeAll(async () => void (await start()));
afterEach(cleanup);
afterAll(stop);

describe("cada tela abre com os valores certos", () => {
  it("Início: sobra, vencimentos, meta, despesas e patrimônio", async () => {
    await open("");
    await shows("Sobrou no mêsR$ 2.400,00Entraram R$ 5.000,00 e saíram R$ 2.600,00.");
    await shows("Sobra: 48%");
    await card("Próximos vencimentos", "O menor saldo é R$ 5.650,00, em 10/01.", "Aluguel · Conta Exemplo−1.500,005.950,00", "Empréstimo Teste−300,005.650,00");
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

  it("Projeção: dois anos, e um cenário ou um corte muda a sobra sem gravar", async () => {
    await open("#projecao/2026");
    await card(/^Sobra acumulada/, "R$ 64.800,00", "Nenhum mês fica no vermelho.", "202760.000,0027.600,0032.400,00");
    fireEvent.click(await screen.findByLabelText("Contar com uma renda extra"));
    fireEvent.change(screen.getByLabelText("Valor da renda extra em reais"), { target: { value: "100,00" } });
    fireEvent.change(within(screen.getByLabelText("Valor da renda extra em reais").closest("div")!).getByRole("combobox"), { target: { value: "2027-10" } });
    await card(/^Sobra acumulada/, "R$ 65.800,00", "no cenário. Na base: R$ 64.800,00."); // 10 meses × 100
    fireEvent.click(screen.getByLabelText("Contar com uma renda extra"));
    goTo("Metas e cortes");
    await card("Onde dá para cortar", "Mercado Teste", "Nada marcado ainda.");
    goTo("Renda e gastos esperados");
    await card("3 valores por mês", "Aluguel");
  });

  it("Projeção: à vista ou parcelado", async () => {
    await open("#projecao/2026");
    const box = await card("À vista ou parcelado");
    const [cash, count, amount] = within(box).getAllByRole("textbox", { hidden: true });
    for (const [field, value] of [[cash, "1.000,00"], [count, "10"], [amount, "100,00"], [within(box).getAllByRole("textbox", { hidden: true }).at(-1), "10"]] as const) fireEvent.change(field!, { target: { value } });
    await card("À vista ou parcelado", "Parcelado sai R$ 34,86 mais barato", "965,14"); // soma de 100 ÷ 1,10^(k/12), k de 0 a 9
  });

  it("Investimentos: cada tela mostra só a sua parte", async () => {
    await open("#carteira/2026");
    await card("Patrimônio", "R$ 67.650,00", "Investimentos22.000,00", "Conta Exemplo7.450,00", "Carro Teste40.000,00", "Dívida: Empréstimo Teste−1.800,00");
    await card("Carteira por instituição", "Conta Teste22.000,00100,0%");
    expect(screen.queryByRole("heading", { name: "Liquidez" })).toBeNull();
    goTo("Liquidez e reserva");
    await card("Liquidez", "R$ 29.450,00 no total");
    await card("Reserva de emergência", "Despesa de um mês típico: R$ 2.600,00.");
    expect(screen.queryByRole("heading", { name: "Patrimônio" })).toBeNull();
    expect(screen.queryByRole("button", { name: "2026" })).toBeNull(); // é a situação de hoje: não há ano para escolher
    goTo("Rentabilidade");
    await card(/^Rentabilidade,/, "11,57%"); // 1,01 elevado a 11
    await card("Liberdade financeira", "Fev110,002.600,004,2%"); // 11.000 × 1% ÷ 2.600
    goTo("Fundos imobiliários");
    await card("Renda e preço dos fundos", "TEST11 na carteira100,000,0% em 12 meses9,60%0,8012,00%—", "Clique em “Atualizar da B3 e da CVM”"); // 12 × 1,00 ÷ 125; 100 ÷ 125; 12 × 1,00 ÷ 100
  });

  it("Ações: os três números ao lado do setor", async () => {
    await open("#acoes/2026");
    await card("Ações brasileiras", "TEST3 na carteira20,002,00setor 1,0010,00setor 10,2020,0%setor 9,0%5,0%50%30/09/2026",
      "Setor na CVM: Setor Teste, ao lado de outras 8 empresas. Contra a do meio, custa mais sobre o patrimônio, custa parecido sobre o lucro e lucra mais sobre o patrimônio.");
  });

  it("Vida: retirada, objetivos, ciclo e riscos", async () => {
    await open("#aposentadoria/2026");
    await card("Quanto dá para retirar", "Contas que entram na soma (1 de 1)");
    goTo("Objetivos");
    await card("Objetivos com valor e prazo", "Nenhum objetivo ainda.");
    goTo("Ciclo de vida");
    await card("Ciclo financeiro de vida", "complete os campos de Quanto dá para retirar, em Aposentadoria.");
    expect(screen.queryByRole("heading", { name: "Quanto dá para retirar" })).toBeNull();
    goTo("Riscos e proteção");
    await card("E se a renda parar", "Invalidez: benefício público, outras rendas e seguro.");
  });

  it("Dívidas: quanto falta e a próxima parcela; Bens: o que vale", async () => {
    await open("#dividas/2026");
    await shows("Quanto devoR$ 1.800,00"); // 6 × 300
    await shows("Próxima parcelaR$ 300,00Empréstimo Teste, 10/01/2027");
    await shows("Parcelas6 em aberto");
    expect(screen.getAllByText("em aberto")).toHaveLength(6);
    goTo("Bens");
    await shows("Meus bensR$ 40.000,00");
    expect(screen.queryByRole("heading", { name: "Empréstimo Teste" })).toBeNull();
  });

  it("Relatórios: ano, mês e Imposto de Renda", async () => {
    await open("#ano/2026-11");
    await card("Relatório de 2026", "receita de R$ 60.000,00 e despesa de R$ 31.200,00", "Devem sobrar R$ 28.800,00");
    await card(/^Despesas: /, "R$ 31.200,00", "Habitação › Aluguel18.000,0057,7%");
    goTo("Mês");
    await shows("Demonstrativo de novembro de 2026");
    await shows("Habitação2.500,002.500,000,000,0%");
    expect(screen.getByRole<HTMLSelectElement>("combobox").value).toBe("2026-11");
    goTo("Imposto de Renda");
    await card(/^O que você devia em/, "Empréstimo Teste1.800,00");
    await card("O que você tinha", "TEST11");
  });

  it("Extratos: o Pix sem categoria espera a decisão; o resto já está ligado", async () => {
    await open("#extratos/2026");
    await shows("Dez/2026 (1 a decidir)");
    await shows("Pix Desconhecido Teste−50,00");
    await shows("Pagamento de fatura Cartão Exemplo−900,00Pagamento de fatura");
    await shows("Salário Teste5.000,00No orçamento · Salário");
    click(/^Nov\/2026/);
    await shows("Pix Imobiliária Teste−1.500,00No orçamento · Aluguel");
  });

  it("Importar: explica o que aceita e olha a pasta de entrada vazia", async () => {
    await open("#importar/2026");
    await shows("Solte um ou mais arquivos aqui");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull(), WAIT);
  });

  it("Ajustes: contas e categorias; os formulários abrem e fecham", async () => {
    await open("#contas/2026");
    await card("Contas de investimento", "Conta Testemeta de 2026: IPCA + 4,00%");
    goTo("Categorias");
    click("Editar Aluguel");
    expect(screen.getByLabelText<HTMLInputElement>("Nome").value).toBe("Aluguel");
    click("Cancelar");
    goTo("Contas");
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
    expect(document.title).toBe("Início · No Fim das Contas");
    expect(screen.queryByRole("button", { name: "Mês" })).toBeNull(); // só o grupo aberto mostra as telas
    goTo("Ano");
    await card("Relatório de 2026");
    expect(screen.getByRole("button", { name: "Ano" }).getAttribute("aria-current")).toBe("page");
    expect(screen.queryByRole("button", { name: "Planilha" })).toBeNull();
    expect(document.title).toBe("Relatório do ano · No Fim das Contas");
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 })); // o teclado segue da tela, não do menu
  });

  it("Voltar e Avançar trocam de tela; o mês escolhido não vira um passo", async () => {
    await open("#inicio/2026-11");
    await card("Onde foi o dinheiro", "Despesas de novembro");
    click("Mês anterior");
    await card("Onde foi o dinheiro", "Despesas de outubro");
    goTo("Dívidas");
    await shows("Quanto devoR$ 1.800,00");
    goTo("Bens");
    await shows("Meus bensR$ 40.000,00");
    history.back();
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Dívidas"), WAIT);
    history.back();
    await card("Onde foi o dinheiro", "Despesas de outubro");
    expect(location.hash).toBe("#inicio/2026-10");
    history.forward();
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Dívidas"), WAIT);
  });

  it.each([["planejar", "Projeção", "projecao"], ["investimentos", "Carteira", "carteira"], ["dividas", "Dívidas", "dividas"], ["relatorio", "Relatório do ano", "ano"], ["ajustes", "Contas", "contas"]])("endereço antigo #%s abre %s", async (old, title, now) => {
    await open(`#${old}/2026`);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(title);
    expect(location.hash).toBe(`#${now}/2026`);
    await waitFor(() => expect(screen.getAllByRole("heading").length).toBeGreaterThan(1), WAIT);
  });

  it("ano só com valores esperados: a Planilha fica vazia e o relatório mostra a previsão", async () => {
    await open("#planilha/2028");
    await shows("Nada em 2028 ainda");
    goTo("Ano");
    await card("Relatório de 2028", "Devem sobrar R$ 32.400,00"); // 12 × (5.000 − 2.300)
  });

  it("janela estreita: os nomes das linhas vão para uma legenda embaixo do gráfico", async () => {
    const wide = globalThis.ResizeObserver;
    vi.stubGlobal("ResizeObserver", class {
      constructor(private tell: (e: { contentRect: { width: number } }[]) => void) {}
      observe() { this.tell([{ contentRect: { width: 320 } }]); }
      disconnect() {}
    });
    try {
      await open("#rentabilidade/2026");
      const box = await card("Liberdade financeira");
      await waitFor(() => expect(box.querySelector(".line-legend")?.textContent).toMatch(/^No ano \d+,\d+%No mês \d+,\d+%$/), WAIT);
      expect(box.querySelector(".end-label")).toBeNull();
    } finally {
      vi.stubGlobal("ResizeObserver", wide);
    }
  });

  it("sem servidor, avisa em vez de mostrar zero", async () => {
    const working = globalThis.fetch;
    vi.stubGlobal("fetch", () => Promise.reject(new Error("fora do ar")));
    try {
      await open("");
      await shows("O servidor local não respondeu.");
      expect(screen.getByRole("main").textContent).not.toContain("R$");
    } finally {
      vi.stubGlobal("fetch", working);
    }
  });
});
