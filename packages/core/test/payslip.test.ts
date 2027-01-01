import { Decimal } from "decimal.js";
import { describe, expect, it } from "vitest";
import { parsePayFile } from "../src/importers/payslip.js";
import { importedPayers, type PayRecord } from "../src/payslip.js";

const text = (r: PayRecord | null) => r && Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v instanceof Decimal ? v.toFixed(2) : v]));
const swap = (rows: string[], a: string, b: string) => rows.map((r) => r.replace(a, b));

// ⚠️ DADOS FICTÍCIOS (ano 2099), no layout do contracheque do Sigepe: o valor vem uma linha antes do nome.
const servant = [
  "COMPROVANTE DE RENDIMENTOS - FOLHA NORMAL",
  "UNIVERSIDADE EXEMPLO",
  "UF",
  "NOME DO SERVIDOR MAT. SIAPE IDENT. ÚNICA",
  "PESSOA FICTÍCIA 0000000 000000000",
  "DEPENDENTE S.F. DEPENDENTE IR A.T.S.(%) CPF MÊS/ANO PAGAMENTO",
  "00 02 00 00000000000 DEZ 2099",
  "TIPO DISCRIMINAÇÃO PRAZO VALOR",
  "4.000,00", "RENDIMENTOS VENCIMENTO BASICO",
  "600,00", "AUXÍLIO-ALIMENTACÃO",
  "001 1.000,00", "FERIAS - ADICIONAL 1/3",
  "2.000,00", "RT - RETRIB. POR TITULAÇÃO AT",
  "001 500,00", "DESCONTOS REP.ERARIO L.0000/00",
  "100,00", "FUNPRESP-CONTR.MENSAL ALTERNAT",
  "50,00", "MENSALIDADE SINDICAL - EXEMPLO",
  "400,00", "CONT. PLANO SEGURIDADE SOCIAL",
  "Recado do mês ao servidor.",
  "BASE CÁLCULO DO TETO BASE CÁLCULO DO I.R. DEPÓSITO FGTS BRUTO DESCONTO LÍQUIDO",
  "0,00 5.000,00 0,00 7.600,00 1.050,00 6.550,00",
];

describe("contracheque do servidor", () => {
  it("conta no mês seguinte ao da folha e separa o que não se repete", () => {
    expect(text(parsePayFile(servant))).toEqual({
      payer: "UNIVERSIDADE EXEMPLO", period: "2100-01", income: "7000.00", repaid: "500.00", social: "400.00", withheld: "0.00", fund: "100.00",
      sponsor: null, healthBack: null, onceIncome: "1000.00", onceRepaid: "500.00", outside: "600.00",
    });
  });

  it("recusa item que não conhece, outra folha e conta que não fecha", () => {
    expect(() => parsePayFile(swap(servant, "AUXÍLIO-ALIMENTACÃO", "VANTAGEM NOVA"))).toThrow("VANTAGEM NOVA");
    expect(() => parsePayFile(swap(servant, "FOLHA NORMAL", "FOLHA SUPLEMENTAR"))).toThrow("folha normal");
    expect(() => parsePayFile(swap(servant, "7.600,00", "7.601,00"))).toThrow("não fecha");
    expect(() => parsePayFile(swap(servant, "5.000,00", "5.001,00"))).toThrow("base do imposto");
    expect(() => parsePayFile(swap(servant, "Recado do mês ao servidor.", "10,00"))).toThrow("fora do formato");
    expect(() => parsePayFile([...servant, ...servant])).toThrow("mais de um holerite");
    // Férias não se repetem, mesmo sem prazo impresso; prazo maior que 001 ainda continua.
    expect(text(parsePayFile(swap(swap(servant, "001 1.000,00", "1.000,00"), "001 500,00", "010 500,00")))).toMatchObject({ onceIncome: "1000.00", onceRepaid: "0.00" });
    // O mesmo item do outro lado (um acerto) não pode somar com o sinal trocado.
    expect(() => parsePayFile(swap(servant, "RT - RETRIB. POR TITULAÇÃO AT", "CONT. PLANO SEGURIDADE SOCIAL"))).toThrow("CONT. PLANO");
  });
});

