import { Decimal } from "decimal.js";
import { money } from "../money.js";
import type { Statement, StatementLine } from "../statement.js";

// Extrato de conta em OFX, de qualquer banco. Layout conferido em 29/12/2026: Inter (arquivo real) e
// exemplos públicos de Itaú, Bradesco e Nubank. Uns bancos fecham cada campo; outros, só os blocos.
// O OFX não traz o saldo de cada lançamento: no lugar, confere se o arquivo está inteiro.
// Os erros citam só o número do lançamento, nunca o conteúdo.
const BANKS: Record<string, string> = {
  1: "Banco do Brasil", 33: "Santander", 77: "Inter", 104: "Caixa", 237: "Bradesco", 260: "Nubank", 336: "C6", 341: "Itaú", 348: "XP",
};
// Linha de saldo que alguns bancos gravam como se fosse um lançamento.
const BALANCE = /^saldo (final|inicial|anterior|total|parcial|dispon[ií]vel|do dia|em conta)\b/i;
const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export const isOfx = (text: string) => /<OFX>/i.test(text) && /OFXHEADER/i.test(text);

const field = (block: string, tag: string): string | null => {
  const m = new RegExp(`<${tag}>([^<\\r\\n]*)`, "i").exec(block);
  const v = m?.[1]!.replace(/&(\w+);/g, (all, name: string) => ENTITY[name.toLowerCase()] ?? all).trim();
  return v ? v : null;
};
// O texto até o fechamento do bloco. null = não fecha.
const until = (text: string, close: RegExp) => {
  const end = text.search(close);
  return end < 0 ? null : text.slice(0, end);
};
// "20990131100000[-03:EST]" → 2099-01-31: o dia já vem no horário do banco. null = sem data ou só zeros.
function day(text: string | null): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(text ?? "");
  const iso = m && `${m[1]}-${m[2]}-${m[3]}`;
  return iso && !Number.isNaN(Date.parse(iso)) && new Date(iso).toISOString().startsWith(iso) ? iso : null;
}
// Ponto ou vírgula nos centavos. Com separador de milhar não dá para saber qual é qual: erro.
const amountOf = (text: string | null) => (text !== null && /^[+-]?\d+([.,]\d{1,2})?$/.test(text) ? new Decimal(text.replace(",", ".").replace("+", "")) : null);

export function parseOfx(text: string): Statement {
  if (/<CCSTMTRS>/i.test(text)) throw new Error("OFX de cartão ainda não é aceito: use a fatura do banco");
  const statements = text.match(/<STMTRS>/gi)?.length ?? 0;
  if (statements !== 1) throw new Error(statements === 0 ? "OFX sem extrato de conta" : "OFX com mais de uma conta: baixe um arquivo por conta");
  if (!/<\/OFX>\s*$/i.test(text)) throw new Error("OFX incompleto: baixe o arquivo de novo");
  if (field(text, "CURDEF") !== "BRL") throw new Error("OFX em outra moeda: só reais");

  const start = day(field(text, "DTSTART"));
  const end = day(field(text, "DTEND"));
  if (!start || !end || start > end) throw new Error("OFX sem o período do extrato");
  const code = Number(field(text, "BANKID") ?? NaN);
  const bank = BANKS[code] ?? field(text, "ORG") ?? (Number.isNaN(code) ? null : `banco ${code}`);
  if (!bank) throw new Error("OFX sem o banco");

  // Corta em cada abertura e procura o fechamento só até a próxima: uma passada, mesmo num arquivo quebrado.
  const blocks = text.split(/<STMTTRN>/i).slice(1).map((b) => until(b, /<\/STMTTRN>/i));
  if (!blocks.every((b) => b !== null)) throw new Error("OFX incompleto: baixe o arquivo de novo");
  const lines = blocks.flatMap((b, i): StatementLine[] => {
    const [memo, name] = [field(b, "MEMO"), field(b, "NAME")];
    // Inter: 'Pix recebido: "…"' no MEMO e a outra parte no NAME. Fica como a descrição do CSV do banco, sem os acentos.
    const history = /^([^"]+: )"/.exec(memo ?? "")?.[1];
    const description = history && name ? history + name : memo ?? name;
    const [date, amount] = [day(field(b, "DTPOSTED")), amountOf(field(b, "TRNAMT"))];
    if (!description || !date || !amount) throw new Error(`lançamento ${i + 1} fora do formato`);
    if (BALANCE.test(description)) return [];
    if (date < start || date > end) throw new Error(`lançamento ${i + 1} fora do período do extrato`);
    if (field(b, "TRNTYPE")?.toUpperCase() === "DEBIT" && amount.gt(0)) throw new Error(`lançamento ${i + 1}: saída com valor positivo`);
    return [{ date, description, amount: money(amount, "BRL") }];
  }).sort((a, b) => b.date.localeCompare(a.date)); // do mais novo para o mais antigo

  // Arquivo baixado no meio do período só vale até o dia em que foi gerado.
  const issued = day(field(text, "DTSERVER"));
  const to = [issued && issued >= start && issued < end ? issued : end, lines[0]?.date ?? ""].sort().at(-1)!;

  // O saldo só serve se for do último dia do extrato: há banco que grava o saldo do dia do download.
  const opened = text.search(/<LEDGERBAL>/i);
  const ledger = (opened >= 0 && until(text.slice(opened), /<\/LEDGERBAL>/i)) || "";
  const balance = day(field(ledger, "DTASOF")) === to ? amountOf(field(ledger, "BALAMT")) : null;
  return {
    account: `${field(text, "ACCTTYPE")?.toUpperCase() === "SAVINGS" ? "Poupança" : "Conta"} ${bank}`,
    holder: null, from: start, to, ofx: true,
    opening: balance && money(lines.reduce((s, l) => s.minus(l.amount.amount), balance), "BRL"),
    lines,
  };
}
