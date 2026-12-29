import type { Decimal } from "decimal.js";
import { money } from "../money.js";
import { isoDate, parseBRNumber, type Statement, type StatementLine } from "../statement.js";

// Extrato da conta corrente Itaú em PDF. Layout conferido em 28/12/2026. A descrição vem nas linhas
// abaixo do valor; data e valor sem descrição é o saldo daquele dia, e a última é o saldo anterior.
// Os erros citam só o número da linha, nunca o conteúdo.
const ROW = /^(\d{2}\/\d{2}\/\d{4}) (-?[\d.]+,\d{2})$/;

export const isItauExtrato = (rows: readonly string[]) => rows.includes("Extrato conta corrente");

export function parseItauExtrato(rows: readonly string[]): Statement {
  const period = rows.map((r) => /^Período de visualização: (\d{2}\/\d{2}\/\d{4}) até (\d{2}\/\d{2}\/\d{4})/.exec(r)).find((m) => m);
  const start = rows.findIndex((r) => r.startsWith("Data Lançamentos Descrição"));
  const end = rows.indexOf("Posição consolidada");
  if (!period || start === -1 || end === -1) throw new Error("extrato do Itaú fora do formato conhecido");

  const lines: StatementLine[] = [];
  const balances: { date: string; balance: Decimal }[] = [];
  for (let i = start; i < end; i++) {
    if (rows[i]!.startsWith("Data Lançamentos Descrição")) continue;
    const m = ROW.exec(rows[i]!);
    if (!m) throw new Error(`linha ${i + 1} fora do formato`);
    const text: string[] = [];
    while (i + 1 < end && !ROW.test(rows[i + 1]!)) {
      i++;
      if (!rows[i]!.startsWith("Data Lançamentos Descrição")) text.push(rows[i]!);
    }
    const date = isoDate(m[1]!);
    const value = parseBRNumber(m[2]!);
    if (text.length === 0) balances.push({ date, balance: value });
    else lines.push({ date, description: text.join(" "), amount: money(value, "BRL") });
  }
  // Cada saldo = saldo anterior + lançamentos desde então. O banco não mostra saldo de fim de semana:
  // o lançamento de sábado só fecha com o saldo do dia útil seguinte.
  for (let i = 0; i + 1 < balances.length; i++) {
    const [now, before] = [balances[i]!, balances[i + 1]!];
    const between = lines.filter((l) => l.date > before.date && l.date <= now.date);
    const expected = between.reduce((acc, l) => acc.plus(l.amount.amount), before.balance);
    if (!expected.equals(now.balance)) throw new Error(`o saldo de número ${i + 1} não fecha`);
  }
  const [newest, oldest] = [balances[0]?.date, balances.at(-1)?.date];
  if (lines.some((l) => newest === undefined || l.date > newest || l.date <= oldest!)) {
    throw new Error("há lançamento sem saldo para conferir: baixe o extrato de novo no próximo dia útil");
  }
  const opening = balances.at(-1);
  return {
    account: "Conta Itaú", holder: rows[0]!, from: isoDate(period[1]!), to: isoDate(period[2]!),
    opening: opening ? money(opening.balance, "BRL") : null, lines,
  };
}
