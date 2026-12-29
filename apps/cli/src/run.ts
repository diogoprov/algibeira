import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import {
  debtBalance,
  formatBRL,
  KIND_LABEL,
  KINDS,
  MONTH_ABBR,
  monthTotal,
  parseDebt,
  parseRules,
  today,
  totalsByKind,
} from "@finapp/core";
import {
  defaultDbPath,
  freezePlan,
  loadCategories,
  loadGrid,
  openStore,
  saveDebt,
  saveRules,
  setAccountReturns,
  setAssetValue,
  setManualCell,
  upgradeBackup,
} from "@finapp/store";

// Lê a versão do package.json da CLI, para `fin --version` nunca divergir dele.
const require = createRequire(import.meta.url);
const { version } = require("../package.json") as { version: string };

type Out = (line: string) => void;

const USAGE = `uso:
  fin --version
  fin definir <categoria> <AAAA-MM> <valor> [--confirmar] [--db caminho]
      Grava um valor manual, que nenhuma importação sobrescreve. Sem --confirmar, só a prévia.
  fin rendimento <conta> <AAAA-MM>=<percentual> ... [--confirmar] [--db caminho]
      Grava a rentabilidade mensal informada pela instituição, ex.: fin rendimento XP 2026-02=-1,25
  fin divida <arquivo.json> [--confirmar] [--db caminho]
      Grava o contrato, os pagamentos e as cotações de uma dívida, no lugar da versão anterior.
  fin bem <nome> <AAAA-MM-DD> <valor> [--confirmar] [--db caminho]
      Grava quanto vale um bem em uma data, ex.: fin bem Carro 2026-12-28 120.000,00
  fin planejar <regras.json> [--confirmar] [--db caminho]
      Grava os valores mensais esperados da tela Planejar, no lugar dos anteriores.
  fin grade <ano> [--db caminho]
  fin congelar-orcado <ano> [--confirmar] [--db caminho]
      Copia a projeção do ano como orçado, uma única vez. Sem --confirmar, só mostra a prévia.`;

const STATUS_LABEL = { projected: "projetado", realized: "realizado" } as const;
const MONTH_LABEL = MONTH_ABBR.map((m) => m.toLowerCase());

// Banco fora do repositório: --db, senão o padrão do store.
function dbPath(flag: string | undefined): string {
  return flag ?? defaultDbPath();
}

// Caminho errado é erro: abrir criaria um banco vazio.
function openExisting(flag: string | undefined) {
  const path = dbPath(flag);
  if (!existsSync(path)) throw new Error(`banco não encontrado: ${path}`);
  try {
    upgradeBackup(path);
  } catch (e) {
    throw new Error(`não consegui copiar o banco antes de atualizar o formato dele, e nada foi alterado: ${(e as Error).message}`, { cause: e });
  }
  return openStore(path);
}

function definir(args: string[], out: Out): number {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { db: { type: "string" }, confirmar: { type: "boolean" } },
  });
  const [category, month, amount] = positionals;
  if (category === undefined || month === undefined || amount === undefined) {
    throw new Error('uso: fin definir "Energia" 2026-10 1.234,56');
  }
  const db = openExisting(values.db);
  const { previous, cell } = setManualCell(db, { category, month, amount }, values.confirmar === true);
  db.close();
  const before = previous ? `R$ ${formatBRL(previous.amount.amount)} (${previous.provenance})` : "vazio";
  out(`${cell.categoryId} ${month}: ${before} → R$ ${formatBRL(cell.amount.amount)} (manual, ${STATUS_LABEL[cell.status]})`);
  out(values.confirmar ? "Gravado." : "Prévia: nada foi gravado. Rode de novo com --confirmar para gravar.");
  return 0;
}

// O mês vem colado ao percentual para o sinal de menos não ser lido como opção.
function rendimento(args: string[], out: Out): number {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { db: { type: "string" }, confirmar: { type: "boolean" } },
  });
  const [account, ...pairs] = positionals;
  if (account === undefined || pairs.length === 0) throw new Error("uso: fin rendimento XP 2026-02=-1,25");
  const entries = pairs.map((p) => ({ month: p.split("=")[0]!, percent: p.split("=")[1] ?? "" }));
  const db = openExisting(values.db);
  const rows = setAccountReturns(db, account, entries, values.confirmar === true);
  db.close();
  for (const r of rows) out(`${account} ${r.month}: ${r.percent.replace(".", ",")}%`);
  out(values.confirmar ? "Gravado." : "Prévia: nada foi gravado. Rode de novo com --confirmar para gravar.");
  return 0;
}

function divida(args: string[], out: Out): number {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { db: { type: "string" }, confirmar: { type: "boolean" } },
  });
  if (positionals[0] === undefined) throw new Error("informe o arquivo");
  const debt = parseDebt(readFileSync(positionals[0], "utf8"));
  const { open, nominal, payoff } = debtBalance(debt, today());
  out(`${debt.name}: ${open.length} de ${debt.installments.length} parcelas em aberto, R$ ${formatBRL(nominal)}; quitar hoje: R$ ${formatBRL(payoff)}`);
  if (values.confirmar) {
    const db = openExisting(values.db);
    saveDebt(db, debt);
    db.close();
  }
  out(values.confirmar ? "Gravado." : "Prévia: nada foi gravado. Rode de novo com --confirmar para gravar.");
  return 0;
}

