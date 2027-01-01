import { describe, expect, it } from "vitest";
import { isFunpresp, parseFunpresp } from "../src/importers/funpresp.js";
import { isGlobalXp, parseGlobalXp } from "../src/importers/globalXp.js";
import { parseXpPosition } from "../src/importers/xpPosition.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099), no layout do extrato detalhado da FUNPRESP.
const funpresp = [
  "Fundação de Previdência Complementar do Servidor Público Federal do Poder Executivo - FUNPRESP-EXE CNPJ: 0",
  "Contribuições Cotizadas Detalhado",
  "01/2099 03/02/2099 0,00000000 N/A Básica 3,74 0,00 3,74 0,00 0,00 3,74 0,00 0,00000",
  "01/2099 03/02/2099 2,20000000 P2 Básica 13º 55,00 55,00 110,00 0,00 0,00 0,00 110,00 50,00000",
  "12/2098 05/01/2099 2,00000000 P2 Básica 60,00 50,00 110,00 8,00 1,00 1,00 100,00 50,00000",
  "12/2098 Troca de Perfis de Investimentos",
  "11/2098 02/12/2098 1,00000000 P1 Básica 50,00 50,00 100,00 0,00 0,00 0,00 100,00 100,00000",
  "Saldo da Conta",
  "Atualizado até 16/02/2099 | Cota - R$ 2,50000000",
  "Reserva Conta Total acumulado (R$) Total de cotas Total atualizado (R$)",
  "Total 310,00 201,00000 502,50",
  "Rendimento 192,50",
];

describe("extrato da FUNPRESP", () => {
  it("saldo de cada mês: cotas de antes do depósito seguinte, contadas a partir do total oficial", () => {
    expect(isFunpresp(funpresp)).toBe(true);
    const p = parseFunpresp(funpresp);
    expect(p.account).toBe("FUNPRESP");
    expect(p.holdings.map((h) => [h.month, h.asOf, h.quantity?.toString(), h.price?.toString(), h.value.amount.toString()])).toEqual([
      ["2098-12", "2099-01-05", "101", "2", "202"],
      ["2099-01", "2099-02-03", "151", "2.2", "332.2"],
      ["2099-02", "2099-02-16", "201", "2.5", "502.5"],
    ]);
    // Parte do governo no mês em que entrou no fundo, sem o 13º.
    expect(p.sponsors!.map((s) => [s.month, s.amount.toString()])).toEqual([["2099-02", "0"], ["2099-01", "50"], ["2098-12", "50"]]);
  });

  it("recusa linha desconhecida ou total que não fecha", () => {
    const swap = (a: string, b: string) => funpresp.map((r) => r.replace(a, b));
    expect(() => parseFunpresp(swap("Total 310,00", "Total 311,00"))).toThrow("reserva");
    expect(() => parseFunpresp(swap("502,50", "502,60"))).toThrow("saldo");
    expect(() => parseFunpresp(swap("8,00 1,00", "8,00 2,00"))).toThrow("linha 5");
    expect(() => parseFunpresp(swap("P2 Básica 60,00", "P2 Básica"))).toThrow("linha 5");
  });
});

