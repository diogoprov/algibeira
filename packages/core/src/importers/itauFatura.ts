import { Decimal } from "decimal.js";
import { type Invoice, type InvoiceLine, installmentDate } from "../invoice.js";
import { money, sum } from "../money.js";
import type { SheetGrid } from "../sheet.js";

// Fatura do cartão Itaú em .xlsx (exportada pelo app do banco). Layout conferido em 28/12/2026.
// O arquivo traz o subtotal dos lançamentos: se a soma lida não fechar com ele, é recusado.
// Os erros citam só o número da linha, nunca o conteúdo.
const COLUMNS = ["Data", "Lançamento", "Parcelamento", "Valor"] as const;

export function parseItauFatura(grid: SheetGrid): Invoice {
  const head = grid.findIndex((r) => COLUMNS.every((c) => r.includes(c)));
  const dueRow = grid.findIndex((r) => r.includes("Vencimento"));
  if (head === -1 || dueRow === -1) throw new Error("a planilha não é uma fatura do cartão Itaú");
  const [dateCol, whatCol, partCol, valueCol] = COLUMNS.map((c) => grid[head]!.indexOf(c)) as [number, number, number, number];
  const due = grid[dueRow + 1]?.[grid[dueRow]!.indexOf("Vencimento")];
  if (!(due instanceof Date)) throw new Error("fatura do Itaú sem vencimento");

  const lines: InvoiceLine[] = [];
  let ignoredPayments = 0;
  let subtotal: Decimal | null = null;
  for (let r = head + 1; r < grid.length && subtotal === null; r++) {
    const row = grid[r]!;
    const what = row[whatCol];
    if (what === null || what === undefined || what === "Valor da fatura anterior") continue;
    const value = new Decimal(String(row[valueCol])).toSignificantDigits(15);
    if (what === "Subtotal") {
      subtotal = value;
      continue;
    }
    if (what === "PAGAMENTO COM SALDO" || what === "PAGAMENTO EFETUADO") {
      ignoredPayments++;
      continue;
    }
    if (what === "Controle de saldo" && value.isZero()) continue;
    const date = row[dateCol];
    if (!(date instanceof Date)) throw new Error(`linha ${r + 1} sem data`);
    const iso = date.toISOString().slice(0, 10);
    // Parcelado pela loja: "Parcela 4 de 5" na coluna, com a data da compra original. Seguro e
    // outras cobranças mensais: "04 de 05" no meio da descrição, já com a data do mês.
    const cell = row[partCol];
    const part = cell === null || cell === undefined ? null : /^Parcela (\d+) de (\d+)$/.exec(String(cell));
    if (cell !== null && cell !== undefined && !part) throw new Error(`parcela inválida na linha ${r + 1}`);
    const inText = part ? null : /(\d{2}) de (\d{2})/.exec(String(what));
    const n = part ?? inText;
    lines.push({
      date: part ? installmentDate(iso, Number(part[1])) : iso,
      description: (inText ? String(what).replace(inText[0], " ") : String(what)).trim().replace(/\s+/g, " "),
      amount: money(value, "BRL"),
      original: null,
      installment: n ? { n: Number(n[1]), of: Number(n[2]) } : null,
    });
  }
  if (subtotal === null || !sum(lines.map((l) => l.amount), "BRL").amount.equals(subtotal)) {
    throw new Error("a soma lida não fecha com o subtotal da fatura");
  }
  return { account: "Cartão Itaú", dueDate: due.toISOString().slice(0, 10), lines, ignoredPayments };
}
