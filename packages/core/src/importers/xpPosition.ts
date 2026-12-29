import { Decimal } from "decimal.js";
import { money } from "../money.js";
import type { Holding, Position } from "../position.js";
import { isoDate, parseBRNumber } from "../statement.js";
import type { SheetGrid } from "../sheet.js";

// "Posição detalhada" da XP (.xlsx, aba "Sua carteira"), conferida com o arquivo de 28/12/2026.
// Cada classe tem uma linha de título com o total, e um ou mais blocos com cabeçalho próprio.
// O saldo disponível (dinheiro parado na conta investimento) entra como Caixa: ele não está no extrato
// da conta corrente da XP, que é outra conta.
// Os erros citam só o número da linha, nunca o conteúdo.
export const XP_POSITION_SHEET = "Sua carteira";
const VALUE = ["Saldo", "Saldo a mercado", "Valor provisionado bruto"];
const QUANTITY = ["Qtd. total", "Quantidade", "Quantidade de Cotas"];
const PRICE = ["Último preço (R$)", "Preço Unitário", "Última cotação"];

const reais = (text: string) => parseBRNumber(text.replace("R$ ", ""));
// Quantidade: "100", "1.234" ou "2,50".
function count(text: string): Decimal {
  if (!/^\d{1,3}(\.\d{3})*(,\d+)?$|^\d+(,\d+)?$/.test(text)) throw new Error("quantidade fora do formato");
  return new Decimal(text.replaceAll(".", "").replace(",", "."));
}

export function parseXpPosition(grid: SheetGrid): Position {
  const rows = grid.map((r) => r.map((c) => (c === null || c === undefined ? "" : String(c).replace(/\s+/g, " ").trim())));
  const date = /\| (\d{2}\/\d{2}\/\d{4}),/.exec(rows[0]?.join(" ") ?? "")?.[1];
  const top = rows.findIndex((r) => r[1] === "Total investido");
  if (!date || top < 0) throw new Error("posição da XP fora do formato conhecido");
  const asOf = isoDate(date);
  const [wealth, total, cash] = [0, 1, 2].map((c) => reais(rows[top + 1]?.[c] ?? "")) as [Decimal, Decimal, Decimal];
  if (rows[top]![2] !== "Saldo Disponível" || !total.plus(cash).equals(wealth)) throw new Error("investido e saldo disponível não fecham com o patrimônio");

  const holdings: Holding[] = [];
  const add = (name: string, quantity: Decimal | null, price: Decimal | null, value: Decimal) => {
    if (holdings.some((h) => h.name === name)) throw new Error("o mesmo ativo aparece em duas linhas");
    holdings.push({ month: asOf.slice(0, 7), asOf, name, quantity, price, value: money(value, "BRL") });
  };
  let section: { name: string; declared: Decimal; sum: Decimal; line: number } | null = null;
  let columns: string[] = [];
  let receivable: Decimal | null = null; // proventos provisionados; null antes da parte de proventos
  const close = () => {
    if (section && !section.sum.equals(section.declared)) throw new Error(`o total da linha ${section.line} não fecha`);
  };

  for (let i = top + 2; i < rows.length; i++) {
    const row = rows[i]!;
    const filled = row.filter((c) => c !== "").length;
    if (filled === 0) continue;
    // A custódia remunerada repete ativos que já estão nas classes acima.
    if (row[0] === "Custódia Remunerada") break;
    if (filled === 1 && row[0]!.startsWith("Dividendos, proventos")) {
      receivable = new Decimal(0);
      continue;
    }
    if (filled === 1 && row[0] === "Proventos" && receivable) continue;
    try {
      if (filled === 2 && row[0] && row[6]) {
        close();
        section = { name: row[0], declared: reais(row[6]), sum: new Decimal(0), line: i + 1 };
        columns = [];
        continue;
      }
      if (/^\d+(,\d+)?% \| /.test(row[0]!)) {
        columns = row;
        continue;
      }
      const cell = (names: string[]) => row[columns.findIndex((c) => names.includes(c))] || null;
      const [valueText, quantityText, priceText] = [cell(VALUE), cell(QUANTITY), cell(PRICE)];
      if (!section || !row[0] || !valueText) throw new Error("linha desconhecida");
      const value = reais(valueText);
      section.sum = section.sum.plus(value);
      if (receivable) {
        receivable = receivable.plus(value);
        continue;
      }
      const quantity = quantityText === null ? null : count(quantityText);
      const price = priceText === null ? null : reais(priceText);
      // O preço vem arredondado em centavos: a folga cresce com a quantidade.
      if (quantity && price && quantity.times(price).minus(value).abs().gt(quantity.times("0.005").plus("0.01"))) throw new Error("não fecha");
      add(`${row[0]} · ${section.name}`, quantity, price, value);
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("o ")) throw e;
      throw new Error(`linha ${i + 1} fora do formato ou não fecha`, { cause: e });
    }
  }
  close();
  if (receivable && !receivable.isZero()) add("Proventos a receber", null, null, receivable);
  if (!holdings.reduce((s, h) => s.plus(h.value.amount), new Decimal(0)).equals(total)) {
    throw new Error("a soma dos ativos não fecha com o total investido");
  }
  add("Caixa", null, null, cash);
  return { account: "XP", holdings };
}
