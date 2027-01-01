import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { Decimal } from "decimal.js";
import { type BudgetCell, type Currency, FILE_ACCOUNTS, isFunpresp, isGlobalXp, money, parseFunpresp, parseGlobalXp, parseXpPosition, type Position, sum, today, XP_POSITION_SHEET } from "@finapp/core";
import { readPdfLines, readXlsxSheets } from "./readers.js";
import { loadCategories } from "./categories.js";

export interface PositionFile {
  fileHash: string;
  position: Position;
}

// Tipo pelo conteúdo. null = não é posição de investimento.
export async function parsePositionFile(bytes: Buffer): Promise<PositionFile | null> {
  const fileHash = createHash("sha256").update(bytes).digest("hex");
  if (bytes.subarray(0, 2).toString("latin1") === "PK") {
    const grid = (await readXlsxSheets(bytes)).get(XP_POSITION_SHEET);
    return grid ? { fileHash, position: parseXpPosition(grid) } : null;
  }
  if (!bytes.includes("%PDF-")) return null;
  const rows = await readPdfLines(bytes);
  const parse = isFunpresp(rows) ? parseFunpresp : isGlobalXp(rows) ? parseGlobalXp : null;
  return parse && { fileHash, position: parse(rows) };
}

// O arquivo é o retrato oficial dos meses que traz: substitui a posição gravada desses meses.
export function importPosition(db: DatabaseSync, file: PositionFile, commit: boolean) {
  const { account, holdings, sponsors = [] } = file.position;
  const known = db.prepare("SELECT id FROM import_batch WHERE file_hash = ?").get(file.fileHash) as { id: number } | undefined;
  // Arquivo importado antes de o app guardar a parte do governo: só ela entra, o saldo fica como está.
  const onlySponsors = known !== undefined && sponsors.length > 0 && !db.prepare("SELECT 1 FROM sponsor_part LIMIT 1").get();
  if (known && !onlySponsors) return { status: "duplicate" as const };
  const months = [...new Set(holdings.map((h) => h.month))].sort();
  const value = (list: { month: string; amount: Decimal }[], month: string) =>
    list.filter((x) => x.month === month).reduce((s, x) => s.plus(x.amount), new Decimal(0));
  const stored = (db.prepare("SELECT month, value FROM holding WHERE account = ?").all(account) as { month: string; value: string }[])
    .map((r) => ({ month: r.month, amount: new Decimal(r.value) }));
  const incoming = holdings.map((h) => ({ month: h.month, amount: h.value.amount }));
  const unchanged = months.filter((m) => stored.some((s) => s.month === m) && value(stored, m).equals(value(incoming, m))).length;
  const last = months.at(-1)!;
  const result = {
    account, from: months[0]!, to: last, changed: onlySponsors ? 0 : months.length - unchanged, unchanged: onlySponsors ? months.length : unchanged, onlySponsors,
    asOf: holdings.find((h) => h.month === last)!.asOf, balance: value(incoming, last).toString(), currency: holdings[0]!.value.currency,
  };
  if (!commit) return { status: "preview" as const, ...result };

  db.exec("BEGIN");
  try {
    const { id } = known ?? (db
      .prepare(
        `INSERT INTO import_batch (source, file_hash, imported_at, parsed_count, inserted_count, conflict_count)
         VALUES (?, ?, ?, ?, ?, 0) RETURNING id`,
      )
      .get(`posição ${account}`, file.fileHash, new Date().toISOString(), holdings.length, result.changed) as { id: number });
    const written = onlySponsors ? [] : holdings;
    const clear = db.prepare("DELETE FROM holding WHERE account = ? AND month = ?");
    for (const m of onlySponsors ? [] : months) clear.run(account, m);
    const insert = db.prepare("INSERT INTO holding (account, month, as_of, name, quantity, price, value, currency, import_batch_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
    for (const h of written) insert.run(account, h.month, h.asOf, h.name, h.quantity?.toString() ?? null, h.price?.toString() ?? null, h.value.amount.toString(), h.value.currency, id);
    const part = db.prepare("INSERT OR REPLACE INTO sponsor_part (month, amount, import_batch_id) VALUES (?, ?, ?)");
    for (const s of sponsors) part.run(s.month, s.amount.toFixed(2), id);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return { status: "imported" as const, ...result };
}

interface HoldingRow {
  account: string;
  month: string;
  asOf: string;
  name: string;
  quantity: string | null;
  price: string | null;
  value: string;
  currency: Currency;
  rate: string | null; // reais por unidade da moeda no fim do mês; null se não há taxa gravada
}

function loadHoldings(db: DatabaseSync): HoldingRow[] {
  return db
    .prepare(
      `SELECT h.account, h.month, h.as_of AS asOf, h.name, h.quantity, h.price, h.value, h.currency,
         CASE h.currency WHEN 'BRL' THEN '1' ELSE r.value END AS rate
       FROM holding h LEFT JOIN rate r ON r.month = h.month AND r.series = 'usd'
       ORDER BY h.account, h.month`,
    )
    .all() as unknown as HoldingRow[];
}

// Ativos de uma conta num mês (mesma moeda e taxa), em reais. null sem a taxa.
function inBRL(list: HoldingRow[]) {
  const [{ currency, rate }] = list as [HoldingRow];
  const total = sum(list.map((r) => money(r.value, currency)), currency).amount;
  return rate === null ? null : money(total.times(rate).toDecimalPlaces(2), "BRL");
}

export interface AccountPosition {
  account: string;
  asOf: string;
  currency: Currency;
  total: string;
  brl: string | null; // null se faltar o dólar do mês
  assets: { name: string; quantity: string | null; price: string | null; value: string; percent: string }[];
}

// Última posição importada de cada conta, do maior ativo para o menor.
export function loadPositions(db: DatabaseSync): AccountPosition[] {
  const rows = loadHoldings(db);
  return [...new Set(rows.map((r) => r.account))].map((account) => {
    const own = rows.filter((r) => r.account === account);
    const last = own.filter((r) => r.month === own.at(-1)!.month);
    const total = last.reduce((s, r) => s.plus(r.value), new Decimal(0));
    return {
      account, asOf: last[0]!.asOf, currency: last[0]!.currency, total: total.toString(), brl: inBRL(last)?.amount.toString() ?? null,
      assets: [...last].sort((a, b) => new Decimal(b.value).cmp(a.value)).map(({ name, quantity, price, value }) => ({
        name, quantity, price, value, percent: total.isZero() ? "0.0" : new Decimal(value).div(total).times(100).toFixed(1),
      })),
    };
  });
}

// Saldo do mês pela posição importada: vence o valor que veio de planilha, nunca o digitado pelo
// usuário. A célula original fica no banco. Posição em dólar entra em reais pelo dólar do fim do mês;
// sem essa taxa gravada, não entra.
export function withPositions(db: DatabaseSync, cells: BudgetCell[]): BudgetCell[] {
  const rows = loadHoldings(db).filter((r) => r.rate !== null);
  const groups = new Map<string, typeof rows>();
  for (const r of rows) groups.set(`${r.account}|${r.month}`, [...(groups.get(`${r.account}|${r.month}`) ?? []), r]);
  const balances = [...groups.values()].map((list): BudgetCell => ({
    year: Number(list[0]!.month.slice(0, 4)),
    month: Number(list[0]!.month.slice(5)),
    categoryId: `investBalance/Investimentos/${list[0]!.account}`,
    amount: inBRL(list)!,
    provenance: "import",
    status: "realized",
  }));
  const same = (a: BudgetCell, b: BudgetCell) => a.year === b.year && a.month === b.month && a.categoryId === b.categoryId;
  const used = balances.filter((b) => !cells.some((c) => same(c, b) && c.provenance === "manual"));
  return [...cells.filter((c) => !used.some((b) => same(c, b))), ...used];
}

export interface AccountReturn {
  account: string;
  from: string;
  to: string;
  percent: string;
  cdi: string | null; // null se faltar CDI de algum trecho do período
  ofCdi: string | null; // rentabilidade em % do CDI
  goal: string | null; // meta do ano: juro real acima do IPCA, em % ao ano
  locked: boolean; // não dá para resgatar agora
  byShare: boolean; // medida pela cota, e não informada pela instituição
  months: { month: string; percent: string }[]; // acumulado no ano até o fim de cada mês
}

// Grava a rentabilidade mensal que a instituição informa ("-1,25"). Só mês fechado: o parcial mudaria.
export function setAccountReturns(db: DatabaseSync, account: string, entries: { month: string; percent: string }[], commit: boolean, now = new Date()) {
  if (!FILE_ACCOUNTS.includes(account) && !loadCategories(db).some((c) => c.kind === "investBalance" && c.name === account)) throw new Error(`conta de investimento desconhecida: ${account}`);
  const current = today(now).slice(0, 7);
  const rows = entries.map(({ month, percent }) => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("mês fora do formato AAAA-MM");
    if (month >= current) throw new Error(`${month} ainda não fechou`);
    if (!/^-?\d{1,3},\d{1,2}$/.test(percent)) throw new Error("percentual fora do formato -1,25");
    return { month, percent: percent.replace(",", ".") };
  });
  if (commit) {
    const upsert = db.prepare("INSERT INTO account_return (account, month, percent) VALUES (?, ?, ?) ON CONFLICT (account, month) DO UPDATE SET percent = excluded.percent");
    db.exec("BEGIN");
    try {
      for (const r of rows) upsert.run(account, r.month, r.percent);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  return rows;
}

const compound = (percents: string[]) => percents.reduce((f, p) => f.times(new Decimal(p).div(100).plus(1)), new Decimal(1)).minus(1).times(100);
const ratio = (gain: Decimal, cdi: Decimal | null) => (cdi && !cdi.isZero() ? gain.div(cdi).times(100).toFixed(0) : null);

// Rentabilidade informada mês a mês, acumulada de janeiro até o primeiro mês sem dado, contra o CDI
// dos mesmos meses. Sem janeiro, não há resultado do ano.
type Measured = Omit<AccountReturn, "goal" | "locked" | "byShare">;
function informedReturns(db: DatabaseSync, year: number): Measured[] {
  const rows = db.prepare("SELECT account, month, percent FROM account_return WHERE month LIKE ? ORDER BY account, month")
    .all(`${year}-%`) as { account: string; month: string; percent: string }[];
  const rates = db.prepare("SELECT month, value FROM rate WHERE series = 'cdi'").all() as { month: string; value: string }[];
  return [...new Set(rows.map((r) => r.account))].flatMap((account) => {
    const own = rows.filter((r) => r.account === account).filter((r, i) => Number(r.month.slice(5)) === i + 1);
    if (own.length === 0) return [];
    const gain = compound(own.map((r) => r.percent));
    const cdiMonths = own.flatMap((r) => rates.find((x) => x.month === r.month)?.value ?? []);
    const cdi = cdiMonths.length === own.length ? compound(cdiMonths) : null;
    const last = own.at(-1)!.month;
    const lastDay = new Date(Date.UTC(year, own.length, 0)).getUTCDate();
    return [{ account, from: `${year}-01-01`, to: `${last}-${lastDay}`, percent: gain.toFixed(2), cdi: cdi?.toFixed(2) ?? null, ofCdi: ratio(gain, cdi),
      months: own.map((r, i) => ({ month: r.month, percent: compound(own.slice(0, i + 1).map((x) => x.percent)).toFixed(2) })) }];
  });
}

// Rentabilidade no ano: a informada pela instituição ou, sem ela, a variação da cota.
// A cota não depende dos depósitos, mas só serve para conta com um
// único ativo. Começa na cota do fim do ano anterior ou, sem ela, na primeira do ano.
export function loadReturns(db: DatabaseSync, year: number): AccountReturn[] {
  const rows = db.prepare("SELECT account, name, month, as_of AS asOf, price FROM holding WHERE currency = 'BRL' AND month >= ? AND month <= ? ORDER BY account, month")
    .all(`${year - 1}-12`, `${year}-12`) as { account: string; name: string; month: string; asOf: string; price: string | null }[];
  const days = db.prepare("SELECT day, value FROM cdi_day ORDER BY day").all() as { day: string; value: string }[];
  const informed = informedReturns(db, year);
  const accounts = [...new Set(rows.map((r) => r.account))].filter((a) => !informed.some((i) => i.account === a));
  const byShare = accounts.flatMap((account) => {
    const own = rows.filter((r) => r.account === account);
    const [first, last] = [own[0]!, own.at(-1)!];
    if (own.length < 2 || last.month < `${year}-01` || new Set(own.map((r) => r.name)).size > 1 || first.price === null || last.price === null) return [];
    const gain = new Decimal(last.price).div(first.price).minus(1).times(100);
    const covered = days.length > 0 && days[0]!.day <= first.asOf && days.at(-1)!.day >= last.asOf;
    // A taxa de um dia rende até o dia útil seguinte: entra a do primeiro dia, não a do último.
    const cdi = covered
      ? compound(days.filter((d) => d.day >= first.asOf && d.day < last.asOf).map((d) => d.value))
      : null;
    return [{
      account, from: first.asOf, to: last.asOf, percent: gain.toFixed(2),
      cdi: cdi?.toFixed(2) ?? null, ofCdi: ratio(gain, cdi),
      // Sem a cota de dezembro anterior, o acumulado não começaria em janeiro como o das outras séries.
      months: first.month === `${year - 1}-12`
        ? own.slice(1).flatMap((r) => (r.price === null ? [] : { month: r.month, percent: new Decimal(r.price).div(first.price!).minus(1).times(100).toFixed(2) }))
        : [],
    }];
  });
  const rules = loadCategories(db).filter((c) => c.kind === "investBalance");
  const withRules = (r: Measured, isShare: boolean): AccountReturn => {
    const own = rules.find((c) => c.name === r.account);
    return { ...r, goal: own?.goals?.[year] ?? null, locked: own?.locked === true, byShare: isShare };
  };
  return [...byShare.map((r) => withRules(r, true)), ...informed.map((r) => withRules(r, false))];
}
