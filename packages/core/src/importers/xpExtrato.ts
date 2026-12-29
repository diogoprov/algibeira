import { money } from "../money.js";
import { checkRunningBalance, isoDate, parseBRNumber, type Statement } from "../statement.js";

// Extrato da conta digital XP em PDF. Layout conferido em 28/12/2026. Descrição longa quebra em volta
// da linha do valor: o começo fica na linha de cima e o fim na de baixo.
// Os erros citam só o número da linha, nunca o conteúdo.
const ROW = /^(\d{2}\/\d{2})\/(\d{2}) às \d{2}:\d{2}:\d{2} (.*?) ?(-?)R\$ ([\d.]+,\d{2}) (-?)R\$ ([\d.]+,\d{2})$/;
const HEAD = "Data Descrição Valor Saldo";

export const isXpExtrato = (rows: readonly string[]) => rows.includes("Conta Digital Extrato");

export function parseXpExtrato(rows: readonly string[]): Statement {
  const holder = rows.map((r) => /^(.+?) Banco XP S\.A \|/.exec(r)).find((m) => m);
  const period = rows.map((r) => /De: (\d{2}\/\d{2}\/\d{4}) Até: (\d{2}\/\d{2}\/\d{4})/.exec(r)).find((m) => m);
  const start = rows.indexOf(HEAD);
  const end = rows.findIndex((r) => r.startsWith("Extrato simples para conferência"));
  if (!holder || !period || start === -1 || end === -1) throw new Error("extrato da XP fora do formato conhecido");

  const items = [];
  let above: string | null = null; // descrição que veio antes da linha do valor
  for (let i = start + 1; i < end; i++) {
    if (rows[i] === HEAD) continue;
    const m = ROW.exec(rows[i]!);
    if (!m) {
      if (above !== null) throw new Error(`linha ${i + 1} fora do formato`);
      above = rows[i]!;
      continue;
    }
    let description = m[3]!;
    if (description === "") {
      if (above === null) throw new Error(`linha ${i + 1} sem descrição`);
      description = above;
      above = null;
      const below = rows[i + 1]!;
      if (i + 1 < end && below !== HEAD && !ROW.test(below)) {
        description += ` ${below}`;
        i++;
      }
    }
    if (above !== null) throw new Error(`linha ${i} fora do formato`);
    items.push({ date: isoDate(`${m[1]}/20${m[2]}`), description, amount: parseBRNumber(m[4]! + m[5]!), balance: parseBRNumber(m[6]! + m[7]!) });
  }
  if (above !== null) throw new Error(`linha ${end} fora do formato`);
  checkRunningBalance(items);
  const first = items.at(-1);
  return {
    account: "Conta XP", holder: holder[1]!, from: isoDate(period[1]!), to: isoDate(period[2]!),
    opening: first ? money(first.balance.minus(first.amount), "BRL") : null,
    lines: items.map(({ date, description, amount }) => ({ date, description, amount: money(amount, "BRL") })),
  };
}