// ⚠️ DADOS FICTÍCIOS (ano 2099), no layout do extrato mensal da XP Investments US.
const globalEn = [
  "XP Investments US LLC",
  "BR Statement Date: 2099-06-01 - 2099-06-30",
  "Opening Balance Closing Balance",
  "Cash Balance 1.00 4.50",
  "Securities Valuation 900.00 2,100.50",
  "Total Net Worth 901.00 2,105.00",
  "PORTFOLIO",
  "Description Symbol Quantity Securities on Price($) Market Value Previous Period's % Change % of Total",
  "CUSIP Loan Market Value Portfolio",
  "FAKE BOND FUND TOTAL AAA AAA 2.00 0 1,000.25 2,000.50 900.00 122.28 95.24",
  "MRKT 000000AA1",
  "FAKE INC COM BBB 0.50 0 200.00 100.00 0.00 100.00 4.76",
  "000000BB2",
  "Total 2,100.50 900.00",
  "Page 2 of 2",
];
const globalPt = [
  "XP Investments US LLC",
  "BR Data do extrato: 2099-04-01 - 2099-04-30",
  "Saldo disponível 0,00 4,50",
  "Saldo investido 0,00 2.000,50",
  "Patrimônio Líquido Total 0,00 2.005,00",
  "CARTEIRA",
  "Descrição Símbolo Quantidade Ativos alugados Preço($) Posição atual Posição do período Alteração % % Total da",
  "CUSIP anterior carteira",
  "FAKE BOND FUND TOTAL AAA AAA 2,00 0 1.000,25 2.000,50 0,00 -100,00 100,00",
  "MRKT 000000AA1",
  "Total 2.000,50 0,00",
];

describe("extrato da Global XP", () => {
  const read = (rows: string[]) => {
    const p = parseGlobalXp(rows);
    return p.holdings.map((h) => [h.asOf, h.name, h.quantity?.toString(), h.price?.toString(), h.value.amount.toString(), h.value.currency]);
  };
  it("lê ativos e caixa em dólar, em inglês e em português", () => {
    expect([isGlobalXp(globalEn), isGlobalXp(globalPt), isGlobalXp(funpresp)]).toEqual([true, true, false]);
    expect(read(globalEn)).toEqual([
      ["2099-06-30", "AAA · FAKE BOND FUND TOTAL AAA MRKT", "2", "1000.25", "2000.5", "USD"],
      ["2099-06-30", "BBB · FAKE INC COM", "0.5", "200", "100", "USD"],
      ["2099-06-30", "Caixa", "4.5", "1", "4.5", "USD"],
    ]);
    expect(read(globalPt)).toEqual([
      ["2099-04-30", "AAA · FAKE BOND FUND TOTAL AAA MRKT", "2", "1000.25", "2000.5", "USD"],
      ["2099-04-30", "Caixa", "4.5", "1", "4.5", "USD"],
    ]);
  });

  it("recusa linha desconhecida ou total que não fecha", () => {
    const swap = (a: string, b: string) => globalEn.map((r) => r.replace(a, b));
    expect(() => read(swap("Valuation 900.00 2,100.50", "Valuation 900.00 2,100.60"))).toThrow("soma dos ativos");
    expect(() => read(swap("901.00 2,105.00", "901.00 2,106.00"))).toThrow("patrimônio");
    expect(() => read(swap("0 200.00 100.00", "0 200.00 150.00"))).toThrow("linha 12 não fecha");
    expect(() => read(swap("BBB 0.50", "BBB"))).toThrow("linha 12 fora do formato");
    expect(() => read(globalEn.slice(0, 13))).toThrow("soma dos ativos");
  });
});

