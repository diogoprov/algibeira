import { describe, expect, it } from "vitest";
import type { BudgetCell } from "../src/budget.js";
import { findCategory } from "../src/categories.js";
import { parseInterExtrato } from "../src/importers/interExtrato.js";
import { parseItauExtrato } from "../src/importers/itauExtrato.js";
import { parseXpExtrato } from "../src/importers/xpExtrato.js";
import { money } from "../src/money.js";
import { happened, reconcile, type StatementLine, statementEntries, type StoredLine } from "../src/statement.js";
import type { Transaction } from "../src/transactions.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const brief = (l: StatementLine) => [l.date, l.description, l.amount.amount.toString()];

describe("extratos dos bancos", () => {
  const xp = [
    "Conta Digital Extrato",
    "FULANO DE TAL Banco XP S.A | Agência: 0001 | Conta: 1",
    "Documento: 1 De: 01/01/2099 Até: 31/01/2099",
    "Data Descrição Valor Saldo",
    "Pix enviado para Energia do Estado - Distribuidora",
    "12/01/99 às 10:06:30 -R$ 1.000,50 R$ 9,50",
    "S.A.",
    "Data Descrição Valor Saldo",
    "11/01/99 às 09:00:00 Rendimento automático R$ 10,00 R$ 1.010,00",
    "Extrato simples para conferência, sujeito a atualizações.",
  ];
  it("XP: junta a descrição quebrada em volta da linha do valor", () => {
    const s = parseXpExtrato(xp);
    expect(s).toMatchObject({ account: "Conta XP", holder: "FULANO DE TAL", from: "2099-01-01", to: "2099-01-31" });
    expect(s.opening?.amount.toString()).toBe("1000");
    expect(s.lines.map(brief)).toEqual([
      ["2099-01-12", "Pix enviado para Energia do Estado - Distribuidora S.A.", "-1000.5"],
      ["2099-01-11", "Rendimento automático", "10"],
    ]);
  });
  it("XP: recusa se o saldo não fecha ou se sobra texto", () => {
    expect(() => parseXpExtrato(xp.map((l) => l.replace("R$ 9,50", "R$ 9,51")))).toThrow("saldo");
    expect(() => parseXpExtrato([...xp.slice(0, 9), "linha solta", ...xp.slice(9)])).toThrow("linha 10");
  });

  const itau = [
    "FULANO DE TAL",
    "Extrato conta corrente",
    "Período de visualização: 02/01/2099 até 31/01/2099 Emitido em: 31/01/2099 09:00:00",
    "Data Lançamentos Descrição Valor (R$) Saldo (R$)",
    "05/01/2099 0,01",
    "05/01/2099 0,01",
    "RENDIMENTOS REND PAGO",
    "MAIS",
    "Data Lançamentos Descrição Valor (R$) Saldo (R$)",
    "03/01/2099 -1.234,00",
    "PIX ENVIADO FULANO DE TAL",
    "01/01/2099 1.234,00",
    "Posição consolidada",
    "05/01/2099 5,00",
  ];
  it("Itaú: separa saldo de lançamento e confere, mesmo em dia sem saldo", () => {
    const s = parseItauExtrato(itau);
    expect(s).toMatchObject({ account: "Conta Itaú", holder: "FULANO DE TAL", from: "2099-01-02", to: "2099-01-31" });
    expect(s.opening?.amount.toString()).toBe("1234");
    expect(s.lines.map(brief)).toEqual([
      ["2099-01-05", "RENDIMENTOS REND PAGO MAIS", "0.01"],
      ["2099-01-03", "PIX ENVIADO FULANO DE TAL", "-1234"],
    ]);
    expect(() => parseItauExtrato(itau.map((l) => l.replace("-1.234,00", "-1.234,01")))).toThrow("saldo");
    expect(() => parseItauExtrato(itau.filter((_, i) => i !== 4))).toThrow("sem saldo");
  });

  const inter = " Extrato Conta Corrente \nConta ;1\nPeríodo ;01/01/2099 a 31/01/2099\nSaldo ;5,00\n\nData Lançamento;Histórico;Descrição;Valor;Saldo\n03/01/2099;Pix enviado ;Beltrano;-1.005,00;5,00\n02/01/2099;Pix recebido;Fulano de Tal;1.010,00;1.010,00\n";
  it("Inter (CSV): lê e confere o saldo corrente", () => {
    const s = parseInterExtrato(inter);
    expect(s).toMatchObject({ account: "Conta Inter", holder: null, from: "2099-01-01", to: "2099-01-31" });
    expect(s.opening?.amount.toString()).toBe("0");
    expect(s.lines.map(brief)).toEqual([
      ["2099-01-03", "Pix enviado: Beltrano", "-1005"],
      ["2099-01-02", "Pix recebido: Fulano de Tal", "1010"],
    ]);
    expect(() => parseInterExtrato(inter.replace("-1.005,00", "-1.004,00"))).toThrow("saldo");
  });
});

