import { money } from "../money.js";
import { checkRunningBalance, isoDate, parseBRNumber, type Statement } from "../statement.js";

// Extrato da conta Inter em CSV (anexo do e-mail do banco). Layout conferido em 28/12/2026. O OFX do
// mesmo e-mail não traz o saldo de cada lançamento, que é o que permite conferir a leitura.
// Os erros citam só o número da linha, nunca o conteúdo.
const HEADER = "Data Lançamento;Histórico;Descrição;Valor;Saldo";

export const isInterExtrato = (text: string) => /^\uFEFF?\s*Extrato Conta Corrente\s*\r?\n/.test(text);

export function parseInterExtrato(text: string): Statement {
  const rows = text.split(/\r?\n/);
  const period = rows.map((r) => /^Período ;(\d{2}\/\d{2}\/\d{4}) a (\d{2}\/\d{2}\/\d{4})/.exec(r)).find((m) => m);
  const start = rows.indexOf(HEADER);
  if (!period || start === -1) throw new Error("extrato do Inter fora do formato conhecido");
  const items = rows.slice(start + 1).flatMap((r, i) => {
    if (r === "") return [];
    const cols = r.split(";").map((c) => c.trim());
    if (cols.length !== 5 || !/^\d{2}\/\d{2}\/\d{4}$/.test(cols[0]!)) throw new Error(`linha ${start + i + 2} fora do formato`);
    return [{ date: isoDate(cols[0]!), description: `${cols[1]}: ${cols[2]}`, amount: parseBRNumber(cols[3]!), balance: parseBRNumber(cols[4]!) }];
  });
  checkRunningBalance(items);
  const first = items.at(-1);
  return {
    account: "Conta Inter", holder: null, from: isoDate(period[1]!), to: isoDate(period[2]!),
    opening: first ? money(first.balance.minus(first.amount), "BRL") : null,
    lines: items.map(({ date, description, amount }) => ({ date, description, amount: money(amount, "BRL") })),
  };
}