// ⚠️ DADOS FICTÍCIOS (ano 2099), no layout do demonstrativo de pagamento de empresa.
const company = [
  "Demonstrativo de Pagamento",
  "EMPRESA CNPJ",
  "EMPRESA EXEMPLO LTDA 00.000.000/0000-00",
  "DATA DE PAGAMENTO SALÁRIO",
  "23/12/2099 10.000,00/MÊS",
  "CONTA QTDE VENCIMENTOS DESCONTOS",
  "0010 Salário Base 200 10.000,00",
  "0502 DSR (H.E./Adic.Not.) 100,00",
  "0525 Dif. de Médias 13º Sal 80,00",
  "1809 Adicional Noturno 30% 4.00 200,00",
  "3046 Horas Extras Interjornada 75% 3.00 300,00",
  "5250 IR Retido 13Sal 20,00",
  "5500 IR Retido 1.500,00",
  "5560 INSS 900,00",
  "5610 Vale Refeição 1,00",
  "----- BASE / OUTROS ----- ----- -------- --------",
  "8002 Contribuição - Trib. Salário 10.600,00",
  "VENCIMENTOS DESCONTOS LÍQUIDO",
  "10.680,00 2.421,00 8.259,00",
  "TOTAIS",
];

it("demonstrativo de empresa: conta no mês do pagamento, sem o 13º", () => {
  expect(text(parsePayFile(company))).toEqual({
    payer: "EMPRESA EXEMPLO LTDA", period: "2099-12", income: "10600.00", repaid: "0.00", social: "900.00", withheld: "1500.00", fund: "0.00",
    sponsor: null, healthBack: null, onceIncome: "0.00", onceRepaid: "0.00", outside: "80.00",
  });
  expect(() => parsePayFile(swap(company, "Vale Refeição", "Pensão Alimentícia"))).toThrow("Pensão Alimentícia");
  expect(() => parsePayFile(swap(company, "INSS", "INSS 13Sal"))).toThrow("INSS 13Sal");
  expect(() => parsePayFile([...company, ...company])).toThrow("mais de um holerite");
  expect(parsePayFile(swap(company, "EMPRESA EXEMPLO LTDA", "E".repeat(70)))!.payer).toHaveLength(60);
  expect(() => parsePayFile(swap(company, "2.421,00", "2.422,00"))).toThrow("não fecha");
  expect(() => parsePayFile(swap(company, "Trib. Salário 10.600,00", "Trib. Salário 10.500,00"))).toThrow("renda tributável");
});

// ⚠️ DADOS FICTÍCIOS (ano 2099), no layout do comprovante anual do servidor.
const yearly = [
  "MINISTÉRIO EXEMPLO COMPROVANTE DE RENDIMENTOS PAGOS E DE",
  "Exercício de 2100 Ano-Calendário de 2099",
  "CNPJ/CPF: NOME EMPRESARIAL / NOME COMPLETO:",
  "00.000.000/0000-00 UNIVERSIDADE EXEMPLO",
  "3 - RENDIMENTOS TRIBUTÁVEIS, DEDUÇÕES E IMPOSTO SOBRE A RENDA RETIDO NA FONTE VALOR EM REAIS",
  "01 - TOTAL DOS RENDIMENTOS (INCLUSIVE FÉRIAS) R$ 90.000,00",
  "02 - CONTRIBUIÇÃO PREVIDENCIÁRIA OFICIAL R$ 6.000,00",
  "03 - CONTRIBUIÇÃO A ENTIDADES DE PREVIDÊNCIA COMPLEMENTAR R$ 1.200,00",
  "04 - PENSÃO ALIMENTÍCIA R$ 0,00",
  "05 - IMPOSTO SOBRE A RENDA RETIDO NA FONTE (IRPF) R$ 9.000,00",
  "4 - RENDIMENTOS ISENTOS E NÃO TRIBUTÁVEIS VALOR EM REAIS",
  "05 - IMPOSTO SOBRE A RENDA RETIDO NA FONTE (IRPF) R$ 0,00",
  "01 - DESPESAS MÉDICAS - ODONTOLÓGICAS - HOSPITALARES:",
  "02 - PENSÃO ALIMENTÍCIA VALOR de P.A. VALOR 13o. P.A.",
  "6.1 - PARTE SERVIDOR",
  "00.000.000/0000-00 - FUNDO EXEMPLO R$ 1.200,00",
  "6.2 - PARTE PATRONAL",
  "00.000.000/0000-00 - FUNDO EXEMPLO R$ 1.100,00",
  "07 - RESSARCIMENTO À SAÚDE R$ 300,00",
];