describe("conferência do extrato com o orçamento", () => {
  const cat = (kind: "income" | "expense", name: string) => findCategory(kind, name).id;
  const energia = cat("expense", "Energia");
  const medicos = cat("expense", "Médicos/Terapeutas");
  const contrato = cat("income", "Extras");
  let id = 0;
  const line = (description: string, amount: string, over: Partial<StoredLine> = {}): StoredLine => ({
    id: ++id, account: "Conta XP", date: "2099-01-05", description, amount: money(amount, "BRL"), decision: null, categoryId: null, ...over,
  });
  const cell = (categoryId: string, amount: string): BudgetCell => ({
    year: 2099, month: 1, categoryId, amount: money(amount, "BRL"), provenance: "import", status: "projected",
  });
  const run = (lines: StoredLine[], cells: BudgetCell[]) => {
    const r = reconcile(lines, cells, ["Fulano de Tal"]);
    return { status: r.lines.map((l) => [l.status, l.matchedCategoryId]), open: r.open.map((o) => [o.categoryId, o.amount.amount.toString(), o.missing.amount.toString()]) };
  };

  it("reconhece transferência própria, fatura e rendimento", () => {
    const { status } = run([
      line("Pix enviado para FULANO DE TAL", "-10"), line("Transferência recebida da conta investimento", "5"), line("Transferência enviada para conta investimento", "-300"),
      line("Pagamento efetuado: Pagamento Fatura - FULANO DE TAL", "-7"), line("Rendimento automático", "0.1"),
      line("Cred Pontos Cashback Conta: Resgate Pontos", "10"), line("Pix enviado para Sicrano", "-3"),
    ], []);
    expect(status.map(([s]) => s)).toEqual(["transfer", "transfer", "transfer", "invoice", "yield", "yield", "pending"]);
  });

  it("resgate e aplicação do Itaú são transferência própria", () => {
    const { status } = run([
      line("RESGATE INT RESGATE FUNDOX", "500"), line("ESTORNO DE RESGATE INT EST RESG FUNDOX", "-500"),
      line("APLICAÇÃO APLICACAO FUNDOX INT", "-1400"), line("RESGATE DE PONTOS LOJA", "5"),
    ], []);
    expect(status.map(([s]) => s)).toEqual(["transfer", "transfer", "transfer", "pending"]);
  });

  it("liga ao orçamento quando 1 a 4 lançamentos somam o valor e a combinação é única", () => {
    const r = run(
      [line("Energia SA", "-50"), line("Clínica", "-600"), line("Reembolso", "250"), line("Contrato", "1000"), line("Diária", "40.5"), line("Loja", "-9")],
      [cell(energia, "50"), cell(medicos, "350"), cell(contrato, "1040.5"), cell(cat("expense", "Internet"), "70.5"), cell(cat("expense", "Plano de Saúde"), "0")],
    );
    expect(r.status).toEqual([
      ["budgeted", energia], ["budgeted", medicos], ["budgeted", medicos], ["budgeted", contrato], ["budgeted", contrato], ["pending", null],
    ]);
    // Sobra o que está no orçamento e não apareceu em extrato nenhum; zero não é pagamento.
    expect(r.open).toEqual([[cat("expense", "Internet"), "70.5", "70.5"]]);
  });

  it("não adivinha: combinação ambígua ou de outro mês fica pendente", () => {
    expect(run([line("A", "-50"), line("B", "-50")], [cell(energia, "50")]).status.map(([s]) => s)).toEqual(["pending", "pending"]);
    expect(run([line("A", "-50")], [cell(energia, "50"), cell(medicos, "50")]).status).toEqual([["pending", null]]);
    expect(run([line("A", "-50", { date: "2099-02-05" })], [cell(energia, "50")]).status).toEqual([["pending", null]]);
    expect(run([line("Entrada", "50")], [cell(energia, "50")]).status).toEqual([["pending", null]]);
  });

  it("a decisão do usuário vence, e o que ele ligou abate do que falta", () => {
    const r = run(
      [line("Contrato", "1000", { decision: "budgeted", categoryId: contrato }), line("Pix de Beltrano", "14", { decision: "outside" }), line("Taxa", "-20", { decision: "entry", categoryId: energia })],
      [cell(contrato, "1040.5"), cell(energia, "20")],
    );
    expect(r.status).toEqual([["budgeted", contrato], ["outside", null], ["entry", energia]]);
    expect(r.open).toEqual([[contrato, "1040.5", "40.5"], [energia, "20", "20"]]);
  });

  it("corrigir o que o app ligou sozinho solta o valor do orçamento, e o lançamento certo pode ocupar o lugar", () => {
    const wrong = line("Loja", "-50");
    const right = line("Energia SA", "-49");
    expect(run([wrong, right], [cell(energia, "50")]).status).toEqual([["budgeted", energia], ["pending", null]]);
    const outside = { ...wrong, decision: "outside" as const };
    expect(run([outside, right], [cell(energia, "50")])).toEqual({ status: [["outside", null], ["pending", null]], open: [[energia, "50", "50"]] });
    expect(run([outside, right], [cell(energia, "49")]).status).toEqual([["outside", null], ["budgeted", energia]]);
    const auto = [line("Pix enviado para FULANO DE TAL", "-10"), line("Pagamento Fatura", "-7"), line("Rendimento automático", "0.1")];
    expect(run(auto.map((l) => ({ ...l, decision: "entry", categoryId: energia })), []).status).toEqual(auto.map(() => ["entry", energia]));
  });

  it("só vira lançamento da grade o rendimento e o que o usuário mandou lançar", () => {
    const entries = statementEntries([
      line("Rendimento automático", "0.1"), line("Taxa", "-20", { decision: "entry", categoryId: energia }), line("Reembolso", "5", { decision: "entry", categoryId: energia }),
      line("Rendimento automático", "9", { decision: "outside" }), line("Pix enviado para Sicrano", "-3"),
    ]);
    expect(entries.map((t) => [t.categoryId, t.amount.amount.toString(), t.cashDate])).toEqual([
      [cat("income", "Rendimentos"), "0.1", "2099-01-05"], [energia, "20", "2099-01-05"], [energia, "-5", "2099-01-05"],
    ]);
  });

  it("já aconteceu: cartão comprado até hoje, parcela antiga e o que o extrato confirma; o resto é previsão", () => {
    const buy = (account: string, date: string, amount: string, categoryId: string, over: Partial<Transaction> = {}): Transaction => ({
      account, date, cashDate: "2099-02-10", amount: money(amount, "BRL"), description: "Loja", categoryId, installment: null, ...over,
    });
    const lines = [
      line("Energia SA", "-50"), line("Rendimento automático", "0.1"), line("Taxa", "-20", { decision: "entry", categoryId: medicos }),
      line("Pix enviado para Sicrano", "-3"), line("Clínica", "-7", { date: "2098-12-05", decision: "entry", categoryId: medicos }),
    ];
    const txns = [
      buy("Cartão XP", "2099-01-20", "10", medicos), buy("Cartão XP", "2099-01-21", "99", medicos), buy("Cartão XP", "2099-02-03", "7", medicos, { installment: { n: 2, of: 3 } }),
      buy("Cartão XP", "2099-01-19", "-4", medicos), buy("Cartão XP", "2098-12-01", "500", medicos, { cashDate: "2098-12-10" }), buy("Cartão XP", "2099-01-01", "1", medicos, { cashDate: null }),
      // Pix gravado como lançamento: o extrato que o confirma não conta de novo.
      buy("Conta XP", "2099-01-05", "30", energia, { cashDate: "2099-01-05" }), buy("Conta XP", "2099-01-06", "8", contrato, { cashDate: "2099-01-06" }),
    ];
    const done = happened(txns, reconcile(lines, [cell(energia, "50"), cell(contrato, "1000")], []).lines, "2099-01-20");
    expect(Object.fromEntries([...done].map(([k, v]) => [k, v.toString()]))).toEqual({
      [`2099-2-${medicos}`]: "13", [`2099-1-${medicos}`]: "20", [`2099-1-${energia}`]: "50", [`2099-1-${contrato}`]: "8", [`2099-1-${cat("income", "Rendimentos")}`]: "0.1",
    });
  });
});
