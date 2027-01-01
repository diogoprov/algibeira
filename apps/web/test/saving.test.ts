// @vitest-environment jsdom
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { cleanup, configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { money } from "@finapp/core";
import { addAccount, setManualCell } from "@finapp/store";
import { putTransactions } from "../../../packages/store/test/helpers.js";
import { payslipPdf } from "../../../packages/store/test/pdf.js";
import { card, click, E, goTo, I, open, shows, start, stop, WAIT } from "./demo";

// O que grava pela tela: cada teste começa com um banco novo e confere o que ficou nele, e que nada muda antes da confirmação.

configure({ defaultHidden: true }); // também o que está numa parte recolhida da tela
let db: DatabaseSync;
let inbox: string;
beforeEach(async () => void ({ db, inbox } = await start()));
afterEach(stop);

// Tudo o que há no banco, para provar que nada mudou.
const everything = () =>
  JSON.stringify((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}"`).all()]));
const row = (sql: string, ...args: string[]) => ({ ...db.prepare(sql).get(...args) });
const rows = (sql: string, ...args: string[]) => db.prepare(sql).all(...args).map((r) => ({ ...r }));
const cell = (category: string, month: number) => row("SELECT amount, provenance FROM budget_cell WHERE category_id = ? AND year = 2026 AND month = ?", category, String(month));
const type = (label: string | RegExp, value: string, box: HTMLElement = document.body) => fireEvent.change(within(box).getByLabelText(label), { target: { value } });
const pick = (label: string | RegExp, id: string, box: HTMLElement = document.body) => {
  const input = within(box).getByLabelText(label);
  fireEvent.click(input);
  fireEvent.click(input.closest(".picker")!.querySelector(`[data-value="${id}"]`)!);
};
const press = (box: HTMLElement, name: string | RegExp) => fireEvent.click(within(box).getByRole("button", { name }));
const alerts = (text: string | RegExp) => waitFor(() => expect(screen.getAllByRole("alert").map((a) => a.textContent).join("\n")).toMatch(text), WAIT);
const until = (check: () => void) => waitFor(check, WAIT);

describe("Planilha", () => {
  it("mês fechado: pergunta antes, e só grava depois do sim", async () => {
    await open("#planilha/2026");
    fireEvent.click(await screen.findByRole("button", { name: "Energia, Nov: 200,00. Editar" }, WAIT));
    const before = everything();
    type(/^Valor/, "250,00");
    click("Gravar");
    await shows("De R$ 200,00 para R$ 250,00. Este mês já fechou.");
    expect(everything()).toBe(before);
    click("Voltar");
    click("Gravar");
    fireEvent.click(await screen.findByRole("button", { name: "Gravar assim mesmo" }, WAIT));
    await screen.findByRole("button", { name: "Energia, Nov: 250,00. Editar" }, WAIT);
    expect(cell(E("Energia"), 11)).toEqual({ amount: "250", provenance: "manual" });
  });

  it("valor errado: explica e não grava; Esc fecha", async () => {
    await open("#planilha/2026");
    fireEvent.click(await screen.findByRole("button", { name: "Energia, Dez: 200,00. Editar" }, WAIT));
    const before = everything();
    type(/^Valor/, "abc");
    click("Gravar");
    await alerts(/./);
    expect(everything()).toBe(before);
    fireEvent.keyDown(screen.getByLabelText(/^Valor/), { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Gravar" })).toBeNull();
  });

  it("apagar o digitado também pede confirmação", async () => {
    await open("#planilha/2026");
    fireEvent.click(await screen.findByRole("button", { name: "Energia, Nov: 200,00. Editar" }, WAIT));
    const before = everything();
    click("Apagar o digitado");
    await shows("De R$ 200,00 para vazio.");
    expect(everything()).toBe(before);
    click("Apagar");
    await screen.findByRole("button", { name: "Energia, Nov: vazio. Editar" }, WAIT);
    expect(cell(E("Energia"), 11)).toEqual({});
  });
});

describe("Lançamentos", () => {
  const id = () => row("SELECT id FROM txn WHERE description = 'Mercado Teste' AND cash_date = '2026-12-10'").id as number;
  const first = async (name: string) => (await screen.findAllByRole("listitem", {}, WAIT)).find((li) => li.textContent!.includes(name))!;

  it("troca a categoria de uma compra, e Desfazer volta ao que era", async () => {
    await open("#lancamentos/2026");
    const before = row("SELECT category_id, user_category_id FROM txn WHERE id = ?", String(id()));
    pick("Categoria de Mercado Teste", E("Vestuário"), await first("Mercado Teste"));
    fireEvent.click(await screen.findByRole("button", { name: "Desfazer" }, WAIT));
    await until(() => expect(screen.queryByRole("button", { name: "Desfazer" })).toBeNull());
    expect(row("SELECT category_id, user_category_id FROM txn WHERE id = ?", String(id()))).toEqual(before);
    pick("Categoria de Mercado Teste", E("Vestuário"), await first("Mercado Teste"));
    await until(() => expect(row("SELECT user_category_id AS c FROM txn WHERE id = ?", String(id()))).toEqual({ c: E("Vestuário") }));
  });

  it("divide uma compra: o resto fica na categoria, o total não muda, e dá para juntar de novo", async () => {
    await open("#lancamentos/2026");
    const before = everything();
    const item = await first("Mercado Teste");
    press(item, "Dividir Mercado Teste");
    pick("Categoria da parte 1", E("Vestuário"), item);
    type("Valor da parte 1", "900,00", item);
    expect(within(item).getByRole<HTMLButtonElement>("button", { name: "Gravar divisão" }).disabled).toBe(true); // mais que a compra
    type("Valor da parte 1", "300,00", item);
    expect(item.textContent).toContain("Ficam R$ 500,00 em Supermercado.");
    expect(everything()).toBe(before);
    press(item, "Gravar divisão");
    await shows("Dividido: Supermercado R$ 500,00 + Vestuário R$ 300,00");
    await shows("24 lançamentos · R$ 10.800,00");
    expect(rows("SELECT * FROM txn_part")).toMatchObject([{ txn_id: id(), category_id: E("Vestuário"), amount: "300" }]);
    press(item, "Dividir Mercado Teste");
    press(item, "Juntar de novo");
    await until(() => expect(rows("SELECT * FROM txn_part")).toEqual([]));
  });

  it("fila de revisão: uma escolha vale para todos os de mesmo nome", async () => {
    putTransactions(db, ["2026-10-05", "2026-11-05"].map((date) => ({
      account: "Cartão Exemplo", date, cashDate: "2026-12-10", amount: money("10", "BRL"), description: "Loja Repetida", categoryId: E("Outros"), installment: null,
    })));
    await open("#lancamentos/2026");
    fireEvent.click(await screen.findByRole("button", { name: "Para revisar (2)" }, WAIT));
    const before = everything();
    pick("Categoria para todos: Loja Repetida", E("Cursos"));
    expect(everything()).toBe(before); // escolher não grava; o botão, sim
    click("Aplicar aos 2");
    await shows("Para revisar (0)");
    expect(rows("SELECT user_category_id AS c FROM txn WHERE description = 'Loja Repetida'")).toEqual([{ c: E("Cursos") }, { c: E("Cursos") }]);
  });
});

describe("Extratos", () => {
  const pix = async () => (await screen.findByText("Pix Desconhecido Teste", {}, WAIT)).closest("tr")!;

  it("Falta lançar soma na categoria do mês; desfazer tira", async () => {
    await open("#extratos/2026");
    const before = everything();
    press(await pix(), "Falta lançar"); // sem categoria, diz o que falta em vez de ficar apagado
    expect((await pix()).textContent).toContain("Escolha a categoria antes.");
    pick("Categoria de Pix Desconhecido Teste", E("Energia"), await pix());
    expect((await pix()).textContent).not.toContain("Escolha a categoria antes.");
    expect(everything()).toBe(before);
    press(await pix(), "Falta lançar");
    await until(async () => expect((await pix()).textContent).toContain("Lançado · Energia"));
    goTo("Planilha");
    await screen.findByRole("button", { name: "Energia, Dez: 250,00. Editar" }, WAIT); // 200 + 50
    goTo("Conferir extratos");
    press(await pix(), "desfazer");
    await until(async () => expect((await pix()).textContent).toContain("Falta lançar"));
    expect(everything()).toBe(before);
  });

  it("Já no orçamento só liga: a categoria não muda", async () => {
    await open("#extratos/2026");
    const before = cell("expense/Habitação/Energia", 12);
    expect(before).toMatchObject({ amount: expect.stringMatching(/^200/) });
    pick("Categoria de Pix Desconhecido Teste", E("Energia"), await pix());
    press(await pix(), "Já no orçamento");
    await until(() => expect(rows("SELECT decision FROM statement_line WHERE decision IS NOT NULL")).toEqual([{ decision: "budgeted" }]));
    expect(cell("expense/Habitação/Energia", 12)).toEqual(before);
  });

  it("corrige uma ligação que o app fez sozinho", async () => {
    await open("#extratos/2026");
    const salary = async () => (await screen.findByText("Salário Teste", {}, WAIT)).closest("tr")!;
    press(await salary(), "corrigir");
    press(await salary(), "Fora do orçamento");
    await until(() => expect(rows("SELECT decision FROM statement_line WHERE decision IS NOT NULL")).toEqual([{ decision: "outside" }]));
    await until(async () => expect(within(await salary()).queryByRole("button", { name: "Fora do orçamento" })).toBeNull());
    expect((await salary()).textContent).toContain("Fora do orçamento");
  });
});

describe("Importar", () => {
  const csv = (name: string, ...lines: string[]) => new File([`Data;Estabelecimento;Portador;Valor;Parcela\n${lines.join("\n")}\n`], name, { lastModified: 1 });
  const january = () => csv("Fatura2027-01-10.csv", "20/12/2026;LOJA FICTICIA;FULANO;R$ 120,00;-", "21/12/2026;OUTRA FICTICIA;FULANO;R$ 30,00;-");
  const drop = async (...files: File[]) => {
    const zone = (await screen.findByText("Solte um ou mais arquivos aqui", {}, WAIT)).parentElement!;
    fireEvent.dragOver(zone);
    fireEvent.drop(zone, { dataTransfer: { files } });
  };

  it("fatura: a prévia não grava, Cancelar desiste, e gravar põe as compras no mês do vencimento", async () => {
    await open("#importar/2026");
    const before = everything();
    await drop(january());
    await card("Prévia da fatura: nada foi gravado ainda", "Cartão XP, vencimento 10/01/2027 · total R$ 150,00", "0 já no banco, 2 novas", "LOJA FICTICIA");
    expect(everything()).toBe(before);
    click("Cancelar");
    expect(everything()).toBe(before);
    await drop(january());
    fireEvent.click(await screen.findByRole("button", { name: "Gravar fatura" }, WAIT));
    await card("Fatura gravada");
    expect(rows("SELECT cash_date AS d, amount FROM txn WHERE account = 'Cartão XP' ORDER BY id")).toEqual([{ d: "2027-01-10", amount: "120" }, { d: "2027-01-10", amount: "30" }]);
    const after = everything();
    click("Importar outro");
    await drop(january());
    await card("Fatura já importada");
    expect(everything()).toBe(after);
  });

  it("fatura de mês fechado: só grava depois de marcar que conferiu", async () => {
    await open("#importar/2026");
    const before = everything();
    await drop(csv("Fatura2026-10-10.csv", "20/09/2026;LOJA FICTICIA;FULANO;R$ 50,00;-"));
    await card(/^Prévia da fatura/, "O mês de outubro de 2026 já está fechado.", "R$ 2.600,00 → R$ 2.650,00");
    const button = screen.getByRole<HTMLButtonElement>("button", { name: "Gravar fatura" });
    expect(button.disabled).toBe(true);
    expect(everything()).toBe(before);
    fireEvent.click(screen.getByLabelText("Conferi e quero gravar"));
    fireEvent.click(button);
    await card("Fatura gravada");
  });

  it("vários arquivos: um por vez; o que não dá para ler não trava a fila", async () => {
    await open("#importar/2026");
    const before = everything();
    await drop(new File(["nada"], "estranho.pdf"), january());
    fireEvent.click(await screen.findByRole("button", { name: "Próximo arquivo" }, WAIT));
    await card(/^Prévia da fatura/);
    await card("Arquivos (2)", "estranho.pdfnão gravado", "Fatura2027-01-10.csvna tela");
    expect(everything()).toBe(before);
  });

  it("holerite: a prévia não grava; gravado, aparece no Imposto de Renda e pode ser corrigido", async () => {
    await open("#importar/2026");
    const before = everything();
    const slip = (date: string, name: string) => new File([new Uint8Array(payslipPdf(date))], name);
    await drop(slip("30/11/2026", "holerite.pdf"));
    await card("Prévia: holerite, nada foi gravado ainda", "EMPRESA EXEMPLO LTDA · pago em 11/2026, conta no imposto de 2026", "Renda tributável, com férias e sem 13º10.000,00", "isento ou 13º80,00", "Não muda o orçamento");
    expect(everything()).toBe(before);
    click("Gravar holerite");
    await card("Holerite gravado");
    click("Importar outro");
    await drop(slip("15/11/2026", "outro.pdf"));
    await card(/^Prévia: holerite/, "Já há um holerite deste mês desta fonte.");
    click("Cancelar");
    cleanup();
    await open("#ir/2026");
    const box = await card(/^Simplificada ou completa/, "Dos holerites e informes", "EMPRESA EXEMPLO LTDA20.000,001.800,003.000,00holerite de nov; dez repete o holerite anterior; sem holerite e fora da conta: jan a out", "é uma previsão");
    press(box, "Digitar os valores de EMPRESA EXEMPLO LTDA");
    expect(box.textContent).toContain("Vale o que você digitou abaixo.");
    expect(box.textContent).toContain("Renda tributável20.000,0020.000,00"); // não soma em dobro
    type("Nome", "Empresa Exemplo", box);
    expect(box.textContent).toContain("Confira se a mesma fonte não está duas vezes.");
    press(box, "Remover Empresa Exemplo");
    expect(box.textContent).not.toContain("Vale o que você digitou");
  });

  it("pasta de entrada: revisa e grava um extrato, sem mudar o arquivo original", async () => {
    const path = join(inbox, "extrato.ofx");
    const t = (type: string, day: string, amount: string, memo: string) => `<STMTTRN>\n<TRNTYPE>${type}\n<DTPOSTED>${day}\n<TRNAMT>${amount}\n<FITID>1\n<MEMO>${memo}\n</STMTTRN>\n`;
    const text = `OFXHEADER:100\nDATA:OFXSGML\nVERSION:102\nENCODING:USASCII\nCHARSET:1252\n\n<OFX>\n<BANKMSGSRSV1><STMTTRNRS><STMTRS>\n<CURDEF>BRL\n<BANKACCTFROM>\n<BANKID>0341\n<ACCTID>0000\n</BANKACCTFROM>\n<BANKTRANLIST>\n<DTSTART>20261201\n<DTEND>20261214\n${t("DEBIT", "20261202", "-10.00", "TARIFA FICTICIA")}${t("CREDIT", "20261210", "30.00", "PIX FICTICIO")}</BANKTRANLIST>\n<LEDGERBAL>\n<BALAMT>120.00\n<DTASOF>20261214\n</LEDGERBAL>\n</STMTRS></STMTTRNRS></BANKMSGSRSV1>\n</OFX>\n`;
    writeFileSync(path, text);
    await open("#importar/2026");
    await card("Na pasta de entrada (1)", "extrato.ofx");
    const before = everything();
    click("Revisar arquivo");
    await card("Prévia do extrato: nada foi gravado ainda", "Conta Itaú, de 01/12/2026 a 14/12/2026", "2 lançamentos novos, 0 já no app.");
    expect(everything()).toBe(before);
    click("Gravar extrato");
    await card("Extrato gravado");
    expect(rows("SELECT date, amount FROM statement_line WHERE account = 'Conta Itaú' ORDER BY date")).toEqual([{ date: "2026-12-02", amount: "-10" }, { date: "2026-12-10", amount: "30" }]);
    await until(() => expect(screen.queryByRole("heading", { name: /^Na pasta de entrada/ })).toBeNull());
    expect(readFileSync(path, "utf8")).toBe(text);
  });
});

describe("Dívidas e bens", () => {
  it("paga uma parcela com desconto e volta atrás", async () => {
    await open("#dividas/2026");
    await shows("Quanto devoR$ 1.800,00");
    const before = everything();
    click("Pagar a parcela 7");
    type("Valor pago (R$)", "abc");
    click("Gravar pagamento");
    await alerts("Use um valor como 1.234,00.");
    expect(everything()).toBe(before);
    type("Valor pago (R$)", "280,00");
    click("Gravar pagamento");
    await shows("Quanto devoR$ 1.500,00");
    await shows("20,00280,00 em 15/12/2026"); // desconto e valor pago
    click("Mudar o pagamento da parcela 7");
    click("Voltar para em aberto");
    await shows("Quanto devoR$ 1.800,00");
    expect(everything()).toBe(before);
  });

  it("anota uma cotação do banco, e o valor para quitar cai", async () => {
    await open("#dividas/2026");
    await shows("Quanto devoR$ 1.800,00");
    type(/^Banco cobra/, "270,00");
    click("Gravar cotação");
    await shows("estimado com o desconto de");
    expect(screen.getByRole("main").textContent).not.toContain("Quanto devoR$ 1.800,00");
    expect(rows("SELECT * FROM debt").length).toBe(1);
    const quoted = everything(); // com a cotação, aparece o simulador, que não grava
    type(/^Valor extra/, "abc");
    await alerts("Use números como 6.000,00 e 14,5.");
    expect(everything()).toBe(quoted);
  });

  it("cancelar uma dívida nova não grava nada", async () => {
    await open("#dividas/2026");
    await shows("Quanto devoR$ 1.800,00");
    const before = everything();
    click("Nova dívida");
    type("Nome", "Curso Teste");
    click("Cancelar");
    expect(screen.queryByLabelText("Nome")).toBeNull();
    expect(everything()).toBe(before);
  });

  it("cria uma dívida, e só apaga depois de confirmar", async () => {
    await open("#dividas/2026");
    fireEvent.click(await screen.findByRole("button", { name: "Nova dívida" }, WAIT));
    type("Nome", "Curso Teste");
    type("Data do contrato", "2026-12-01");
    type("Vencimento da 1ª parcela", "2027-01-05");
    type("Número de parcelas", "10");
    type("Valor de cada parcela (R$)", "50,00");
    click("Gravar dívida");
    await shows("Quanto devoR$ 2.300,00"); // 1.800 + 10 × 50
    const both = everything();
    const course = await card("Curso Teste", "0 de 10 parcelas pagas");
    press(course, "Apagar dívida");
    press(course, "Manter");
    expect(everything()).toBe(both);
    press(course, "Apagar dívida");
    press(course, "Apagar de vez");
    await shows("Quanto devoR$ 1.800,00");
    expect(rows("SELECT * FROM debt").length).toBe(1);
  });

  it("bens: atualiza o valor, recusa nome repetido e só remove depois de confirmar", async () => {
    await open("#bens/2026");
    fireEvent.click(await screen.findByRole("button", { name: "Atualizar valor de Carro Teste" }, WAIT));
    const box = await card("O que você tem");
    type("Valor (R$)", "35.000,00", box);
    press(box, "Gravar valor");
    await shows("Meus bensR$ 35.000,00");
    const before = everything();
    press(box, "Novo bem");
    type("Nome", "carro teste", box);
    type("Valor (R$)", "1,00", box);
    press(box, "Gravar valor");
    await alerts("já está na lista");
    press(box, "Cancelar");
    press(box, "Remover o valor de Carro Teste em 15/12/2026");
    press(box, "Não");
    expect(everything()).toBe(before);
    press(box, "Remover o valor de Carro Teste em 15/12/2026");
    press(box, "Sim");
    await shows("Meus bensR$ 40.000,00");
  });
});

describe("Planejar", () => {
  it("metas: valor errado não grava; o certo aparece no Início", async () => {
    await open("#metas/2026");
    const box = await card("Metas de custos fixos");
    const before = everything();
    type("Meta: Habitação", "abc", box);
    press(box, "Gravar metas");
    await alerts("Habitação: use um valor como 1.234,00");
    expect(everything()).toBe(before);
    type("Meta: Habitação", "2.000,00", box);
    press(box, "Gravar metas");
    await card("Metas de custos fixos", "Metas gravadas.");
    goTo("Início");
    await card("Metas de custos fixos", "2.500,00 de 2.000,00");
  });

  it("valores esperados: editar, criar e remover mudam a projeção", async () => {
    await open("#esperados/2026");
    await card(/^Sobra acumulada/, "R$ 64.800,00");
    const box = await card("3 valores por mês");
    const before = everything();
    press(box, "Editar Aluguel, Jan/2027");
    type(/^Valor por mês/, "1.600,00", box);
    press(box, "Cancelar");
    expect(everything()).toBe(before);
    press(box, "Editar Aluguel, Jan/2027");
    type(/^Valor por mês/, "1.600,00", box);
    press(box, "Gravar");
    await card(/^Sobra acumulada/, "R$ 62.400,00"); // 24 × 100 a menos
    press(box, "Novo gasto");
    pick(/^Gasto/, E("Cursos"), box);
    type(/^Valor por mês/, "1.000,00", box);
    type("De", "2027-03", box);
    type("até", "2027-03", box);
    press(box, "Gravar");
    await card(/^Sobra acumulada/, "R$ 61.400,00");
    press(box, "Editar Cursos, Mar/2027");
    const kept = everything();
    press(box, "Remover");
    expect(box.textContent).toContain("Remover Cursos da projeção? Não dá para desfazer.");
    press(box, "Não");
    press(box, "Remover");
    press(box, "Cancelar"); // a pergunta não sobra para o próximo item aberto
    press(box, "Editar Cursos, Mar/2027");
    expect(within(box).queryByRole("button", { name: "Sim, remover" })).toBeNull();
    expect(everything()).toBe(kept);
    press(box, "Remover");
    press(box, "Sim, remover");
    await card(/^Sobra acumulada/, "R$ 62.400,00");
  });
});

describe("Investimentos", () => {
  it("prazos e reserva de emergência", async () => {
    await open("#liquidez/2026");
    const liquidity = await card("Liquidez", "Falta o prazo de 1 investimento.");
    const before = everything();
    type("Prazo de Título Teste", "u", liquidity);
    press(liquidity, "Gravar prazos");
    await alerts("Título Teste: digite o número de dias");
    expect(everything()).toBe(before);
    type("Dias até receber: Título Teste", "1", liquidity);
    press(liquidity, "Gravar prazos");
    await card("Liquidez", "Prazos gravados.");
    const reserve = await card("Reserva de emergência");
    fireEvent.click(within(reserve).getByLabelText(/^Título Teste/));
    type("Sua meta, em meses de despesa", "10", reserve);
    press(reserve, "Gravar reserva");
    await card("Reserva de emergência", "Reserva gravada.", "Faltam R$ 8.000,00 para 10 meses."); // 10 × 2.600 − 18.000
  });

  it("reserva: avisa o que está nela sem prazo para receber", async () => {
    await open("#liquidez/2026");
    const reserve = await card("Reserva de emergência");
    fireEvent.click(within(reserve).getByLabelText(/^Título Teste/));
    press(reserve, "Gravar reserva");
    await card("Reserva de emergência", "R$ 18.000,00 da reserva não chega em até um mês, ou está sem prazo: Título Teste");
  });

  it("retirada: usa o que o app mediu, faz a conta na hora e só grava no botão", async () => {
    await open("#aposentadoria/2026");
    const box = await card("Quanto dá para retirar", "Para calcular, preencha o nascimento, a idade de parar, até que idade o dinheiro precisa durar e o rendimento médio.", "em média R$ 900,00 por mês");
    const before = everything();
    type("Nascimento (mês/ano)", "12/1986", box); // 40 anos
    expect(box.textContent).toContain("Até que idade vive quem nasceu em 1986");
    type("Parar com que idade", "41", box);
    type("O dinheiro dura até que idade", "40", box);
    expect(box.textContent).toContain("maior que a de parar");
    type("O dinheiro dura até que idade", "43", box);
    type("Médio", "3,5", box);
    // Sem rendimento: 22.000 + 12 × 900 = 32.800, em 24 meses.
    expect(within(box).getByRole("row", { name: /^Patrimônio aos 41 anos/ }).textContent).toContain("32.800,00");
    expect(within(box).getByRole("row", { name: /^Retirada por mês até os 43/ }).textContent).toContain("1.366,67");
    // Vazia, a renda é a despesa: (24 × 2.600 − 22.000) ÷ 12 = 3.366,67 sem rendimento; e nunca acabar não dá.
    expect(within(box).getByRole("row", { name: /^Para durar até os 43 anos/ }).textContent).toContain("3.366,67");
    expect(within(box).getByRole("row", { name: /^Para nunca acabar/ }).textContent).toContain("não há valor que baste");
    expect(box.textContent).toContain("Com a aplicação de R$ 900,00 por mês, faltam");
    type("Renda por mês que você quer ao parar (R$)", "1.200,00", box); // (28.800 − 22.000) ÷ 12 = 566,67
    expect(box.textContent).toContain("A aplicação de R$ 900,00 por mês já cobre isso.");
    expect(everything()).toBe(before);
    press(box, "Gravar retirada");
    await card("Quanto dá para retirar", "Retirada gravada.");
    cleanup();
    await open("#aposentadoria/2026");
    const again = await card("Quanto dá para retirar", "Parando aos 41 anos");
    expect(within(again).getByLabelText<HTMLInputElement>("Nascimento (mês/ano)").value).toBe("12/1986");
    expect(within(again).getByLabelText<HTMLInputElement>("Renda por mês que você quer ao parar (R$)").value).toBe("1.200,00");
    fireEvent.click(within(again).getByLabelText(/^Conta Teste/)); // fora da soma
    expect(again.textContent).toContain("Parte de R$ 0,00");
    const saved = everything();
    type("Aposentadoria por mês (R$)", "abc", again);
    press(again, "Gravar retirada");
    await alerts("Use valores como 1.234,00.");
    expect(everything()).toBe(saved);
  });

  it("retirada: quem resgatou mais do que aplicou precisa digitar a aplicação", async () => {
    setManualCell(db, { category: "investContribution/Investimentos/Conta Teste", month: "2026-11", amount: "-21000.00" }, true);
    await open("#aposentadoria/2026");
    const box = await card("Quanto dá para retirar", "a aplicação por mês", "em 11 meses fechados, você resgatou mais do que aplicou, R$ 1.090,91 por mês"); // (10 × 900 − 21.000) ÷ 11
    expect(within(box).getByLabelText<HTMLInputElement>("Aplicação por mês até parar (R$)").placeholder).toBe("");
    // Quanto guardar não depende da aplicação de hoje. Baixo: (24 × 1.000 − 22.000) ÷ 12 = 166,67, com o centavo para cima.
    for (const [label, value] of [["Nascimento (mês/ano)", "12/1986"], ["Parar com que idade", "41"], ["O dinheiro dura até que idade", "43"], ["Médio", "0,01"], ["Renda por mês que você quer ao parar (R$)", "1.000,00"]] as const) type(label, value, box);
    expect(within(box).getByRole("row", { name: /^Para durar até os 43 anos/ }).textContent).toMatch(/^Para durar até os 43 anos166,67/);
    expect(box.textContent).not.toContain("Com a aplicação de");
    type("Renda por mês que você quer ao parar (R$)", "900,00", box); // 24 × 900 < 22.000
    expect(box.textContent).toContain("o que você já tem basta.");
  });

  it("retirada: a aposentadoria antecipa a idade de viver de renda, e tudo volta como foi digitado", async () => {
    await open("#aposentadoria/2026");
    const box = await card("Quanto dá para retirar", "Para calcular");
    for (const [label, value] of [["Nascimento (mês/ano)", "12/1986"], ["Parar com que idade", "30"], ["O dinheiro dura até que idade", "43"], ["Aplicação por mês até parar (R$)", "900"], ["Médio", "3"], ["Alto", "5,5"]] as const) type(label, value, box);
    const ages = () => within(box).getByRole("row", { name: /^Idade para viver de renda gastando/ }).textContent;
    expect(box.textContent).toContain("Parando hoje"); // já passou dos 30
    expect(box.textContent).toContain("parando hoje, não há mais tempo para guardar");
    expect(ages()).toContain("41 anos e 9 meses"); // 22.000 + 900t ≥ 2.600 × (36 − t) → t = 20,5, sem aposentadoria e sem rendimento
    type("Aposentadoria por mês (R$)", "2.600,00", box);
    type("A partir de que idade", "41", box);
    expect(box.textContent).toContain("Brasil"); // sem estado escolhido
    const country = within(box).getByRole("row", { name: /^Homens/ }).textContent;
    type("Estado onde você mora", "DF", box);
    expect(within(box).getByRole("row", { name: /^Homens/ }).textContent).not.toBe(country);
    expect(box.textContent).toMatch(/a média muda \+\d,\d ano para mulheres e \+\d,\d ano para homens/);
    expect(ages()).toContain("40 anos e 3 meses"); // 22.000 + 900t ≥ 2.600 × (12 − t) → t = 2,6
    expect(within(box).getByRole("row", { name: /^Idade para viver de renda sem gastar/ }).textContent).toContain("41 anos");
    press(box, "Gravar retirada");
    await card("Quanto dá para retirar", "Retirada gravada.");
    cleanup();
    await open("#aposentadoria/2026");
    const again = await card("Quanto dá para retirar", "junto com a aposentadoria de R$ 2.600,00 a partir dos 41");
    for (const [label, value] of [["Aplicação por mês até parar (R$)", "900,00"], ["A partir de que idade", "41"], ["Alto", "5,5"], ["Estado onde você mora", "DF"]] as const) expect(within(again).getByLabelText<HTMLInputElement>(label).value).toBe(value);
  });

  it("objetivos: calcula, confere com a reserva, mostra o efeito no ciclo e só grava no botão", async () => {
    await open("#objetivos/2026");
    const box = await card("Objetivos com valor e prazo", "Nenhum objetivo ainda.");
    const before = everything();
    const fill = (values: Record<string, string>) => { for (const [label, value] of Object.entries(values)) type(label, value, box); };
    fill({ Objetivo: "Viagem", "Por que importa": "Descansar", "Quanto custa hoje (R$)": "12.000,00", "Já separado (R$)": "3.000,00", "Para quando (mês/ano)": "11/2026" });
    press(box, "Acrescentar objetivo");
    expect(box.textContent).toContain("Viagem: use um mês a partir de agora.");
    type("Para quando (mês/ano)", "6/2027", box);
    press(box, "Acrescentar objetivo"); // (12.000 − 3.000) ÷ 6
    expect(within(box).getByRole("row", { name: /^Viagem/ }).textContent).toMatch(/Até 06\/2027\. Custa 12\.000,00, com 3\.000,00 já separados\..*9\.000,001\.500,00$/);
    expect(box.textContent).toContain("no rendimento baixo: R$ 1.500,00 por mês. Você aplica R$ 900,00 por mês: faltam R$ 600,00.");
    expect(box.textContent).toContain("Para ver o efeito no ciclo financeiro de vida, complete");
    const calc = await card("Quanto dá para retirar", "Para calcular");
    for (const [label, value] of [["Nascimento (mês/ano)", "12/1986"], ["Parar com que idade", "41"], ["O dinheiro dura até que idade", "42"], ["Médio", "0,01"]] as const) type(label, value, calc);
    // 32.800 − 12 × 2.600 = 1.600 e um pouco de rendimento; com a viagem, 20.800 pagam 8 meses.
    expect(box.textContent).toMatch(/com os objetivos, o dinheiro acaba aos 41 anos e 8 meses; sem eles, sobram R\$ 1\.60\d,\d\d aos 42 anos\./);
    // Há 22.000 investidos e 7.450 na conta. Com o Título Teste na reserva, sobram 11.450.
    press(box, "Alterar Viagem");
    fill({ "Já separado (R$)": "11.500,00" });
    press(box, "Trocar objetivo");
    expect(box.textContent).not.toContain("O mesmo dinheiro");
    expect(everything()).toBe(before);
    press(box, "Alterar Viagem");
    press(box, "Cancelar");
    expect(within(box).getByLabelText<HTMLInputElement>("Objetivo").value).toBe("");
    fill({ Objetivo: "Curso", "Quanto custa hoje (R$)": "600,00", "Para quando (mês/ano)": "12/2027" });
    press(box, "Acrescentar objetivo");
    press(box, "Alterar Curso"); // nada separado: o campo volta vazio, não "0,00"
    expect(within(box).getByLabelText<HTMLInputElement>("Já separado (R$)").value).toBe("");
    press(box, "Cancelar");
    press(box, "Remover Curso");
    press(box, "Gravar objetivos");
    await card("Objetivos com valor e prazo", "Objetivos gravados.");
    goTo("Liquidez e reserva");
    const reserve = await card("Reserva de emergência");
    fireEvent.click(within(reserve).getByLabelText(/^Título Teste/));
    press(reserve, "Gravar reserva");
    await card("Reserva de emergência", "Reserva gravada.");
    goTo("Objetivos");
    await card("Objetivos com valor e prazo", "Você separou R$ 11.500,00 para os objetivos, mas fora da reserva de emergência há R$ 11.450,00");
    cleanup();
    await open("#objetivos/2026");
    const again = await card("Objetivos com valor e prazo", "Descansar", "11.500,00");
    press(again, "Remover Viagem");
    expect(again.textContent).toContain("Nenhum objetivo ainda.");
  });

  it("riscos e proteção: calcula na hora, avisa do seguro que vence antes e só grava no botão", async () => {
    await open("#riscos/2026");
    // Mês típico de 2.600, com 300 de parcelas. 12 × 2.600 na perda da renda.
    const box = await card("E se a renda parar", "31.200,00", "faltam 31.200,00", "informe por quantos anos", "Benefício públiconão informadonão informadonão informado", "Na invalidez e na morte, a dívida inteira sai do patrimônio", "Perda da renda: benefício público, outras rendas e reserva de emergência.");
    const before = everything();
    const death = within(box).getByRole("group", { name: "Morte" });
    expect(within(death).getByLabelText<HTMLInputElement>("Gasto por mês (R$)").placeholder).toBe("usa 2.300,00");
    for (const [label, value] of [["Por quantos anos", "10"], ["Benefício público por mês (R$)", "1.000,00"], ["Benefício por quantos anos", "5"], ["Outras rendas por mês (R$)", "0"]] as const) type(label, value, death);
    // 120 × 2.300 − 60 × 1.000 − 22.000 investidos + 1.800 de dívida.
    await card("E se a renda parar", "276.000,00", "− 60.000,00", "− 22.000,00", "+ 1.800,00", "faltam 195.800,00", "Morte: seguro.");
    press(box, "Acrescentar seguro");
    expect(box.textContent).toContain("Dê um nome de até 60 letras a cada seguro.");
    for (const [label, value] of [["Nome do seguro", "Seguro Teste"], ["Quanto ele paga (R$)", "50.000,00"], ["Vence em (mês/ano)", "5/2030"]] as const) type(label, value, box);
    press(box, "Acrescentar seguro");
    await card("E se a renda parar", "− 50.000,00", "faltam 145.800,00", "Morte: Seguro Teste vence antes do fim dos 10 anos.");
    press(box, "Alterar Seguro Teste");
    type("Vence em (mês/ano)", "", box);
    press(box, "Trocar seguro");
    expect(box.textContent).toContain("Morte: sem a data de vencimento de Seguro Teste, a conta supõe que vale o período todo.");
    fireEvent.click(within(box).getByLabelText(/^Carro Teste/));
    await card("E se a renda parar", "− 62.000,00", "faltam 105.800,00");
    type("Gasto por mês (R$)", "abc", death);
    expect(box.textContent).toContain("Morte: use valores como 1.234,00. Até corrigir, a tabela usa só o que o app mediu.");
    press(box, "Gravar riscos e proteção");
    await waitFor(() => expect(within(box).getAllByText(/use valores como/)).toHaveLength(2), WAIT); // o servidor também recusa
    type("Gasto por mês (R$)", "1.000,00", death);
    expect(everything()).toBe(before);
    press(box, "Gravar riscos e proteção");
    type("Despesas de uma vez só (R$)", "5,00", death); // digitado enquanto grava: fica, e falta gravar
    await waitFor(() => expect(within(box).getByRole<HTMLButtonElement>("button", { name: "Gravar riscos e proteção" }).disabled).toBe(false), WAIT);
    expect(within(death).getByLabelText<HTMLInputElement>("Despesas de uma vez só (R$)").value).toBe("5,00");
    expect(box.textContent).toContain("Há mudanças ainda não gravadas.");
    type("Despesas de uma vez só (R$)", "", death);
    press(box, "Gravar riscos e proteção");
    await card("E se a renda parar", "Riscos e proteção gravados.", "sobram 50.200,00"); // 120.000 − 60.000 − 62.000 + 1.800 − 50.000
    cleanup();
    db.prepare("DELETE FROM asset_value").run();
    await open("#riscos/2026");
    const again = await card("E se a renda parar", "Marcado antes, mas não está mais nos seus dados e não conta: Carro Teste. Ao gravar, sai da lista.");
    press(again, "Alterar Seguro Teste");
    fireEvent.click(within(again).getByLabelText("Cobre invalidez"));
    type("Vence em (mês/ano)", "11/2026", again);
    press(again, "Trocar seguro");
    expect(again.textContent).toContain("invalidez e morte");
    expect(again.textContent).toContain("Já venceu e não conta: Seguro Teste.");
    press(again, "Alterar Seguro Teste");
    press(again, "Cancelar");
    press(again, "Remover Seguro Teste");
    expect(within(again).queryByText("Seguro Teste")).toBeNull();
  });

  it("riscos e proteção usa o que se gravou em Aposentadoria e na reserva, e a conta travada fica de fora", async () => {
    await open("#aposentadoria/2026");
    const calc = await card("Quanto dá para retirar", "Para calcular");
    for (const [label, value] of [["Nascimento (mês/ano)", "12/1986"], ["Parar com que idade", "42"], ["Médio", "5"]] as const) type(label, value, calc);
    press(calc, "Gravar retirada");
    await card("Quanto dá para retirar", "Retirada gravada.");
    db.prepare("UPDATE category SET locked = 1 WHERE name = 'Conta Teste'").run();
    db.prepare("INSERT OR REPLACE INTO setting (name, value) VALUES ('reserve', ?)").run(JSON.stringify({ months: null, sources: [{ account: "Conta Exemplo", asset: null }] }));
    goTo("Riscos e proteção");
    // 2 anos até parar: 24 × 2.300 + 1.800. Na perda da renda, 31.200 − 7.450 da conta.
    const box = await card("E se a renda parar", "faltam 57.000,00", "faltam 23.750,00", "rendendo 5% ao ano acima da inflação", "Sem resgate hoje");
    fireEvent.click(within(box).getByLabelText(/^Conta Teste/));
    await card("E se a renda parar", "faltam 35.000,00");
    press(box, "Gravar riscos e proteção");
    await card("E se a renda parar", "Riscos e proteção gravados.");
    db.prepare("UPDATE category SET locked = 0 WHERE name = 'Conta Teste'").run(); // destravada, entra sem precisar marcar
    cleanup();
    await open("#riscos/2026");
    expect((await card("E se a renda parar", "faltam 35.000,00")).textContent).not.toContain("não está mais nos seus dados");
  });

  it("imposto: compara as duas declarações, simula um PGBL e guarda o que foi digitado", async () => {
    db.prepare("UPDATE category SET tax = 'health' WHERE name = 'Restaurantes'").run(); // 12 × 100 no cartão
    db.prepare("UPDATE category SET tax = NULL WHERE name = 'Salário'").run();
    await open("#ir/2026");
    const box = await card(/^Simplificada ou completa/, "acrescente abaixo cada lugar que pagou salário");
    press(box, "Acrescentar fonte pagadora");
    expect(within(box).queryByRole("alert")).toBeNull(); // em branco ainda não é erro
    type("Nome", "Empresa Teste", box);
    expect(box.textContent).toContain("Empresa Teste: use valores como 1.234,00.");
    for (const [label, value] of [[/^Renda tributável/, "100.000,00"], [/^INSS/, "10.000,00"], [/^Imposto retido/, "12.000,00"]] as const) type(label, value, box);
    // Simplificada: 82.360 × 27,5% − 10.904,66. Completa: 100.000 − 10.000 − 1.200 = 88.800.
    await card(/^Simplificada ou completa/, "O imposto é menor na simplificada: R$ 1.771,00 a menos.", "a restituir 255,66", "a pagar 1.515,34", "dependentes e 1 receita para revisar", "Ainda cabem R$ 12.000,00.");
    type("Salário: é tributável?", "part", box);
    type("Salário: parte tributável em reais", "2.000,00", box);
    expect(box.textContent).toContain("O limite é de R$ 12.240,00.");
    type("Salário: é tributável?", "none", box);
    type("Dependentes na declaração", "0", box);
    fireEvent.click(within(box).getAllByLabelText(/^Restaurantes: Restaurante Teste/)[0]!);
    expect(box.textContent).toContain("11 de 12 entram na conta");
    expect(box.textContent).not.toContain("Não informado");
    type("PGBL a simular (R$)", "12.000,00", box);
    type("Anos até o resgate", "11", box);
    // Completa: 100.000 − 10.000 − 1.100 − 12.000 = 76.900; 82.360 − 76.900 = 5.460 × 27,5%.
    expect(box.textContent).toContain("Imposto a menos em 20261.501,50");
    expect(box.textContent).toContain("tabela regressiva1.200,0010% depois de 11 anos.");
    goTo("Ano"); // outra tela de Relatórios não pergunta nada, e por isso não pode perder o que foi digitado
    await card("Relatório de 2026");
    expect(box.hidden).toBe(true);
    goTo("Imposto de Renda");
    press(await card(/^Simplificada ou completa/, "Imposto a menos em 20261.501,50"), "Gravar dados do imposto");
    await card(/^Simplificada ou completa/, "Dados do imposto gravados.");
    cleanup();
    await open("#ir/2026");
    const again = await card(/^Simplificada ou completa/, "Imposto a menos em 20261.501,50", "11 de 12 entram na conta");
    expect(again.textContent).not.toContain("tinha desmarcado");
    type(/^Devolvido/, "1.000,00", again);
    expect(again.textContent).toContain("Renda recebida100.000,00100.000,00Devolvido ao empregador− 1.000,00");
    db.prepare("UPDATE txn SET amount = '101' WHERE id = (SELECT min(id) FROM txn WHERE description = 'Restaurante Teste')").run(); // o desmarcado mudou de valor
    cleanup();
    await open("#ir/2026");
    const changed = await card(/^Simplificada ou completa/, "1 item que você tinha desmarcado mudou", "12 de 12 entram na conta");
    db.prepare("UPDATE txn SET amount = '100.00' WHERE amount = '101'").run();
    press(changed, "Remover Empresa Teste");
    expect(changed.textContent).toContain("acrescente abaixo cada lugar");
    db.prepare("UPDATE category SET tax = NULL WHERE name = 'Restaurantes'").run();
    db.prepare("UPDATE category SET tax = 'salary' WHERE name = 'Salário'").run();
  });

  it("ciclo financeiro de vida: mudanças mudam o gráfico na hora e só gravam no botão", async () => {
    await open("#aposentadoria/2026");
    await card("Ciclo financeiro de vida", "complete os campos de Quanto dá para retirar");
    const calc = await card("Quanto dá para retirar", "Para calcular");
    // 22.000 + 12 × 900 = 32.800 aos 41; 2.600 por mês: paga 12 meses e acaba no 13º, sem rendimento.
    for (const [label, value] of [["Nascimento (mês/ano)", "12/1986"], ["Parar com que idade", "41"], ["O dinheiro dura até que idade", "43"], ["Médio", "0,01"]] as const) type(label, value, calc);
    const box = await card("Ciclo financeiro de vida", "o dinheiro acaba aos 42 anos.");
    type("Cenário do gráfico", "Baixo", box);
    expect(box.textContent).toContain("No rendimento baixo, o dinheiro acaba aos 42 anos.");
    expect(within(box).getByRole("img", { name: "Patrimônio por idade, até os 43 anos" })).toBeTruthy();
    const before = everything();
    const change = (name: string, what: string, amount: string, from: string) => {
      for (const [label, value] of [["Nome", name], ["O que muda", what], ["Valor (R$)", amount], ["A partir de (mês/ano)", from]] as const) type(label, value, box);
      press(box, "Acrescentar");
    };
    change("Carro", "0", "abc", "12/2027");
    expect(box.textContent).toContain("Carro: use um valor como 1.234,00.");
    change("Carro", "0", "600,00", "11/2026");
    expect(box.textContent).toContain("Carro: use um mês a partir de agora");
    change("Carro", "0", "1.600,00", "12/2027"); // 32.800 − 24 × 1.000 = 8.800
    expect(box.textContent).toContain("o dinheiro dura até os 43 anos e sobram R$ 8.800,00.");
    expect(box.textContent).toContain("12/2027 (41 anos): Carro. Despesa por mês diminui: R$ 1.600,00.");
    // A despesa digitada vale mais que a medida, nos dois cartões: 32.800 − 24 × (2.900 − 1.600) = 1.600.
    type("Despesa por mês (R$)", "2.900,00", calc);
    expect(box.textContent).toContain("sobram R$ 1.600,00.");
    expect(calc.textContent).toContain("Viver de renda é pagar a despesa por mês, de R$ 2.900,00");
    type("Despesa por mês (R$)", "", calc);
    change("Obra", "6", "800,00", "1/2027");
    expect(box.textContent).toContain("sobram R$ 8.000,00.");
    expect(everything()).toBe(before);
    press(box, "Gravar mudanças");
    await card("Ciclo financeiro de vida", "Mudanças gravadas.");
    expect(calc.textContent).not.toContain("Retirada gravada.");
    cleanup();
    await open("#ciclo/2026");
    const again = await card("Ciclo financeiro de vida", "Obra. Dinheiro sai uma vez: R$ 800,00.");
    press(again, "Remover Obra");
    press(again, "Remover Carro");
    await card("Ciclo financeiro de vida", "o dinheiro acaba aos 42 anos.");
    // Campo errado no outro cartão: a explicação aparece onde se clicou.
    type("Aposentadoria por mês (R$)", "abc", await card("Quanto dá para retirar"));
    press(again, "Gravar mudanças");
    await until(() => expect(within(again).getByRole("alert").textContent).toContain("Use valores como 1.234,00."));
  });

  it("divisão por classe", async () => {
    await open("#carteira/2026");
    const box = await card("Divisão por classe", "1 sem classe");
    const before = everything();
    type("Classe de Título Teste", "Renda Fixa", box);
    type("Meta: Renda Fixa", "50", box);
    type("Meta: Fundos Imobiliários", "50", box);
    expect(box.textContent).toContain("Mais longe da sua meta: Fundos Imobiliários. R$ 7.000,00 abaixo."); // 11.000 − 4.000
    expect(everything()).toBe(before);
    press(box, "Gravar divisão");
    await card("Divisão por classe", "Divisão gravada.");
    expect(everything()).not.toBe(before);
  });

  it("acompanha um fundo imobiliário e deixa de acompanhar", async () => {
    await open("#fundos/2026");
    const box = await card("Renda e preço dos fundos", "TEST11");
    const before = everything();
    type(/^Acompanhar outro fundo/, "errado", box);
    press(box, "Acompanhar");
    await alerts("Use o código do fundo, como ABCD11.");
    expect(everything()).toBe(before);
    type(/^Acompanhar outro fundo/, "DEMO11", box);
    press(box, "Acompanhar");
    await card("Renda e preço dos fundos", "DEMO11 acompanhando");
    press(box, "Deixar de acompanhar DEMO11");
    await until(() => expect(everything()).toBe(before));
  });

  it("fundos comparados com os pares e com os juros; os avisos ficam junto do fundo", async () => {
    // ⚠️ DADOS FICTÍCIOS: 1% de CDI e 0,5% de IPCA por mês dão 12,68% e juro real de 6,14%.
    for (let m = 0; m < 12; m++) for (const [series, value] of [["cdi", "1"], ["ipca", "0.5"]]) db.prepare("INSERT INTO rate (series, month, value) VALUES (?, ?, ?)").run(series!, m === 0 ? "2025-12" : `2026-${String(m).padStart(2, "0")}`, value!);
    const base = { name: "FUNDO FICTICIO", priceDate: "2026-12-14", price: "100.00", priceYearAgo: "125.00", navs: [{ month: "2025-12", value: "125.00" }, { month: "2026-11", value: "125.00" }] };
    const paid = (amount: string) => Array.from({ length: 12 }, (_, i) => ({ id: i + 1, date: i === 0 ? "2025-12-20" : `2026-${String(i).padStart(2, "0")}-20`, amount }));
    const put = (ticker: string, amount: string, market: object) => db.prepare("INSERT INTO setting (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").run(`fii-data/${ticker}`, JSON.stringify({ ticker, ...base, payments: paid(amount), market }));
    put("TEST11", "1.00", { kind: "brick", peers: { count: 9, pvp: "0.90", income: "8.00" }, debt: "12.5", vacancy: { percent: "4.0", month: "2026-09", reversed: false }, paidOut: null });
    for (const t of ["PAPL11", "NADA11"]) db.prepare("INSERT INTO setting (name, value) VALUES (?, '1')").run(`fii-follow/${t}`);
    put("PAPL11", "0.50", { kind: "paper", peers: { count: 7, pvp: "0.80", income: "4.80" }, debt: "0.0", vacancy: { percent: "95.0", month: "2026-09", reversed: true }, paidOut: null });
    put("NADA11", "1.00", { kind: null, peers: null, debt: null, vacancy: null, paidOut: null });
    await open("#fundos/2026");
    await card("Renda e preço dos fundos",
      "9,60%pares 8,00%0,80pares 0,90há um ano 1,0012,00%+5,86juro real 6,14%", "Comparado a 9 do mesmo tipo (imóveis): rende mais e custa menos, sobre o patrimônio. Dívida: 12,5% do que tem. Área vaga: 4,0% (09/2026).",
      "6,00%−6,68CDI 12,68%", "Comparado a 7 do mesmo tipo (papel): rende parecido e custa parecido, sobre o patrimônio. Não informa dívida", "parece ser a ocupação", "fica sem pares");
  });
});

describe("Ações", () => {
  it("acompanhar grava, deixar de acompanhar desfaz; código de ETF explica", async () => {
    await open("#acoes/2026");
    const box = await card("Ações brasileiras");
    const before = everything();
    type(/^Acompanhar outra ação/, "DEMO11", box);
    press(box, "Acompanhar");
    await alerts("Use o código da ação");
    expect(everything()).toBe(before);
    type(/^Acompanhar outra ação/, "demo4", box);
    press(box, "Acompanhar");
    await card("Ações brasileiras", "DEMO4 acompanhando", "Clique em “Atualizar da B3 e da CVM” para buscar os dados.");
    press(box, "Deixar de acompanhar DEMO4");
    await until(() => expect(everything()).toBe(before));
  });

  it("diz por que falta um número", async () => {
    // ⚠️ DADOS FICTÍCIOS.
    const base = { company: "EMPRESA FICTICIA", sector: "Setor Teste", price: "20.00", priceDate: "2026-12-14", until: "2026-09-30", issue: null, equity: "1000.00", profit: "200.00", pvp: null, pl: null, roe: null, dividends: "0.00", yield: "0.0", payout: "0", peers: null };
    const put = (ticker: string, over: object) => {
      db.prepare("INSERT INTO setting (name, value) VALUES (?, '1')").run(`stock-follow/${ticker}`);
      db.prepare("INSERT INTO setting (name, value) VALUES (?, ?)").run(`stock-data/${ticker}`, JSON.stringify({ ticker, ...base, ...over }));
    };
    put("AAAA3", { issue: "shares" });
    put("BBBB3", { profit: "-5.00", pvp: "0.50", roe: "-0.5", dividends: "1.00", yield: "0.1", payout: null });
    put("CCCC3", { equity: "-1000.00", sector: null });
    put("DDDD3", { issue: "register", company: null, sector: null, equity: null, profit: null, until: null });
    put("EEEE3", { dividends: "200.40", yield: "20.0", payout: "100" });
    put("FFFF3", { dividends: null, yield: null, payout: null });
    put("GGGG3", { dividends: undefined, yield: undefined, payout: undefined }); // gravada antes de haver dividendos
    db.prepare("INSERT INTO holding (account, month, as_of, name, value, currency, import_batch_id) SELECT 'Conta Teste', '2026-12', '2026-12-14', 'ETFX11 · Ações', '1.00', 'BRL', id FROM import_batch LIMIT 1").run();
    await open("#acoes/2026");
    await card("Ações brasileiras", "Menos de cinco empresas com dados e negociação", "falta ou não bate com o capital registrado", "Prejuízo em 12 meses: não há P/L.", "Mesmo assim, distribuiu dividendos.", "Distribuiu mais do que lucrou em 12 meses", "Os dividendos ficam sem dado", "Clique em “Atualizar da B3 e da CVM” para buscar os dividendos.", "Patrimônio negativo", "não informa um setor", "Não encontrei esta ação no cadastro", "Fora da comparação: ETFX11.");
  });
});

describe("Ações americanas e concentração", () => {
  // ⚠️ DADOS FICTÍCIOS: conta de US$ 100, com dólar a 5; mais 22.000 da Conta Teste.
  const hold = () => {
    const add = db.prepare("INSERT INTO holding (account, month, as_of, name, quantity, price, value, currency, import_batch_id) SELECT 'Conta USD Teste', '2026-11', '2026-11-30', ?, '1', ?, ?, 'USD', id FROM import_batch LIMIT 1");
    add.run("TSTU · TEST COMPANY COM", "60", "60");
    add.run("ETFX · TEST ETF", "40", "40");
    db.exec("INSERT OR REPLACE INTO rate (series, month, value) VALUES ('usd', '2026-11', '5')");
    db.exec("UPDATE holding SET value = '2200.00' WHERE name = 'TEST3 · Ações'");
  };
  const balance = (over = {}) => db.prepare("INSERT INTO setting (name, value) VALUES ('sec-data/TSTU', ?)").run(JSON.stringify({ company: "TEST COMPANY INC", sector: "Testing", issue: null, until: "2026-09-30", equity: "1000.00", profit: "200.00", dividends: "50.00", shares: "100", float: null, ...over }));

  it("grava o número da SEC e a ação entra na concentração", async () => {
    hold();
    await open("#acoes/2026");
    const box = await card("Ações americanas", "Sem número: ETFX e TSTU.");
    await card("Concentração em empresas e setores", "TEST32.200,00", "não terem número da SEC: ETFX e TSTU");
    type(/^Ativo/, "TSTU", box);
    type(/^Número na SEC/, "12x", box);
    press(box, "Gravar número");
    await alerts("só algarismos");
    type(/^Número na SEC/, "123", box);
    press(box, "Gravar número");
    await card("Ações americanas", "Clique em “Buscar na SEC” para buscar os dados.", "Sem número: ETFX.");
    await card("Concentração em empresas e setores", "TSTU (EUA)300,00");
  });

  it("o peso é sobre o que está investido hoje, qualquer que seja o ano da tela", async () => {
    hold();
    addAccount(db, "Conta Só Saldo", { locked: false, goals: {} });
    for (let m = 1; m <= 12; m++) db.prepare("INSERT INTO budget_cell (year, month, category_id, amount, currency, provenance, status) VALUES (2026, ?, 'investBalance/Investimentos/Conta Só Saldo', '7600.00', 'BRL', 'manual', 'realized')").run(m);
    await open("#acoes/2027");
    await card("Concentração em empresas e setores", "As ações somam R$ 2.200,00", "TEST32.200,00", "último saldo lançado: Conta Só Saldo");
  });

  it("mostra os números e marca a empresa que também paga", async () => {
    hold();
    db.exec("INSERT INTO setting (name, value) VALUES ('sec-cik/TSTU', '0000000123')");
    balance({ dividends: "250.00", sector: "Real Estate Investment Trusts" });
    await open("#acoes/2026");
    // 100 ações a 60 = 6.000: P/VP 6; P/L 30; dividendos 4,2%, 125% do lucro.
    await card("Ações americanas", "TSTU60,00em 30/11/20266,0030,0020,0%4,2%125%30/09/2026", "Distribuiu mais do que lucrou", "(REIT)");
    const box = await card("Concentração em empresas e setores", "TEST3", "Setor Teste", "Real Estate Investment Trusts (EUA)");
    const mark = within(box).getByRole("checkbox", { name: "TSTU (EUA) também paga você" });
    fireEvent.click(mark);
    await card("Concentração em empresas e setores", "Também paga você: TSTU (EUA)", "podem cair juntos");
    expect(db.prepare("SELECT count(*) AS n FROM setting WHERE name = 'stock-pays-me/TSTU EUA'").get()).toMatchObject({ n: 1 });
  });

  it("diz por que falta um número", async () => {
    hold();
    db.exec("INSERT INTO setting (name, value) VALUES ('sec-cik/TSTU', '0000000123')");
    balance({ dividends: null, shares: null });
    await open("#acoes/2026");
    await card("Ações americanas", "O número de ações do balanço falta ou não confere", "o balanço não os informa em 12 meses");
  });
});

describe("Ajustes, Início e Relatório", () => {
  it("categoria: renomear vale na Planilha", async () => {
    await open("#categorias/2026");
    fireEvent.click(await screen.findByRole("button", { name: "Editar Energia" }, WAIT));
    type("Nome", "Luz");
    click("Gravar");
    await shows("Gravado: Luz.");
    goTo("Planilha");
    await screen.findByRole("button", { name: "Luz, Nov: 200,00. Editar" }, WAIT);
  });

  it("categoria com nome repetido: explica e não grava", async () => {
    await open("#categorias/2026");
    fireEvent.click(await screen.findByRole("button", { name: "Nova categoria" }, WAIT));
    const before = everything();
    type("Nome", "Aluguel");
    type("Grupo", "Habitação");
    click("Gravar");
    await alerts("Já existe");
    expect(everything()).toBe(before);
  });

  it("saldo de um mês que já tem valor: só troca depois de confirmar", async () => {
    await open("#contas/2026");
    const box = await card("Contas de investimento");
    const id = "investBalance/Investimentos/Conta Teste";
    const before = everything();
    type("Conta", id, box);
    type("Saldo (R$)", "23.000,00", box);
    press(box, "Gravar saldo");
    await alerts("12/2026 já tem saldo de R$ 22.000,00.");
    press(box, "Manter");
    expect(everything()).toBe(before);
    press(box, "Gravar saldo");
    fireEvent.click(await within(box).findByRole("button", { name: "Trocar pelo digitado" }, WAIT));
    await shows("Saldo de 12/2026 gravado.");
    expect(cell(id, 12)).toEqual({ amount: "23000", provenance: "manual" });
  });

  it("cria uma conta de investimento", async () => {
    await open("#contas/2026");
    const box = await card("Contas de investimento");
    press(box, "Nova conta");
    press(box, "Cancelar");
    expect(within(box).queryByLabelText(/^Nome/)).toBeNull();
    press(box, "Nova conta");
    type("Nome da conta", "Conta Nova Teste", box);
    press(box, "Gravar conta");
    await shows("Conta gravada: Conta Nova Teste.");
    expect(within(box).getByRole("button", { name: "Editar Conta Nova Teste" })).toBeTruthy();
  });

  it("Início: dia de um pagamento e saldo de hoje mudam a conta dos vencimentos", async () => {
    await open("");
    const box = await card("Próximos vencimentos", "O menor saldo é R$ 5.650,00");
    const before = everything();
    press(box, "Editar Energia");
    press(box, "Cancelar");
    expect(everything()).toBe(before);
    press(box, "Editar Energia");
    type(/^Dia de Energia/, "18", box);
    press(box, "Gravar");
    await card("Próximos vencimentos", "O menor saldo é R$ 5.450,00", "18/12Energia−200,00");
    press(box, "Atualizar saldo de Conta Exemplo");
    type(/^Saldo de hoje/, "1.000,00", box);
    press(box, "Gravar");
    await card("Próximos vencimentos", "Conta Exemplo: R$ 1.000,00 (digitado, 15/12)", "Falta dinheiro em 20/12: R$ 700,00."); // 1.000 − 200 − 1.500
    press(box, "Atualizar saldo de Conta Exemplo");
    press(box, "Usar o do extrato");
    await card("Próximos vencimentos", "Conta Exemplo: R$ 7.450,00 (extrato, 14/12)");
  });

  it("Relatório: marca um mês fraco como completo e desfaz", async () => {
    setManualCell(db, { category: I("Salário"), month: "2026-03", amount: "100.00" }, true);
    await open("#ano/2026");
    fireEvent.click(await screen.findByRole("button", { name: "está completo: março" }, WAIT));
    fireEvent.click(await screen.findByRole("button", { name: "desfazer: março" }, WAIT));
    await screen.findByRole("button", { name: "está completo: março" }, WAIT);
  });

  it("aparência: grava a escolha e aplica na hora", async () => {
    await open("");
    goTo("Aparência");
    click("Escuro");
    expect(document.documentElement.dataset.theme).toBe("dark");
    await until(() => expect(row("SELECT value FROM setting WHERE name = 'theme'")).toEqual({ value: "dark" }));
    click("Claro");
    await until(() => expect(row("SELECT value FROM setting WHERE name = 'theme'")).toEqual({ value: "light" }));
  });
});

it("servidor que cai na hora de gravar: a tela diz que nada foi gravado", async () => {
  await open("#dividas/2026");
  fireEvent.click(await screen.findByRole("button", { name: "Pagar a parcela 7" }, WAIT));
  const before = everything();
  vi.stubGlobal("fetch", () => Promise.reject(new Error("fora do ar")));
  click("Gravar pagamento");
  await alerts("Nada foi gravado. O servidor local está rodando?");
  await shows("Quanto devoR$ 1.800,00");
  expect(everything()).toBe(before);
  cleanup();
});

describe("mudanças não gravadas", () => {
  const asks = () => screen.queryByRole("alertdialog");
  const nothingPending = () => expect(document.body.textContent).not.toContain("ainda não gravadas");

  it("trocar de tela pergunta antes; ficar mantém o que foi digitado, sair descarta", async () => {
    await open("#objetivos/2026");
    const box = await card("Objetivos com valor e prazo", "Nenhum objetivo ainda.");
    const before = everything();
    nothingPending();
    for (const [label, value] of [["Objetivo", "Viagem"], ["Quanto custa hoje (R$)", "6.000,00"], ["Para quando (mês/ano)", "6/2027"]] as const) type(label, value, box);
    expect(box.textContent).toContain("Há mudanças ainda não gravadas."); // preenchido, sem acrescentar
    press(box, "Acrescentar objetivo");
    expect(box.textContent).toContain("Há mudanças ainda não gravadas.");
    goTo("Aposentadoria"); // no mesmo grupo nada se perde, e não há o que perguntar
    expect(asks()).toBeNull();
    type("Nascimento (mês/ano)", "12/1986", await card("Quanto dá para retirar"));
    goTo("Planilha");
    expect(asks()!.textContent).toContain("Há mudanças não gravadas em Objetivos com valor e prazo e Quanto dá para retirar.");
    expect(location.hash).toBe("#aposentadoria/2026");
    click("Continuar aqui");
    expect(asks()).toBeNull();
    expect(box.textContent).toContain("Viagem");
    goTo("Objetivos");
    expect(box.textContent).toContain("Viagem");
    goTo("Planilha");
    click("Sair sem gravar");
    await screen.findByRole("button", { name: "Energia, Nov: 200,00. Editar" }, WAIT);
    expect(everything()).toBe(before);
    goTo("Objetivos");
    expect(asks()).toBeNull();
    await card("Objetivos com valor e prazo", "Nenhum objetivo ainda.");
  });

  it("trocar o ano também pergunta, porque desmonta os cartões", async () => {
    await open("#carteira/2026");
    type("Classe de Título Teste", "Renda Fixa", await card("Divisão por classe"));
    click("2027");
    fireEvent.keyDown(asks()!, { key: "Escape" });
    expect(asks()).toBeNull();
    click("2026"); // o mesmo ano não perde nada
    expect(asks()).toBeNull();
    click("2027");
    click("Sair sem gravar");
    await shows("Nenhum saldo de investimento em 2027");
  });

  it("Voltar pergunta antes de perder; ficar mantém a tela e o endereço", async () => {
    await open("#planilha/2026");
    await screen.findByRole("button", { name: "Energia, Nov: 200,00. Editar" }, WAIT);
    goTo("Metas e cortes");
    const box = await card("Metas de custos fixos");
    type("Meta: Habitação", "2.000,00", box);
    history.back();
    await until(() => expect(asks()!.textContent).toContain("em Metas de custos fixos."));
    expect(location.hash).toBe("#metas/2026");
    click("Continuar aqui");
    expect(within(box).getByLabelText<HTMLInputElement>("Meta: Habitação").value).toBe("2.000,00");
    history.back();
    await until(() => expect(asks()).not.toBeNull());
    click("Sair sem gravar");
    await screen.findByRole("button", { name: "Energia, Nov: 200,00. Editar" }, WAIT);
    expect(location.hash).toBe("#planilha/2026");
    expect(asks()).toBeNull();
  });

  it("depois de gravar, ou de voltar ao que era, sai sem perguntar", async () => {
    await open("#aposentadoria/2026");
    const box = await card("Quanto dá para retirar");
    // Exemplo e valor que entra na conta não podem parecer a mesma coisa.
    const hint = (label: string) => within(box).getByLabelText<HTMLInputElement>(label).placeholder;
    expect(hint("Nascimento (mês/ano)")).toBe("ex.: 05/1980");
    expect(hint("Aplicação por mês até parar (R$)")).toBe("usa 900,00");
    expect(hint("Despesa por mês (R$)")).toBe("usa 2.600,00");
    type("Nascimento (mês/ano)", "12/1986", box);
    type("Nascimento (mês/ano)", "", box);
    nothingPending();
    type("Nascimento (mês/ano)", "12/1986", box);
    const cycle = await card("Ciclo financeiro de vida");
    for (const [label, value] of [["Nome", "Carro"], ["Valor (R$)", "600,00"], ["A partir de (mês/ano)", "12/2027"]] as const) type(label, value, cycle);
    press(cycle, "Acrescentar");
    press(cycle, "Gravar mudanças"); // grava o plano inteiro
    await until(nothingPending);
    expect(cycle.textContent).toContain("Mudanças gravadas.");
    type("Nome", "Obra", cycle); // começou outra: "gravadas" já não vale
    expect(cycle.textContent).not.toContain("Mudanças gravadas.");
    type("Nome", "", cycle);
    goTo("Planilha");
    expect(asks()).toBeNull();
    await screen.findByRole("button", { name: "Energia, Nov: 200,00. Editar" }, WAIT);
  });

  it.each([
    ["carteira", "Divisão por classe", (box: HTMLElement) => type("Classe de Título Teste", "Renda Fixa", box), "Gravar divisão"],
    ["liquidez", "Liquidez", (box: HTMLElement) => type("Prazo de Título Teste", "locked", box), "Gravar prazos"],
    ["liquidez", "Reserva de emergência", (box: HTMLElement) => type(/^Sua meta/, "6", box), "Gravar reserva"],
    ["metas", "Metas de custos fixos", (box: HTMLElement) => type("Meta: Habitação", "2.000,00", box), "Gravar metas"],
  ])("%s: %s avisa e, depois de gravar, não avisa mais", async (view, title, change, button) => {
    await open(`#${view}/2026`);
    const box = await card(title);
    change(box);
    goTo("Planilha");
    expect(asks()!.textContent).toContain(`em ${title}.`);
    click("Continuar aqui");
    press(box, button);
    await until(nothingPending);
    goTo("Planilha");
    expect(asks()).toBeNull();
  });
});

describe("campo de categoria", () => {
  const field = () => screen.findByRole<HTMLInputElement>("combobox", { name: "Categoria de Pix Desconhecido Teste" }, WAIT);
  const options = () => screen.queryAllByRole("option").map((o) => o.textContent);

  it("a busca ignora acento e acha pelo grupo; teclado escolhe e Esc desiste", async () => {
    await open("#extratos/2026");
    const input = await field();
    fireEvent.change(input, { target: { value: "vestuario" } });
    expect(options()).toEqual(["Vestuário"]);
    fireEvent.keyDown(input, { key: "Escape" });
    expect([options(), input.value]).toEqual([[], ""]);
    fireEvent.change(input, { target: { value: "habitação" } });
    expect(options()).toContain("Aluguel");
    fireEvent.change(input, { target: { value: "não existe" } });
    await shows("Nenhuma categoria com “não existe”.");
    fireEvent.keyDown(input, { key: "Enter" }); // nada para escolher: continua aberta
    fireEvent.change(input, { target: { value: "energia" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect([options(), input.value]).toEqual([[], "Energia"]);
    fireEvent.keyDown(input, { key: "ArrowDown" }); // abre na escolhida
    const active = () => document.getElementById(input.getAttribute("aria-activedescendant")!)!.textContent;
    expect(active()).toBe("Energia");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    const next = active();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe(next);
  });

  it("a lista acompanha a rolagem, abre para cima perto do fim da tela e fecha se o campo sai dela", async () => {
    await open("#extratos/2026");
    const input = await field();
    const place = (top: number) => (input.getBoundingClientRect = () => ({ left: 10, width: 300, top, bottom: top + 32 }) as DOMRect);
    place(100);
    fireEvent.click(input);
    const list = () => screen.queryByRole("listbox");
    expect(list()!.style.top).toBe("136px");
    place(window.innerHeight - 50);
    fireEvent.scroll(document);
    expect([list()!.style.top, list()!.style.bottom]).toEqual(["", "54px"]);
    fireEvent.scroll(list()!); // rolar a própria lista não mexe nela
    fireEvent.keyDown(input, { key: "ArrowUp" }); // sem nenhuma marcada, vai para a última
    expect(document.querySelector('[role="option"]:last-of-type.is-active')).toBeTruthy();
    fireEvent.mouseMove(screen.getByRole("option", { name: "Aluguel" }));
    expect(fireEvent.mouseDown(screen.getByRole("option", { name: "Aluguel" }))).toBe(false); // o foco não sai do campo
    fireEvent.keyDown(input, { key: "ArrowUp" });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Tab" }); // tecla que não é da lista
    fireEvent.keyDown(input, { key: "Enter" });
    expect(input.value).toBe("Aluguel");
    fireEvent.click(input);
    fireEvent.click(screen.getByRole("option", { name: "Aluguel" })); // escolher a mesma só fecha a lista
    expect(list()).toBeNull();
    fireEvent.change(input, { target: { value: "zzz" } });
    fireEvent.keyDown(input, { key: "ArrowDown" }); // nada para marcar
    expect(screen.getByText("Nenhuma categoria com “zzz”.")).toBeTruthy();
    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.click(input);
    place(-80);
    fireEvent.scroll(document);
    expect(list()).toBeNull();
  });

  it("Lançamentos: o filtro por categoria também busca, e “todas” desfaz", async () => {
    await open("#lancamentos/2026");
    await shows("24 lançamentos");
    pick("Categoria", E("Restaurantes"));
    await shows("12 lançamentos");
    pick("Categoria", "");
    await shows("24 lançamentos");
  });

  it("valores esperados: a média dos meses fechados preenche o campo", async () => {
    await open("#esperados/2026");
    const box = await card("3 valores por mês");
    press(box, "Novo gasto");
    pick(/^Gasto/, E("Energia"), box);
    press(box, "Usar");
    expect(within(box).getByLabelText<HTMLInputElement>(/^Valor por mês/).value).toBe("200,00");
  });

  it("sair do campo sem escolher não muda nada", async () => {
    await open("#lancamentos/2026");
    const before = everything();
    const [input] = await screen.findAllByRole<HTMLInputElement>("combobox", { name: "Categoria de Mercado Teste" }, WAIT);
    fireEvent.change(input!, { target: { value: "energia" } });
    fireEvent.blur(input!);
    expect(input!.value).toBe("Supermercado");
    expect(everything()).toBe(before);
  });
});

describe("servidor parado e janela fechada", () => {
  // Abre com tudo no ar, quebra a leitura e troca de tela: os cartões da tela nova nascem sem dados.
  const goBroken = async (view: string, answer: () => Promise<Response>) => {
    await open("#planilha/2026");
    await screen.findByRole("button", { name: /^Energia, Nov/ }, WAIT); // só aparece com os dados do ano lidos
    vi.stubGlobal("fetch", answer);
    location.hash = `${view}/2026`;
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 }).textContent).not.toBe("Planilha"));
  };

  it.each([
    ["inicio", "Não consegui ler o patrimônio."], ["lancamentos", "Não consegui ler os lançamentos."], ["extratos", "Não consegui ler os extratos."],
    ["projecao", "Não consegui ler os dados da projeção."], ["carteira", "Não consegui ler os ativos."], ["carteira", "Não consegui ler a divisão da carteira."],
    ["rentabilidade", "Não consegui ler a rentabilidade."], ["liquidez", "Não consegui ler a liquidez dos investimentos."],
    ["fundos", "Não consegui ler"], ["aposentadoria", "Não consegui ler os dados da retirada."],
    ["dividas", "Não consegui ler as dívidas e os bens."],
  ])("%s: “%s” se a leitura falha, e um aviso só se o servidor parou", async (view, text) => {
    const online = globalThis.fetch;
    await goBroken(view, () => Promise.resolve(new Response('{"error":"falha de teste"}', { status: 500 })));
    await alerts(text);
    expect(screen.queryByText("O servidor local não respondeu.")).toBeNull(); // ele respondeu: o problema é da leitura
    cleanup();
    vi.stubGlobal("fetch", online);
    await goBroken(view, () => Promise.reject(new Error("fora do ar")));
    await alerts("O servidor local não respondeu.");
    await until(() => expect(screen.getAllByRole("alert")).toHaveLength(1));
    expect(document.body.textContent).not.toContain(text);
  });

  it.each([
    ["metas", "/api/goals", "Não consegui ler as metas."],
    ["liquidez", "/api/reserve", "Não consegui ler a reserva de emergência."],
    ["objetivos", "/api/reserve", "Não consegui conferir se o dinheiro separado também está na reserva de emergência."],
    ["importar", "/api/inbox", "Não consegui ler a pasta de entrada."],
    ["ano", "/api/checked-months", "Não consegui ler os meses já conferidos."],
    ["ir", "/api/positions", "Não consegui ler os ativos e as dívidas."],
  ])("%s: só %s falha, e o resto da tela continua", async (view, broken, text) => {
    setManualCell(db, { category: I("Salário"), month: "2026-03", amount: "100.00" }, true); // o Relatório pergunta se março está completo
    const working = globalThis.fetch;
    vi.stubGlobal("fetch", (path: string, init?: RequestInit) => (path === broken ? Promise.resolve(new Response("{}", { status: 500 })) : working(path, init)));
    await open(`#${view}/2026`);
    await alerts(text);
  });

  it("serviços parecidos: mostra os grupos que o modelo achou, com o valor de cada um", async () => {
    await open("#metas/2026");
    const ask = await screen.findByRole("button", { name: "Procurar serviços parecidos", hidden: true }, WAIT);
    const groups = [{ reason: "Dois de música", question: "Usa os dois?", services: [{ name: "Som Teste", monthly: true, amount: "20.00", last: "2026-12-01" }, { name: "Toca Teste", monthly: false, amount: "99.00", last: "2026-03-05" }] }];
    vi.stubGlobal("fetch", () => Promise.resolve(new Response(JSON.stringify({ compared: 2, groups }))));
    fireEvent.click(ask);
    await shows("Som Teste: R$ 20,00 por mês");
    await shows("Toca Teste: R$ 99,00, última cobrança em 05/03/2026");
  });

  it("resposta pedida antes da queda não apaga o aviso", async () => {
    const { reach } = await import("../src/connection");
    let answer!: (r: Response) => void;
    await open("#carteira/2026");
    await card("Patrimônio");
    vi.stubGlobal("fetch", () => new Promise<Response>((r) => (answer = r)));
    const slow = reach("/api/x");
    vi.stubGlobal("fetch", () => Promise.reject(new Error("fora do ar")));
    await reach("/api/x").catch(() => undefined);
    answer(new Response("{}"));
    await slow;
    await alerts("O servidor local não respondeu.");
  });

  it("um aviso só; “Tentar de novo” traz a tela de volta", async () => {
    const working = globalThis.fetch;
    vi.stubGlobal("fetch", () => Promise.reject(new Error("fora do ar")));
    await open("#carteira/2026");
    await alerts("O servidor local não respondeu.");
    await waitFor(() => expect(screen.getAllByRole("alert")).toHaveLength(1), WAIT);
    vi.stubGlobal("fetch", working);
    click("Tentar de novo");
    await card("Patrimônio", "R$ 67.650,00");
    expect(screen.queryAllByRole("alert").map((a) => a.textContent)).not.toContain("O servidor local não respondeu.");
  });

  it.each([
    ["objetivos", "Objetivos com valor e prazo", "Objetivo", "Viagem"],
    ["carteira", "Divisão por classe", "Meta: Renda Fixa", "77"], // depende dos dados do ano, relidos na volta
  ])("queda no meio de uma edição em %s: o que foi digitado continua na tela quando ele volta", async (view, title, label, text) => {
    const working = globalThis.fetch;
    await open(`#${view}/2026`);
    const box = await card(title);
    type(label, text, box);
    vi.stubGlobal("fetch", () => Promise.reject(new Error("fora do ar")));
    window.dispatchEvent(new Event("focus"));
    await alerts("O servidor local não respondeu.");
    const read: string[] = [];
    vi.stubGlobal("fetch", (path: string, init?: RequestInit) => (read.push(path), working(path, init)));
    click("Tentar de novo");
    await until(() => expect(screen.queryAllByRole("alert").some((a) => /não respondeu/.test(a.textContent))).toBe(false));
    await until(() => expect(read.filter((p) => p === "/api/budget/2026").length).toBeGreaterThan(1)); // relidos na volta
    expect(box.isConnected).toBe(true); // o mesmo cartão, não um novo
    expect(within(box).getAllByLabelText<HTMLInputElement>(label)[0]!.value).toBe(text);
  });

  it("fechar ou recarregar com mudança não gravada pergunta, e a janela do Mac e a do Windows sabem o que falta", async () => {
    const mac = vi.fn(), windows = vi.fn();
    vi.stubGlobal("webkit", { messageHandlers: { unsaved: { postMessage: mac } } });
    vi.stubGlobal("chrome", { webview: { postMessage: windows } });
    const asksToStay = () => !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    await open("#objetivos/2026");
    const box = await card("Objetivos com valor e prazo");
    expect(asksToStay()).toBe(false);
    type("Objetivo", "Viagem", box);
    expect(asksToStay()).toBe(true);
    for (const host of [mac, windows]) expect(host).toHaveBeenLastCalledWith("Objetivos com valor e prazo");
    type("Objetivo", "", box);
    expect(asksToStay()).toBe(false);
    for (const host of [mac, windows]) expect(host).toHaveBeenLastCalledWith("");
  });
});