// ⚠️ DADOS FICTÍCIOS (ano 2099), no layout da "Posição detalhada" da XP.
const _ = null;
const xp = [
  [_, _, _, _, _, "Conta: 0 | 28/12/2099, 10:00"],
  [_],
  ["Fulano, este é o seu patrimônio", "Total investido", "Saldo Disponível", "Saldo projetado"],
  ["R$ 4.360,50", "R$ 4.310,50", "R$ 50,00", "R$ 50,00"],
  [_],
  ["Ações", _, _, _, _, _, "R$ 1.000,00"],
  [_],
  ["23,2% | Renda Variável Brasil", "Saldo", "% Alocação", "Rentabilidade", "Preço médio", "Último preço (R$)", "Qtd. total"],
  ["FAKE3", "R$ 1.000,00", "23,2%", "-1%", "R$ 11,00", "R$ 10,00", "100"],
  [_],
  ["Fundos de Investimentos", _, _, _, _, _, "R$ 2.300,00"],
  ["30% | Pós-Fixado", _, _, "Saldo", "% Alocação", "Valor aplicado", "Saldo líquido"],
  ["Fundo Fictício", _, _, "R$ 1.300,00", "30%", "R$ 1.000,00", "R$ 1.250,00"],
  ["23% | Inflação", _, _, "Saldo", "% Alocação", "Valor aplicado", "Saldo líquido"],
  ["Outro Fundo", _, _, "R$ 1.000,00", "23%", "R$ 900,00", "R$ 990,00"],
  ["Tesouro Direto", _, _, _, _, _, "R$ 1.000,00"],
  ["23% | Prefixado", "Saldo", "% Alocação", "Valor aplicado", "Quantidade", "Disponível", "Vencimento"],
  ["LTN jan/2103", "R$ 1.000,00", "23%", "R$ 900,00", "1,25", "1,25", "01/01/2103"],
  ["Dividendos, proventos e outras distribuições"],
  ["Proventos"],
  ["Ações", _, _, _, _, _, "R$ 10,50"],
  ["0,1% | Renda Variável Brasil", "Provisionado", "% Alocação", "Valor provisionado bruto", "Valor provisionado líquido", "Evento", "Previsão pagamento"],
  ["FAKE3", "100", "0%", "R$ 10,00", "R$ 8,50", "JURO", "31/12/2100"],
  ["FAKE3", "100", "0%", "R$ 0,50", "R$ 0,50", "DIVIDENDO", "31/12/2100"],
  ["Custódia Remunerada"],
  ["Ações e Fundos Imobiliários", _, _, _, _, _, "R$ 1.000,00"],
  ["23% | Renda Variável Brasil", _, "Valor total", "% Alocação", "Valor atual (PU)", "Quantidade", "Data de vencimento"],
  ["FAKE3", _, "R$ 1.000,00", "23%", "R$ 10,00", "100", "28/12/2099"],
];

describe("posição detalhada da XP", () => {
  it("lê cada classe, soma os proventos e não repete a custódia remunerada", () => {
    const p = parseXpPosition(xp);
    expect(p.account).toBe("XP");
    expect(p.holdings.map((h) => [h.asOf, h.name, h.quantity?.toString() ?? null, h.price?.toString() ?? null, h.value.amount.toString()])).toEqual([
      ["2099-12-28", "FAKE3 · Ações", "100", "10", "1000"],
      ["2099-12-28", "Fundo Fictício · Fundos de Investimentos", null, null, "1300"],
      ["2099-12-28", "Outro Fundo · Fundos de Investimentos", null, null, "1000"],
      ["2099-12-28", "LTN jan/2103 · Tesouro Direto", "1.25", null, "1000"],
      ["2099-12-28", "Proventos a receber", null, null, "10.5"],
      ["2099-12-28", "Caixa", null, null, "50"],
    ]);
  });

  it("recusa total que não fecha, coluna desconhecida e ativo repetido", () => {
    const swap = (line: number, col: number, text: string) => xp.map((r, i) => (i + 1 === line ? r.map((c, j) => (j === col ? text : c)) : r));
    expect(() => parseXpPosition(swap(4, 2, "R$ 50,01"))).toThrow("patrimônio");
    expect(() => parseXpPosition(xp.map((r, i) => (i === 3 ? ["R$ 4.360,51", "R$ 4.310,51", "R$ 50,00"] : r)))).toThrow("total investido");
    expect(() => parseXpPosition(swap(11, 6, "R$ 2.300,01"))).toThrow("total da linha 11");
    expect(() => parseXpPosition(swap(9, 6, "101"))).toThrow("linha 9");
    expect(() => parseXpPosition(swap(8, 1, "Outra coluna"))).toThrow("linha 9");
    expect(() => parseXpPosition(swap(15, 0, "Fundo Fictício"))).toThrow("mesmo ativo");
  });
});