it("informe do ano: traz a parte do governo e o ressarcimento, e não separa o que foi devolvido", () => {
  expect(text(parsePayFile(yearly))).toEqual({
    payer: "UNIVERSIDADE EXEMPLO", period: "2099", income: "90000.00", repaid: null, social: "6000.00", withheld: "9000.00", fund: "1200.00",
    sponsor: "1100.00", healthBack: "300.00", onceIncome: "0.00", onceRepaid: "0.00", outside: "0.00",
  });
  expect(() => parsePayFile(swap(yearly, "04 - PENSÃO ALIMENTÍCIA R$ 0,00", "04 - PENSÃO ALIMENTÍCIA R$ 10,00"))).toThrow("pensão");
  expect(() => parsePayFile(yearly.flatMap((r) => (r.startsWith("01 - DESPESAS") ? [r, "PLANO EXEMPLO R$ 10,00"] : [r])))).toThrow("despesas médicas");
  expect(() => parsePayFile(swap(yearly, "EXEMPLO R$ 1.200,00", "EXEMPLO R$ 1.300,00"))).toThrow("não fecha");
  expect(() => parsePayFile(swap(yearly, "EXEMPLO R$ 1.100,00", "EXEMPLO"))).toThrow("parte do governo");
  expect(parsePayFile(["Extrato de conta"])).toBeNull();
});

const zero = new Decimal(0);
const slip = (payer: string, period: string, income: string, more: Partial<PayRecord> = {}): PayRecord => ({
  payer, period, income: new Decimal(income), repaid: zero, social: new Decimal(10), withheld: new Decimal(5), fund: zero, sponsor: null, healthBack: null, onceIncome: zero, onceRepaid: zero, outside: zero, ...more,
});

describe("renda do ano pelos documentos", () => {
  it("mês sem holerite repete o anterior, sem férias nem devolução; antes do primeiro, fica fora", () => {
    const own = [slip("A", "2099-02", "150", { onceIncome: new Decimal(50), repaid: new Decimal(20), onceRepaid: new Decimal(20) }), slip("A", "2099-04", "200")];
    expect(importedPayers(own, [], 2099)).toEqual([{
      name: "A", income: "2050.00", repaid: "20.00", social: "110.00", withheld: "55.00", health: null, healthBack: null, // 150 + 100 + 9 × 200
      fund: "0.00", sponsor: "0.00", yearly: false, known: [2, 4], repeated: [3, 5, 6, 7, 8, 9, 10, 11, 12], absent: [1],
    }]);
    expect(importedPayers(own, [], 2100)[0]).toMatchObject({ income: "2400.00", known: [], absent: [] });
    expect(importedPayers(own, [], 2098)).toEqual([]);
    expect(importedPayers(own, [], 2101)).toEqual([]); // um holerite de dois anos atrás não prevê mais nada
  });

  it("o informe vale no lugar dos holerites do ano", () => {
    const year = slip("A", "2099", "900", { repaid: null, fund: new Decimal(30), sponsor: new Decimal(25), healthBack: new Decimal(7) });
    expect(importedPayers([slip("A", "2099-02", "150"), year], [], 2099)).toEqual([expect.objectContaining({ income: "900.00", repaid: null, healthBack: "7.00", fund: "30.00", sponsor: "25.00", yearly: true })]);
  });

  it("a parte do governo vem do extrato do fundo; sem ele, fica sem informação", () => {
    const own = [slip("A", "2099-11", "100", { fund: new Decimal(8) })];
    expect(importedPayers(own, [], 2099)[0]!.sponsor).toBeNull();
    expect(importedPayers(own, [{ month: "2099-10", amount: new Decimal(8) }, { month: "2099-12", amount: new Decimal(3) }], 2099)[0]!.sponsor).toBe("11.00");
  });
});
