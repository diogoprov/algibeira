import { type Invoice, type InvoiceLine, installmentDate, parseBRL } from "../invoice.js";

// Fatura do cartão XP em CSV (exportada pelo app da XP). Layout conferido em 28/12/2026.
// O arquivo não traz o vencimento: ele está no nome (FaturaAAAA-MM-DD.csv), e quem chama informa.
// Os erros citam só o número da linha, nunca o conteúdo.
const HEADER = "Data;Estabelecimento;Portador;Valor;Parcela";

export function parseXpFatura(text: string, dueDate: string): Invoice {
  const rows = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (rows[0] !== HEADER) throw new Error("cabeçalho diferente do CSV de fatura da XP");
  const lines: InvoiceLine[] = [];
  let ignoredPayments = 0;
  for (let i = 1; i < rows.length; i++) {
    if (rows[i] === "") continue;
    const cols = rows[i]!.split(";");
    const date = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(cols[0]!);
    if (cols.length !== 5 || !date) throw new Error(`linha ${i + 1} fora do formato`);
    if (cols[1] === "Pagamento de fatura") {
      ignoredPayments++;
      continue;
    }
    const part = /^(\d+) de (\d+)$/.exec(cols[4]!);
    if (!part && cols[4] !== "-") throw new Error(`parcela inválida na linha ${i + 1}`);
    let amount;
    try {
      amount = parseBRL(cols[3]!);
    } catch (e) {
      throw new Error(`linha ${i + 1}: ${(e as Error).message}`, { cause: e });
    }
    const purchase = `${date[3]}-${date[2]}-${date[1]}`;
    const n = part ? Number(part[1]) : 1;
    lines.push({
      date: installmentDate(purchase, n),
      description: cols[1]!.trim().replace(/\s+/g, " "),
      amount,
      original: null,
      installment: part ? { n, of: Number(part[2]) } : null,
    });
  }
  return { account: "Cartão XP", dueDate, lines, ignoredPayments };
}