function bem(args: string[], out: Out): number {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { db: { type: "string" }, confirmar: { type: "boolean" } },
  });
  const [name, asOf, amount] = positionals;
  if (name === undefined || asOf === undefined || amount === undefined) throw new Error("uso: fin bem Carro 2026-12-28 120.000,00");
  const db = openExisting(values.db);
  const v = setAssetValue(db, name, asOf, amount, values.confirmar === true);
  db.close();
  out(`${v.name} em ${v.asOf}: R$ ${formatBRL(v.amount)}`);
  out(values.confirmar ? "Gravado." : "Prévia: nada foi gravado. Rode de novo com --confirmar para gravar.");
  return 0;
}

function planejar(args: string[], out: Out): number {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { db: { type: "string" }, confirmar: { type: "boolean" } },
  });
  if (positionals[0] === undefined) throw new Error("informe o arquivo");
  const text = readFileSync(positionals[0], "utf8");
  // As categorias criadas pelo usuário estão no banco; sem banco, a prévia só conhece as do app.
  const known = existsSync(dbPath(values.db)) ? openExisting(values.db) : null;
  const ids = known && new Set(loadCategories(known).map((c) => c.id));
  known?.close();
  const rules = parseRules(text, ids ? (id) => ids.has(id) : undefined);
  for (const r of rules) out(`${r.categoryId} ${r.from} a ${r.to}: R$ ${formatBRL(r.amount)}${r.variable ? " (variável)" : ""}${r.adjusts ? " (corrigido pela inflação)" : ""}`);
  if (values.confirmar) {
    const db = openExisting(values.db);
    saveRules(db, rules);
    db.close();
  }
  out(values.confirmar ? "Gravado." : "Prévia: nada foi gravado. Rode de novo com --confirmar para gravar.");
  return 0;
}

// Orçado congelado: a projeção do ano vira a base de "orçado × realizado" (uma vez por ano).
function congelarOrcado(args: string[], out: Out): number {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { db: { type: "string" }, confirmar: { type: "boolean" } },
  });
  const year = Number(positionals[0]);
  if (!Number.isInteger(year)) throw new Error("informe o ano, ex.: fin congelar-orcado 2027");
  const db = openExisting(values.db);
  const r = freezePlan(db, year, values.confirmar === true);
  db.close();
  if (r.status === "exists") {
    const when = new Date(r.frozenAt).toLocaleString("pt-BR");
    out(`Orçado de ${year} já congelado em ${when}, ${r.n} valores. Nada a fazer.`);
    return 0;
  }
  if (r.cells.length === 0) {
    out(`Nenhum valor projetado em ${year}: nada a congelar.`);
    return 0;
  }
  out(`Orçado de ${year}: ${r.cells.length} valores projetados`);
  for (const { kind, n, sum: total } of totalsByKind(r.cells)) {
    out(`  ${KIND_LABEL[kind]}: ${n} valores, soma R$ ${formatBRL(total.amount)}`);
  }
  out(r.status === "frozen" ? "Congelado." : "Prévia: nada foi gravado. Rode de novo com --confirmar para congelar.");
  return 0;
}

function grade(args: string[], out: Out): number {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { db: { type: "string" } } });
  const year = Number(positionals[0]);
  if (!Number.isInteger(year)) throw new Error("informe o ano, ex.: fin grade 2026");
  const db = openExisting(values.db);
  const cells = loadGrid(db).filter((c) => c.year === year);
  const categories = loadCategories(db);
  db.close();

  const pad = (s: string, n: number) => s.padStart(n);
  out(`${"".padEnd(44)}${MONTH_LABEL.map((m) => pad(m, 12)).join("")}`);
  for (const kind of KINDS) {
    const cats = categories.filter((c) => c.kind === kind && cells.some((x) => x.categoryId === c.id));
    if (cats.length === 0) continue;
    out(`\n${KIND_LABEL[kind]}`);
    for (const c of cats) {
      const row = MONTH_LABEL.map((_, i) => {
        const v = cells.find((x) => x.categoryId === c.id && x.month === i + 1);
        // — = vazio (NA), diferente de 0,00; * = projetado
        return pad(v ? formatBRL(v.amount.amount) + (v.status === "projected" ? "*" : " ") : "—", 12);
      });
      out(`  ${`${c.group} › ${c.name}`.slice(0, 42).padEnd(42)}${row.join("")}`);
    }
    const totals = MONTH_LABEL.map((_, i) => {
      const t = monthTotal(cells, year, i + 1, kind);
      return pad(t.n === 0 ? "—" : formatBRL(t.total.amount), 12);
    });
    out(`  ${"TOTAL".padEnd(42)}${totals.join("")}`);
  }
  out("\n— vazio (sem dado) · * projetado");
  return 0;
}

// Retorna o código de saída; a escrita vai por callbacks para o teste não depender de stdout.
export async function run(args: readonly string[], out: Out, err: Out): Promise<number> {
  const [command, ...rest] = args;
  try {
    if (command === "--version" || command === "-v") {
      out(version);
      return 0;
    }
    if (command === undefined || command === "--help" || command === "-h") {
      out(USAGE);
      return 0;
    }
    if (command === "definir") return definir(rest, out);
    if (command === "rendimento") return rendimento(rest, out);
    if (command === "divida") return divida(rest, out);
    if (command === "bem") return bem(rest, out);
    if (command === "planejar") return planejar(rest, out);
    if (command === "grade") return grade(rest, out);
    if (command === "congelar-orcado") return congelarOrcado(rest, out);
    err(`comando desconhecido: ${command}`);
    return 1;
  } catch (e) {
    err(`erro: ${(e as Error).message}`);
    return 1;
  }
}
