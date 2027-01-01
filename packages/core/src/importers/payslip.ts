import { Decimal } from "decimal.js";
import type { PayRecord } from "../payslip.js";
import { parseBRNumber } from "../statement.js";

// Holerites e informe de rendimentos em PDF. Três layouts, conferidos com arquivos reais em 01/01/2027.
// Item que não está nas listas é recusado pelo nome, sem adivinhar o que ele é. Os erros citam o nome do item, nunca um valor.
// O 13º não entra: é tributado à parte.

type Use = "income" | "repaid" | "social" | "withheld" | "fund" | "outside";
type Side = "earning" | "discount";
type Item = { name: string; side: Side; once: boolean; amount: Decimal };
type Known = readonly (readonly [start: string, side: Side, use: Use, whole?: "whole"])[]; // whole = o nome inteiro, e não só o começo

const N = String.raw`([\d.]+,\d{2})`;
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
const add = (values: readonly Decimal[]) => values.reduce((s, v) => s.plus(v), new Decimal(0));

const lookUp = (name: string, known: Known) => known.find(([start, , , whole]) => (whole ? plain(name) === start : plain(name).startsWith(start)));

function summary(items: readonly (Item & { use: Use })[], gross: string, discounts: string, net: string) {
  const of = (test: (i: Item & { use: Use }) => boolean) => add(items.filter(test).map((i) => i.amount));
  const [earned, lost] = [of((i) => i.side === "earning"), of((i) => i.side === "discount")];
  if (!earned.eq(parseBRNumber(gross)) || !lost.eq(parseBRNumber(discounts)) || !earned.minus(lost).eq(parseBRNumber(net))) throw new Error("a soma dos itens do holerite não fecha com o total");
  const use = (name: Use) => of((i) => i.use === name);
  return {
    income: use("income"), repaid: use("repaid"), social: use("social"), withheld: use("withheld"), fund: use("fund"),
    onceIncome: of((i) => i.use === "income" && i.once), onceRepaid: of((i) => i.use === "repaid" && i.once),
    outside: of((i) => i.use === "outside" && i.side === "earning"), sponsor: null, healthBack: null,
  };
}
function classify(item: Item, known: Known): Item & { use: Use } {
  const found = lookUp(item.name, known.filter(([, side]) => side === item.side));
  if (!found) throw new Error(`o holerite tem um item que o app ainda não conhece: ${item.name}`);
  return { ...item, use: found[2] };
}

