import { Decimal } from "decimal.js";
import { type Invoice, type InvoiceLine, installmentDate, parseBRL } from "../invoice.js";
import { money, sum } from "../money.js";

// Fatura do cartão Inter em PDF, já convertida em linhas de texto. Layout conferido em 28/12/2026.
// O documento traz o total de cada cartão e o da fatura; se a soma lida não fechar com os dois, é
// porque alguma linha não foi entendida, e o arquivo é recusado.
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const HEADER = /\d{4}\*{4}\d{4} (\d{2})\/(\d{2})\/(\d{4}) (R\$ [\d.,]+)$/;
const ITEM = /^(\d{2}) de ([a-z]{3})\.? (\d{4}) (.+) - (\+ )?(R\$ [\d.,]+)$/;
const CARD_TOTAL = /^Total CARTÃO \d{4}\*{4}\d{4} (R\$ [\d.,]+)$/;
// O banco abate este estorno no total da fatura, mas não no total do cartão.
const REVERSAL = "REV JUROS PROJETADOS";
const ORIGIN = /^Valor e símbolo da moeda de origem: ([\d.]+,\d{2}) ([A-Z]{3})/;

export function parseInterFatura(raw: readonly string[]): Invoice {
  // O PDF às vezes cola o valor no "R$" ou põe espaços no meio dele ("R$ 123, 4 5").
  const text = raw.map((l) => l.replace(/R\$ ?/g, "R$ ").replace(/(?<=R\$ )[\d.,][\d., ]*$/, (v) => v.replaceAll(" ", "")));
  const header = text.map((l) => HEADER.exec(l)).find((m) => m !== null);
  if (!header) throw new Error("o PDF não é uma fatura do cartão Inter");
  const total = parseBRL(header[4]!);

  const lines: InvoiceLine[] = [];
  let ignoredPayments = 0;
  let cardStart = 0;
  for (const l of text) {
    const item = ITEM.exec(l);
    if (item) {
      const [, day, mon, year, rest, credit, value] = item;
      if (rest === "PAGAMENTO ON LINE" || (rest === "RESGATE PONTOS" && credit)) { // pontos quitam a fatura anterior
        ignoredPayments++;
        continue;
      }
      const month = MONTHS.indexOf(mon!) + 1;
      if (month === 0) throw new Error("mês desconhecido na fatura do Inter");
      const part = / \(Parcela (\d+) de (\d+)\)$/.exec(rest!);
      const n = part ? Number(part[1]) : 1;
      const amount = parseBRL(value!);
      lines.push({
        date: installmentDate(`${year}-${String(month).padStart(2, "0")}-${day}`, n),
        description: part ? rest!.slice(0, part.index) : rest!,
        amount: credit ? { ...amount, amount: amount.amount.negated() } : amount,
        original: null,
        installment: part ? { n, of: Number(part[2]) } : null,
      });
      continue;
    }
    const origin = ORIGIN.exec(l);
    if (origin && origin[2] === "USD" && lines.length > 0) {
      const usd = new Decimal(origin[1]!.replaceAll(".", "").replace(",", "."));
      lines[lines.length - 1] = { ...lines.at(-1)!, original: money(usd, "USD") };
    }
    const card = CARD_TOTAL.exec(l);
    if (card) {
      const read = sum(lines.slice(cardStart).filter((x) => x.description !== REVERSAL).map((x) => x.amount), "BRL");
      if (!read.amount.equals(parseBRL(card[1]!).amount)) throw new Error("a soma lida não fecha com o total de um dos cartões");
      cardStart = lines.length;
    }
  }
  if (!sum(lines.map((x) => x.amount), "BRL").amount.equals(total.amount)) {
    throw new Error("a soma lida não fecha com o total da fatura");
  }
  return { account: "Cartão Inter", dueDate: `${header[3]}-${header[2]}-${header[1]}`, lines, ignoredPayments };
}
