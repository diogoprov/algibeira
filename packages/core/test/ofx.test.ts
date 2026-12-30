import { describe, expect, it } from "vitest";
import { isOfx, parseOfx } from "../src/importers/ofx.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099), na estrutura dos arquivos dos bancos.
const HEADER = "OFXHEADER:100\r\nDATA:OFXSGML\r\nVERSION:102\r\nENCODING:USASCII\r\nCHARSET:1252\r\n\r\n";
// Itaú e Bradesco: campos sem fechar. Inter e Nubank: todos fechados.
const ofx = (close: boolean, bank: string, period: [string, string], trns: Record<string, string>[], ledger: [string, string], extra = "") => {
  const f = (k: string, v: string) => `<${k}>${v}${close ? `</${k}>` : ""}\r\n`;
  return `${HEADER}<OFX>\r\n<SIGNONMSGSRSV1><SONRS>${extra}</SONRS></SIGNONMSGSRSV1>\r\n<BANKMSGSRSV1><STMTTRNRS><STMTRS>\r\n${f("CURDEF", "BRL")}<BANKACCTFROM>\r\n${f("BANKID", bank)}${f("ACCTID", "0000")}${f("ACCTTYPE", "CHECKING")}</BANKACCTFROM>\r\n<BANKTRANLIST>\r\n${f("DTSTART", period[0])}${f("DTEND", period[1])}${trns
    .map((t) => `<STMTTRN>\r\n${Object.entries(t).map(([k, v]) => f(k, v)).join("")}</STMTTRN>\r\n`).join("")}</BANKTRANLIST>\r\n<LEDGERBAL>\r\n${f("BALAMT", ledger[0])}${f("DTASOF", ledger[1])}</LEDGERBAL>\r\n</STMTRS></STMTTRNRS></BANKMSGSRSV1>\r\n</OFX>\r\n`;
};
const t = (TRNTYPE: string, DTPOSTED: string, TRNAMT: string, MEMO: string, more = {}) => ({ TRNTYPE, DTPOSTED, TRNAMT, FITID: "1", MEMO, ...more });
const brief = (s: ReturnType<typeof parseOfx>) => s.lines.map((l) => [l.date, l.description, l.amount.amount.toString()]);
const inter = ofx(true, "077", ["20990101", "20990131"], [
  t("CREDIT", "20990120", "50.00", 'Pix recebido: "Cp :00000000-Fulano Exemplo"', { NAME: "Fulano Exemplo" }),
  t("PAYMENT", "20990105", "-20.50", 'Pagamento efetuado: "Conta Exemplo"', { NAME: "Conta Exemplo &amp; Cia" }),
], ["129.50", "20990131"]);

describe("extrato em OFX", () => {
  it("Inter: campos fechados, descrição igual à do CSV e saldo inicial pelo saldo final", () => {
    const s = parseOfx(inter);
    expect(isOfx(inter)).toBe(true);
    expect(s).toMatchObject({ account: "Conta Inter", from: "2099-01-01", to: "2099-01-31", ofx: true });
    expect(s.opening?.amount.toString()).toBe("100");
    expect(brief(s)).toEqual([["2099-01-20", "Pix recebido: Fulano Exemplo", "50"], ["2099-01-05", "Pagamento efetuado: Conta Exemplo & Cia", "-20.5"]]);
  });

  it("Itaú: campos sem fechar, do mais antigo para o mais novo, com linha de saldo e saldo de outro dia", () => {
    const s = parseOfx(ofx(false, "0341", ["20990102100000[-03:EST]", "20990131100000[-03:EST]"], [
      t("DEBIT", "20990102100000[-03:EST]", "-10.00", "TAR PACOTE"), t("CREDIT", "20990110100000[-03:EST]", "30.00", "PIX TRANSF  FULANO"), t("DEBIT", "20990131100000[-03:EST]", "999.00", "SALDO FINAL"),
    ], ["777.00", "20990404100000[-03:EST]"]));
    expect(s).toMatchObject({ account: "Conta Itaú", to: "2099-01-31", opening: null });
    expect(brief(s)).toEqual([["2099-01-10", "PIX TRANSF  FULANO", "30"], ["2099-01-02", "TAR PACOTE", "-10"]]);
  });

  it("vírgula nos centavos, banco fora da lista e arquivo gerado no meio do período", () => {
    const s = parseOfx(ofx(true, "0999", ["20990101", "20990131"], [t("DEBIT", "20990110", "-530,86", "Boleto")], ["0,00", "00000000"], "<DTSERVER>20990115</DTSERVER><FI><ORG>Banco Fictício</ORG></FI>"));
    expect(s).toMatchObject({ account: "Conta Banco Fictício", to: "2099-01-15", opening: null });
    expect(brief(s)).toEqual([["2099-01-10", "Boleto", "-530.86"]]);
  });

  it("recusa o que não dá para ler com certeza, sem citar o conteúdo", () => {
    const bad: [string, string][] = [
      [inter.replace("50.00", "1.234,56"), "lançamento 1 fora do formato"],
      [inter.replace("20990120", "20990231"), "lançamento 1 fora do formato"],
      [inter.replace("20990105", "20980105"), "lançamento 2 fora do período"],
      [inter.replace("PAYMENT", "DEBIT").replace("-20.50", "20.50"), "lançamento 2: saída com valor positivo"],
      [inter.replace("BRL", "USD"), "outra moeda"],
      [inter.slice(0, -60), "incompleto"],
      [inter.replace("</STMTTRN>", ""), "incompleto"],
      [inter.replace("<STMTRS>", "<STMTRS></STMTRS><STMTRS>"), "mais de uma conta"],
      [inter.replace("<STMTRS>", "<CCSTMTRS>"), "cartão"],
      [inter.replace("<DTEND>20990131</DTEND>", ""), "período"],
    ];
    for (const [text, message] of bad) expect(() => parseOfx(text)).toThrow(message);
  });

  // O tempo cresce com o tamanho do arquivo, não com o quadrado dele: antes, os três juntos levavam uns 5 segundos.
  it("arquivo quebrado com muitos blocos sem fechar não trava a leitura", () => {
    const start = performance.now();
    expect(() => parseOfx(inter.replace("<STMTTRN>", "<STMTTRN>".repeat(40_000)))).toThrow("incompleto");
    expect(() => parseOfx(inter.replaceAll("</STMTTRN>", "").replace("<STMTTRN>", "<STMTTRN>".repeat(40_000)))).toThrow("incompleto");
    const s = parseOfx(inter.replace("</LEDGERBAL>", "").replace("<LEDGERBAL>", "<LEDGERBAL>".repeat(40_000)));
    expect(s).toMatchObject({ opening: null, lines: [{}, {}] });
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