// Contracheque do servidor federal (Sigepe). O valor de cada item está uma linha acima do nome, com o prazo na frente: 001 é a última vez. As férias nunca se repetem no mês seguinte.
const SERVANT: Known = [
  ["VENCIMENTO BASICO", "earning", "income"], ["RT - RETRIB. POR TITULACAO", "earning", "income"], ["FERIAS - ADICIONAL 1/3", "earning", "income"],
  ["AUXILIO-ALIMENTACAO", "earning", "outside"], ["ASSISTENCIA PRE-ESCOLAR", "earning", "outside"],
  ["REP.ERARIO", "discount", "repaid"], ["FUNPRESP-CONTR.MENSAL", "discount", "fund"], ["CONT. PLANO SEGURIDADE SOCIAL", "discount", "social"],
  ["MENSALIDADE SINDICAL", "discount", "outside"], ["COTA PARTE PRE-ESCOLAR", "discount", "outside"],
];
const MONTHS = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];
const SERVANT_TITLE = /^COMPROVANTE DE RENDIMENTOS - FOLHA (.+)$/;
const ONE = "o arquivo tem mais de um holerite: separe um por arquivo";
function parseServant(rows: readonly string[]): PayRecord {
  const title = rows.findIndex((r) => SERVANT_TITLE.test(r));
  if (rows.filter((r) => SERVANT_TITLE.test(r)).length > 1) throw new Error(ONE);
  if (SERVANT_TITLE.exec(rows[title]!)![1] !== "NORMAL") throw new Error("o app só lê o contracheque da folha normal");
  const start = rows.indexOf("TIPO DISCRIMINAÇÃO PRAZO VALOR");
  const end = rows.findIndex((r) => r.startsWith("BASE CÁLCULO DO TETO BASE CÁLCULO DO I.R."));
  const date = rows.map((r) => /^\d{2} \d{2} \d{2} \d{11} ([A-Z]{3}) (\d{4})$/.exec(r)).find((m) => m);
  const totals = new RegExp(`^${Array(6).fill(N).join(" ")}$`).exec(rows[end + 1] ?? "");
  const payer = rows[title + 1];
  if (start === -1 || end < start || !date || !MONTHS.includes(date[1]!) || !totals || !payer) throw new Error("contracheque fora do formato conhecido");

  const VALUE = new RegExp(`^(\\d{3} )?${N}$`);
  const items: Item[] = [];
  let side: Side | null = null;
  let i = start + 1;
  for (let m; i + 1 < end && (m = VALUE.exec(rows[i]!)); i += 2) {
    const [, heading, name] = /^(RENDIMENTOS |DESCONTOS )?(.+)$/.exec(rows[i + 1]!)!;
    if (heading) side = heading === "RENDIMENTOS " ? "earning" : "discount";
    if (side === null) throw new Error("contracheque fora do formato conhecido");
    items.push({ name: name!, side, once: m[1] === "001 " || plain(name!).startsWith("FERIAS"), amount: parseBRNumber(m[2]!) });
  }
  if (rows.slice(i, end).some((r) => VALUE.test(r))) throw new Error("contracheque fora do formato conhecido");

  const sums = summary(items.map((x) => classify(x, SERVANT)), totals[4]!, totals[5]!, totals[6]!);
  // A base impressa não inclui as férias, que têm imposto à parte. Conferir com ela prova que cada item foi para o lugar certo.
  const vacation = add(items.filter((x) => plain(x.name).startsWith("FERIAS")).map((x) => x.amount));
  if (!sums.income.minus(vacation).minus(sums.repaid).minus(sums.fund).minus(sums.social).eq(parseBRNumber(totals[2]!))) throw new Error("a base do imposto não confere com os itens do contracheque");
  // A folha de um mês é paga no começo do seguinte: o informe do ano soma de dezembro a novembro.
  const [month, year] = [MONTHS.indexOf(date[1]!) + 1, Number(date[2])];
  return { payer, period: month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`, ...sums };
}

// Demonstrativo de pagamento de empresa (CLT).
const COMPANY: Known = [
  ["SALARIO BASE", "earning", "income"], ["DSR (H.E./ADIC.NOT.)", "earning", "income"], ["ADICIONAL NOTURNO", "earning", "income"], ["HORAS EXTRAS", "earning", "income"],
  ["DIF. DE MEDIAS 13º SAL", "earning", "outside"],
  ["IR RETIDO 13SAL", "discount", "outside"], ["IR RETIDO", "discount", "withheld", "whole"], ["INSS", "discount", "social", "whole"], ["VALE REFEICAO", "discount", "outside"],
];
const COMPANY_TABLE = "CONTA QTDE VENCIMENTOS DESCONTOS";
function parseCompany(rows: readonly string[]): PayRecord {
  if (rows.filter((r) => r === COMPANY_TABLE).length > 1) throw new Error(ONE);
  const after = (heading: string) => rows[rows.indexOf(heading) + 1] ?? "";
  const payer = /^(.+) \d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/.exec(after("EMPRESA CNPJ"))?.[1];
  const date = /^\d{2}\/(\d{2})\/(\d{4}) /.exec(after("DATA DE PAGAMENTO SALÁRIO"));
  const totals = new RegExp(`^${N} ${N} ${N}$`).exec(after("VENCIMENTOS DESCONTOS LÍQUIDO"));
  const [start, end] = [rows.indexOf(COMPANY_TABLE), rows.findIndex((r) => r.startsWith("----- BASE / OUTROS"))];
  const taxed = rows.map((r) => new RegExp(String.raw`^\d{4} Contribuição - Trib\. Salário ${N}$`).exec(r)).find((m) => m);
  if (!payer || !date || !totals || end < start || !taxed) throw new Error("demonstrativo de pagamento fora do formato conhecido");
  const items = rows.slice(start + 1, end).map((row) => {
    const m = new RegExp(String.raw`^\d{4} (.+?)(?: \d+(?:\.\d+)?)? ${N}$`).exec(row);
    if (!m) throw new Error("demonstrativo de pagamento fora do formato conhecido");
    const name = m[1]!;
    // O texto do PDF não diz a coluna: o lado vem da lista, e a soma de cada coluna confirma.
    const side = lookUp(name, COMPANY)?.[1] ?? "earning";
    return classify({ name, side, once: false, amount: parseBRNumber(m[2]!) }, COMPANY);
  });
  const sums = summary(items, totals[1]!, totals[2]!, totals[3]!);
  if (!sums.income.eq(parseBRNumber(taxed[1]!))) throw new Error("a renda tributável não confere com os itens do demonstrativo");
  return { payer, period: `${date[2]}-${date[1]}`, ...sums };
}

// Comprovante anual de rendimentos do servidor federal.
function parseYearly(rows: readonly string[]): PayRecord {
  const year = rows.map((r) => /^Exercício de \d{4} Ano-Calendário de (\d{4})$/.exec(r)).find((m) => m)?.[1];
  const payer = /^\S+ (.+)$/.exec(rows[rows.indexOf("CNPJ/CPF: NOME EMPRESARIAL / NOME COMPLETO:") + 1] ?? "")?.[1];
  const [start, end] = [rows.findIndex((r) => r.startsWith("3 - RENDIMENTOS TRIBUTÁVEIS")), rows.findIndex((r) => r.startsWith("4 - RENDIMENTOS ISENTOS"))];
  const value = (list: readonly string[], begin: string) => {
    const m = list.map((r) => (r.startsWith(begin) ? new RegExp(String.raw` R\$ ${N}$`).exec(r) : null)).find((x) => x);
    if (!m) throw new Error("informe de rendimentos fora do formato conhecido");
    return parseBRNumber(m[1]!);
  };
  if (!year || !payer || start === -1 || end < start) throw new Error("informe de rendimentos fora do formato conhecido");
  const taxed = rows.slice(start, end);
  if (!value(taxed, "04 - PENSÃO ALIMENTÍCIA").isZero()) throw new Error("o informe tem pensão alimentícia, que o app ainda não calcula");
  const medical = rows.findIndex((r) => r.startsWith("01 - DESPESAS MÉDICAS"));
  if (medical === -1 || rows[medical] !== "01 - DESPESAS MÉDICAS - ODONTOLÓGICAS - HOSPITALARES:" || !rows[medical + 1]?.startsWith("02 - PENSÃO ALIMENTÍCIA")) throw new Error("o informe traz despesas médicas em um formato que o app ainda não conhece");

  const fund = value(taxed, "03 - CONTRIBUIÇÃO A ENTIDADES DE PREVIDÊNCIA COMPLEMENTAR");
  const [own, government, back] = ["6.1 - PARTE SERVIDOR", "6.2 - PARTE PATRONAL", "07 - RESSARCIMENTO À SAÚDE"].map((t) => rows.findIndex((r) => r.startsWith(t))) as [number, number, number];
  const part = (from: number, to: number) => add(rows.slice(from + 1, to).flatMap((r) => new RegExp(String.raw` R\$ ${N}$`).exec(r)?.[1] ?? []).map(parseBRNumber));
  if (own === -1 || government < own || back < government) throw new Error("informe de rendimentos fora do formato conhecido");
  if (!part(own, government).eq(fund)) throw new Error("a previdência complementar do informe não fecha");
  if (fund.gt(0) && !rows.slice(government + 1, back).some((r) => new RegExp(String.raw` R\$ ${N}$`).test(r))) throw new Error("o informe não mostra a parte do governo na previdência complementar");
  const zero = new Decimal(0);
  return {
    payer, period: year, income: value(taxed, "01 - TOTAL DOS RENDIMENTOS"), repaid: null, social: value(taxed, "02 - CONTRIBUIÇÃO PREVIDENCIÁRIA OFICIAL"), withheld: value(taxed, "05 - IMPOSTO SOBRE A RENDA RETIDO"),
    fund, sponsor: part(government, back), healthBack: value(rows, "07 - RESSARCIMENTO À SAÚDE"), onceIncome: zero, onceRepaid: zero, outside: zero,
  };
}

const MAX_NAME = 60; // o mesmo limite do nome digitado no Imposto de Renda
// null = não é holerite nem informe.
export function parsePayFile(rows: readonly string[]): PayRecord | null {
  const record = parse(rows);
  return record && { ...record, payer: record.payer.slice(0, MAX_NAME).trim() };
}
function parse(rows: readonly string[]): PayRecord | null {
  if (rows.some((r) => SERVANT_TITLE.test(r)) && rows.some((r) => r.includes("MAT. SIAPE"))) return parseServant(rows);
  if (rows[0] === "Demonstrativo de Pagamento" && rows.includes(COMPANY_TABLE)) return parseCompany(rows);
  if (rows.some((r) => r.endsWith("COMPROVANTE DE RENDIMENTOS PAGOS E DE"))) return parseYearly(rows);
  return null;
}
