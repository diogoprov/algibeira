import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { CASES, cellKey, comparableServices, DebtError, type Decision, DECISIONS, isTypedAmount, kindOf, type NewDebt, newDebt, type PayoffQuote, type ProtectionPlan, type RetirementPlan, reviewSpending, similarServices, spreadTotal, type TaxReturn, type TaxUse, today, type Transaction, type TransactionPart, withPayment, withQuote } from "@finapp/core";
import {
  accountBalances,
  checkedMonths,
  clearManualCell,
  closingList,
  addAccount,
  addCategory,
  addInstitution,
  CategoryError,
  deleteAssetValue,
  deleteDebt,
  deleteRule,
  importInvoice,
  importPosition,
  importStatement,
  listInbox,
  listInstitutions,
  loadCategories,
  loadGrid,
  loadOwnCells,
  loadHappened,
  loadPlan,
  loadAssetValues,
  loadDebts,
  loadPositions,
  firstYear,
  loadTaxReturn, saveTaxReturn, TaxReturnError, loadProtection, ProtectionError, saveProtection, type Allocation, AllocationError, GoalError, loadAllocation, saveAllocation, LiquidityError, type LiquidityTerm, loadLiquidity, saveLiquidity, loadReserve, type ReserveSource, ReserveError, saveReserve, loadRetirement, RetirementError, saveRetirement, loadGoals, loadInflation, saveGoals, type SpendingGoal,
  loadRules,
  loadUpcoming,
  openInvoices,
  saveDueDay,
  saveTypedBalance,
  UpcomingError,
  followFii, FiiError, loadFiis, refreshFiis, followStock, StockError, loadStocks, refreshStocks, loadPayers, loadUsStocks, refreshUsStocks, setCik, setPayer,
  loadRates,
  loadReconciliation,
  loadReturns,
  loadTransactions,
  parseInvoiceFile,
  parsePositionFile,
  parseStatementFile,
  readInbox,
  refreshRates,
  RuleError,
  saveDebt,
  saveRule,
  setAssetValue,
  setLineDecision,
  setManualCell,
  setMonthChecked,
  setTransactionCategory,
  setTransactionParts,
  deleteTag,
  addAttachment, attachmentPath, loadNotes, MAX_ATTACHMENT, type NoteTarget, removeAttachment, removeLooseNote, setNoteText,
  lineTags,
  accountValues,
  loadSpreads,
  loadTags,
  type Mark,
  saveTag,
  setLineTag,
  setSpread,
  setTransactionTags,
  TransactionError,
  importPay,
  loadImportedPayers,
  parsePaySlip,
  shortPath,
  type StoredRule,
  UnconfirmedError,
  updateAccount,
  updateCategory,
  loadTheme,
  saveTheme,
  type Theme,
  THEMES,
} from "@finapp/store";
import { askLocalModel, LocalModelError } from "./localModel.js";

// Fixo no código, não configurável: os dados nunca podem ficar acessíveis pela rede.
export const HOST = "127.0.0.1";

// Recusa Host diferente de localhost para bloquear DNS rebinding:
// um site malicioso aberto no navegador não consegue falar com o servidor.
function hostAllowed(req: IncomingMessage): boolean {
  const host = (req.headers.host ?? "").replace(/:\d+$/, "");
  return host === "127.0.0.1" || host === "localhost";
}

// Pedido que muda dados (POST) só vale vindo do próprio app. Um site qualquer aberto no navegador
// consegue disparar um POST "simples" para 127.0.0.1 (CSRF), mas não com cabeçalho próprio: isso
// exige permissão CORS, que este servidor nunca dá. Origin, quando vem, tem de ser local.
export const APP_HEADER = "x-finapp";
function writeAllowed(req: IncomingMessage): boolean {
  if (req.headers[APP_HEADER] !== "1") return false;
  const origin = req.headers.origin;
  return origin === undefined || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
}

// Arquivo de importação: limite generoso para .xlsx e PDF, mas finito.
const MAX_UPLOAD = 25 * 1024 * 1024;

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) return null;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

function send(res: ServerResponse, status: number, body: unknown): void {
  // Sem cabeçalho Access-Control-Allow-Origin: nada de CORS aberto.
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

const partJson = (p: TransactionPart) => ({ categoryId: p.categoryId, amount: p.amount.amount.toString() });

// Uma compra ou uma linha do extrato, nunca as duas.
function noteTarget(txnId: unknown, lineId: unknown): NoteTarget | null {
  if (Number.isInteger(txnId) && lineId === undefined) return { txnId: txnId as number };
  return Number.isInteger(lineId) && txnId === undefined ? { lineId: lineId as number } : null;
}

const isMark = (m: unknown): m is Mark => {
  const { id, tagId } = (m ?? {}) as { id?: unknown; tagId?: unknown };
  return Number.isInteger(id) && (tagId === null || Number.isInteger(tagId));
};
function transactionAnswer(res: ServerResponse, action: () => unknown): void {
  try {
    return send(res, 200, action());
  } catch (e) {
    if (e instanceof TransactionError) return send(res, 400, { error: e.message });
    throw e;
  }
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

// Telas prontas (apps/web/dist): só a página inicial e arquivos diretos de assets/, sem subpastas.
const CONTENT_TYPE: Record<string, string> = { html: "text/html", js: "text/javascript", css: "text/css" };
async function sendPage(res: ServerResponse, webDir: string, url: string): Promise<void> {
  const path = url === "/" ? "index.html" : /^\/assets\/\w[\w-]*\.(js|css)$/.test(url) ? url.slice(1) : null;
  const body = path && (await readFile(join(webDir, path)).catch(() => null));
  if (!path || !body) return send(res, 404, { error: "não encontrado" });
  res.writeHead(200, { "content-type": `${CONTENT_TYPE[path.split(".").at(-1)!]}; charset=utf-8`, "cache-control": "no-cache" });
  res.end(body);
}

// Onde a cópia de segurança de hoje falhou.
export type BackupPlace = "local" | "icloud" | "onedrive" | "attachments";

// Pasta dos anexos. `open` mostra o arquivo no programa do sistema; `added` avisa que há arquivo novo para levar à nuvem.
export interface Attachments {
  dir: string;
  open: (path: string) => Promise<void>;
  added?: () => void;
}

// webDir: pasta das telas. Os dados respondem com ou sem /api na frente (o Vite tira o prefixo).
// inbox: pasta de entrada. failedBackups: main.ts preenche, e a da nuvem pode chegar com o servidor já aberto. ask: pergunta ao modelo local; os testes trocam.
export function createApp(db: DatabaseSync, webDir?: string, ask = askLocalModel, inbox?: string, failedBackups: readonly BackupPlace[] = [], attachments?: Attachments): Server {
  return createServer(async (req, res) => {
    // Outra página não pode abrir o app dentro dela e levar o usuário a clicar sem ver onde.
    res.setHeader("content-security-policy", "frame-ancestors 'none'");
    if (!hostAllowed(req)) return send(res, 403, { error: "host não permitido" });
    if (req.method !== "GET" && !writeAllowed(req)) return send(res, 403, { error: "origem não permitida" });

    try {
      if (req.method === "GET" && webDir && /^\/($|assets\/)/.test(req.url ?? "")) return await sendPage(res, webDir, req.url!);
      req.url = req.url?.replace(/^\/api(?=\/)/, "");
      if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: true });
      if (req.method === "GET" && req.url === "/institutions") {
        return send(res, 200, listInstitutions(db));
      }
      if (req.method === "POST" && req.url === "/institutions") {
        const body = (await readJson(req)) as { name?: unknown; kind?: unknown };
        if (typeof body.name !== "string" || typeof body.kind !== "string") {
          return send(res, 400, { error: "name e kind são obrigatórios" });
        }
        return send(res, 201, addInstitution(db, body.name, body.kind));
      }
      if (req.method === "GET" && req.url === "/backup") return send(res, 200, { failed: failedBackups });
      // Pasta de entrada: a lista e o arquivo, que a tela trata como se tivesse sido solto nela.
      if (req.method === "GET" && inbox && req.url === "/inbox") return send(res, 200, { path: shortPath(inbox), files: await listInbox(db, inbox) });
      if (req.method === "GET" && inbox && req.url?.startsWith("/inbox/file?")) {
        const bytes = await readInbox(db, inbox, new URL(req.url, "http://127.0.0.1").searchParams.get("nome") ?? "");
        if (bytes === null) return send(res, 404, { error: "O arquivo não está mais na pasta de entrada." });
        res.writeHead(200, { "content-type": "application/octet-stream", "x-content-type-options": "nosniff" });
        return void res.end(bytes);
      }
      if (req.method === "POST" && /^\/import\/invoice\?/.test(req.url ?? "")) {
        return await importInvoiceRoute(db, req, res);
      }
      if (req.method === "POST" && /^\/import\/statement(\?.*)?$/.test(req.url ?? "")) {
        return await importStatementRoute(db, req, res);
      }
      if (req.method === "GET" && req.url === "/statements") {
        const { lines, open } = loadReconciliation(db);
        const tags = lineTags(db);
        return send(res, 200, {
          lines: lines.map(({ amount, matchedCategoryId, ...l }) => ({ ...l, categoryId: matchedCategoryId, amount: amount.amount.toString(), tagId: tags.get(l.id) ?? null })),
          open: open.map((o) => ({ ...o, amount: o.amount.amount.toString(), missing: o.missing.amount.toString() })),
        });
      }
      const decide = req.method === "POST" ? /^\/statements\/(\d+)\/decision$/.exec(req.url ?? "") : null;
      if (decide) {
        const { decision, categoryId } = (await readJson(req)) as { decision?: unknown; categoryId?: unknown };
        if (decision !== null && !DECISIONS.includes(decision as Decision)) return send(res, 400, { error: "decisão inválida" });
        setLineDecision(db, Number(decide[1]), decision as Decision | null, typeof categoryId === "string" ? categoryId : null);
        return send(res, 200, { ok: true });
      }
      if (req.method === "GET" && req.url === "/transactions") {
        return send(
          res,
          200,
          loadTransactions(db).map((t) => ({ ...t, amount: t.amount.amount.toString(), currency: t.amount.currency, parts: t.parts.map(partJson) })),
        );
      }
      if (req.method === "GET" && req.url === "/categories") return send(res, 200, loadCategories(db));
      // Cria (id null) ou edita uma categoria; devolve a lista nova.
      if (req.method === "POST" && req.url === "/categories") {
        const b = (await readJson(req)) as Record<string, unknown>;
        if (typeof b.group !== "string" || typeof b.name !== "string") return send(res, 400, { error: "nome e grupo são obrigatórios" });
        const { fixed, cuttable, tax } = b;
        if (typeof fixed !== "boolean" || typeof cuttable !== "boolean" || (tax !== null && typeof tax !== "string")) return send(res, 400, { error: "faltam as regras da categoria" });
        const rules = { fixed, cuttable, tax: tax as TaxUse | null }; // o uso no IR é conferido ao gravar
        try {
          if (typeof b.id === "string") updateCategory(db, b.id, { group: b.group, name: b.name, hidden: b.hidden === true, rules });
          else addCategory(db, { kind: String(b.kind), group: b.group, name: b.name, rules });
        } catch (e) {
          if (e instanceof CategoryError) return send(res, 400, { error: e.message });
          throw e;
        }
        return send(res, 200, loadCategories(db));
      }
      // Cria (id null) ou edita (nome, regras, esconder) uma conta de investimento; devolve a lista nova.
      if (req.method === "POST" && req.url === "/investments") {
        const b = (await readJson(req)) as Record<string, unknown>;
        if (typeof b.name !== "string") return send(res, 400, { error: "nome é obrigatório" });
        const { locked, goals } = b;
        if (typeof locked !== "boolean" || typeof goals !== "object" || goals === null || !Object.values(goals).every((g) => typeof g === "string")) return send(res, 400, { error: "faltam as regras da conta" });
        const rules = { locked, goals: goals as Record<string, string> };
        try {
          if (typeof b.id === "string") updateAccount(db, b.id, { name: b.name, hidden: b.hidden === true, rules });
          else addAccount(db, b.name, rules);
        } catch (e) {
          if (e instanceof CategoryError) return send(res, 400, { error: e.message });
          throw e;
        }
        return send(res, 200, loadCategories(db));
      }
      // Saldo digitado de uma conta num mês. Se já houver outro valor, só grava com replace: digitado vence sempre.
      if (req.method === "POST" && req.url === "/investments/balance") {
        const b = (await readJson(req)) as Record<string, unknown>;
        const [id, month, amount] = [String(b.id), String(b.month), String(b.amount).trim()];
        if (!loadCategories(db).some((c) => c.id === id && c.kind === "investBalance")) return send(res, 400, { error: "Escolha a conta." });
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > today().slice(0, 7)) return send(res, 400, { error: "Escolha um mês até o atual." });
        if (!isTypedAmount(amount)) return send(res, 400, { error: "Use um valor como 1.234,00." });
        const { cell } = setManualCell(db, { category: id, month, amount }, false);
        const before = loadGrid(db).find((c) => c.year === cell.year && c.month === cell.month && c.categoryId === id)?.amount;
        const current = before && !(before.currency === "BRL" && before.amount.eq(cell.amount.amount)) ? before.amount.toString() : null;
        if (current !== null && b.replace !== true) return send(res, 200, { saved: false, current });
        setManualCell(db, { category: id, month, amount }, true);
        return send(res, 200, { saved: true, current });
      }
      // Valor digitado numa célula da Planilha: só a parte da conta; faturas e extratos continuam somando.
      // null apaga o digitado. Mês fechado, troca de valor importado e apagar só gravam com confirmed.
      if (req.method === "POST" && req.url === "/budget/cell") {
        const b = (await readJson(req)) as Record<string, unknown>;
        const [category, month, amount] = [String(b.categoryId), String(b.month), b.amount === null ? null : String(b.amount).trim()];
        if (!loadCategories(db).some((c) => c.id === category)) return send(res, 400, { error: "Escolha a categoria." });
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return send(res, 400, { error: "Escolha o mês." });
        if (amount !== null && !isTypedAmount(amount)) return send(res, 400, { error: "Use um valor como 1.234,00." });
        const own = loadOwnCells(db).get(cellKey({ year: Number(month.slice(0, 4)), month: Number(month.slice(5)), categoryId: category }));
        if (amount === null && own?.provenance !== "manual") return send(res, 400, { error: "Só dá para apagar um valor digitado." });
        const closed = month < today().slice(0, 7);
        const replaces = own !== undefined && own.provenance !== "manual";
        if (b.confirmed !== true && (amount === null || closed || replaces)) {
          return send(res, 200, { saved: false, closed, replaces, before: own?.amount.amount.toString() ?? null });
        }
        if (amount === null) clearManualCell(db, category, month);
        else setManualCell(db, { category, month, amount }, true);
        return send(res, 200, { saved: true });
      }
      // Categoria de um ou mais lançamentos; null desfaz a escolha.
      if (req.method === "POST" && req.url === "/transactions/category") {
        const { ids, categoryId } = (await readJson(req)) as { ids?: unknown; categoryId?: unknown };
        if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id): id is number => Number.isInteger(id)) || (typeof categoryId !== "string" && categoryId !== null)) {
          return send(res, 400, { error: "ids e categoryId são obrigatórios" });
        }
        try {
          setTransactionCategory(db, ids, categoryId);
        } catch (e) {
          if (e instanceof TransactionError) return send(res, 400, { error: e.message });
          throw e;
        }
        return send(res, 200, { ok: true });
      }
      if (req.method === "POST" && req.url === "/transactions/parts") {
        const { id, parts } = (await readJson(req)) as { id?: unknown; parts?: unknown };
        const isPart = (p: { categoryId?: unknown; amount?: unknown } | null) => typeof p?.categoryId === "string" && typeof p.amount === "string";
        if (!Number.isInteger(id) || !Array.isArray(parts) || !parts.every(isPart)) return send(res, 400, { error: "id e parts são obrigatórios" });
        try {
          return send(res, 200, setTransactionParts(db, id as number, parts as { categoryId: string; amount: string }[]).map(partJson));
        } catch (e) {
          if (e instanceof TransactionError) return send(res, 400, { error: e.message });
          throw e;
        }
      }
      // Gastos diluídos: a lista, e diluir ou parar de diluir uma compra ou o valor de uma categoria num mês.
      if (req.method === "GET" && req.url === "/spreads") return send(res, 200, loadSpreads(db));
      if (req.method === "POST" && req.url === "/spreads") {
        const b = (await readJson(req)) as Record<string, unknown>;
        const target = Number.isInteger(b.txnId) ? { txnId: b.txnId as number }
          : typeof b.categoryId === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(String(b.month)) ? { categoryId: b.categoryId, month: String(b.month) } : null;
        if (target === null || !["yearly", "once", "none", null].includes(b.kind as string | null)) return send(res, 400, { error: "Escolha o gasto e como diluir." });
        return transactionAnswer(res, () => (setSpread(db, target, b.kind as "yearly" | "once" | "none" | null), { ok: true }));
      }
      // Marcadores: a lista com os totais, criar ou renomear, apagar, e pôr ou tirar de compras e de uma linha do extrato.
      if (req.method === "GET" && req.url === "/tags") return send(res, 200, loadTags(db));
      const tag = req.method === "DELETE" ? /^\/tags\/(\d+)$/.exec(req.url ?? "") : null;
      if (tag) return transactionAnswer(res, () => (deleteTag(db, Number(tag[1])), { ok: true }));
      if (req.method === "POST" && req.url === "/tags") {
        const { id, name } = (await readJson(req)) as { id?: unknown; name?: unknown };
        if ((id !== null && !Number.isInteger(id)) || typeof name !== "string") return send(res, 400, { error: "id e name são obrigatórios" });
        return transactionAnswer(res, () => saveTag(db, id as number | null, name));
      }
      if (req.method === "POST" && req.url === "/transactions/tag") {
        const { marks } = (await readJson(req)) as { marks?: unknown };
        if (!Array.isArray(marks) || marks.length === 0 || !marks.every(isMark)) return send(res, 400, { error: "marks é obrigatório" });
        return transactionAnswer(res, () => ({ others: setTransactionTags(db, marks) }));
      }
      if (req.method === "POST" && req.url === "/statements/tag") {
        const mark = await readJson(req);
        if (!isMark(mark)) return send(res, 400, { error: "id e tagId são obrigatórios" });
        return transactionAnswer(res, () => (setLineTag(db, mark), { ok: true }));
      }
      // Notas e anexos: toda mudança devolve a lista nova. Os endereços de anexo só existem com a pasta deles.
      if (req.method === "GET" && req.url === "/notes") return send(res, 200, loadNotes(db));
      if (req.method === "POST" && req.url === "/notes") {
        const b = (await readJson(req)) as Record<string, unknown>;
        const target = noteTarget(b.txnId, b.lineId);
        if (target === null || typeof b.text !== "string") return send(res, 400, { error: "a compra e o texto são obrigatórios" });
        return transactionAnswer(res, () => (setNoteText(db, target, b.text as string), loadNotes(db)));
      }
      if (attachments && req.url?.startsWith("/notes/")) {
        const { dir } = attachments;
        const [, kind, id, action] = /^\/notes\/(loose|files)\/(\d+)(\/open)?$/.exec(req.url) ?? [];
        if (req.method === "POST" && req.url.startsWith("/notes/files?")) {
          const q = new URL(req.url, "http://127.0.0.1").searchParams;
          const number = (key: string) => (q.has(key) ? Number(q.get(key)) : undefined);
          const target = noteTarget(number("txnId"), number("lineId"));
          const bytes = await readBody(req, MAX_ATTACHMENT);
          if (bytes === null) return send(res, 413, { error: "O anexo pode ter até 10 MB." });
          if (target === null) return send(res, 400, { error: "a compra é obrigatória" });
          return transactionAnswer(res, () => {
            addAttachment(db, dir, target, q.get("nome") ?? "", bytes);
            attachments.added?.();
            return loadNotes(db);
          });
        }
        if (req.method === "POST" && kind === "files" && action) {
          const path = attachmentPath(db, dir, Number(id));
          if (path === null) return send(res, 404, { error: `O arquivo não está em ${shortPath(dir)}. Veja se ele está na pasta removidos ou na cópia da nuvem.` });
          try {
            await attachments.open(path);
          } catch {
            return send(res, 500, { error: `Não consegui abrir o arquivo. Ele está em ${shortPath(path)}.` });
          }
          return send(res, 200, { ok: true });
        }
        if (req.method === "DELETE" && kind && !action) {
          return transactionAnswer(res, () => ((kind === "files" ? removeAttachment : removeLooseNote)(db, dir, Number(id)), loadNotes(db)));
        }
      }
      if (req.method === "GET" && req.url === "/accounts") {
        return send(res, 200, accountBalances(db).map((b) => ({ ...b, amount: b.amount.amount.toString() })));
      }
      if (req.method === "GET" && req.url === "/positions") return send(res, 200, loadPositions(db));
      if (req.method === "GET" && req.url === "/debts") return send(res, 200, loadDebts(db));
      // Cria uma dívida; muda (pagamento ou cotação) ou apaga uma existente. Devolve a lista nova.
      if (req.method === "POST" && req.url === "/debts") {
        const input = (await readJson(req)) as unknown as NewDebt;
        return debtAnswer(res, db, () => saveDebt(db, newDebt(randomUUID(), input, today())));
      }
      const debtId = /^\/debts\/([a-z0-9-]+)$/.exec(req.url ?? "")?.[1];
      if (debtId && (req.method === "POST" || req.method === "DELETE")) {
        const debt = loadDebts(db).find((d) => d.id === debtId);
        if (!debt) return send(res, 404, { error: "Esta dívida não existe mais. Abra a tela de novo." });
        if (req.method === "DELETE") return debtAnswer(res, db, () => deleteDebt(db, debtId));
        const b = (await readJson(req)) as { payment?: { number: number; paid: { date: string; amount: string } | null }; quote?: PayoffQuote };
        return debtAnswer(res, db, () => {
          if (b.payment) saveDebt(db, withPayment(debt, b.payment.number, b.payment.paid, today()));
          else if (b.quote) saveDebt(db, withQuote(debt, b.quote));
          else throw new DebtError("Nada para gravar.");
        });
      }
      const invoices = req.method === "GET" ? /^\/invoices\/open\?on=(\d{4}-\d{2}-\d{2})$/.exec(req.url ?? "") : null;
      if (invoices) return send(res, 200, openInvoices(db, invoices[1]!).map((i) => ({ ...i, amount: i.amount.amount.toFixed(2) })));
      // Próximos vencimentos: saldos de partida, faturas em aberto e o dia de cada categoria. A tela monta a lista.
      if (req.method === "GET" && req.url === "/upcoming") return send(res, 200, loadUpcoming(db, today()));
      if (req.method === "POST" && (req.url === "/upcoming/day" || req.url === "/upcoming/balance")) {
        const b = (await readJson(req)) as Record<string, unknown>;
        try {
          if (req.url === "/upcoming/day") saveDueDay(db, b);
          else saveTypedBalance(db, b, today());
        } catch (e) {
          if (e instanceof UpcomingError) return send(res, 400, { error: e.message });
          throw e;
        }
        return send(res, 200, loadUpcoming(db, today()));
      }
      const closing = req.method === "GET" ? /^\/closing\/(\d{4}-(?:0[1-9]|1[0-2]))$/.exec(req.url ?? "") : null;
      if (closing) return send(res, 200, closingList(db, closing[1]!));
      if (req.method === "GET" && req.url === "/rules") return send(res, 200, loadRules(db));
      // Um valor mensal esperado: cria (id null), troca ou remove; devolve a lista nova.
      if (req.method === "POST" && req.url === "/rules") {
        const { id, categoryId, from, to, amount, variable, adjusts } = (await readJson(req)) as unknown as Omit<StoredRule, "id"> & { id: unknown };
        try {
          saveRule(db, typeof id === "number" ? id : null, { categoryId, from, to, amount, variable, adjusts });
        } catch (e) {
          if (e instanceof RuleError) return send(res, 400, { error: e.message });
          throw e;
        }
        return send(res, 200, loadRules(db));
      }
      const rule = req.method === "DELETE" ? /^\/rules\/(\d+)$/.exec(req.url ?? "") : null;
      if (rule) {
        deleteRule(db, Number(rule[1]));
        return send(res, 200, loadRules(db));
      }
      if (req.method === "GET" && req.url === "/checked-months") return send(res, 200, checkedMonths(db));
      if (req.method === "POST" && req.url === "/checked-months") {
        const { month, checked } = (await readJson(req)) as { month?: unknown; checked?: unknown };
        if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || typeof checked !== "boolean") return send(res, 400, { error: "month (AAAA-MM) e checked são obrigatórios" });
        setMonthChecked(db, month, checked);
        return send(res, 200, checkedMonths(db));
      }
      if (req.method === "GET" && req.url === "/theme") return send(res, 200, { theme: loadTheme(db) });
      if (req.method === "POST" && req.url === "/theme") {
        const { theme } = (await readJson(req)) as { theme?: unknown };
        if (!THEMES.includes(theme as Theme)) return send(res, 400, { error: "Escolha automático, claro ou escuro." });
        saveTheme(db, theme as Theme);
        return send(res, 200, { theme });
      }
      if (req.method === "GET" && req.url === "/goals") return send(res, 200, loadGoals(db));
      // Metas de custos fixos: troca a lista inteira e a devolve.
      if (req.method === "POST" && req.url === "/goals") {
        const { goals } = (await readJson(req)) as { goals?: unknown };
        const list = Array.isArray(goals) ? goals.map((g: Partial<SpendingGoal> | null) => ({ target: String(g?.target), amount: String(g?.amount) })) : null;
        if (!list) return send(res, 400, { error: "Faltou a lista de metas." });
        try {
          saveGoals(db, list);
        } catch (e) {
          if (e instanceof GoalError) return send(res, 400, { error: e.message });
          throw e;
        }
        return send(res, 200, loadGoals(db));
      }
      if (req.method === "GET" && req.url === "/liquidity") return send(res, 200, loadLiquidity(db));
      // Prazo de cada investimento: troca a lista inteira e devolve o que ficou.
      if (req.method === "POST" && req.url === "/liquidity") {
        const { terms } = (await readJson(req)) as { terms?: unknown };
        if (!Array.isArray(terms)) return send(res, 400, { error: "Faltaram os prazos." });
        const text = (v: unknown) => (typeof v === "string" ? v : "");
        try {
          saveLiquidity(db, terms.map((t: Partial<LiquidityTerm> | null) => ({ account: text(t?.account), asset: text(t?.asset), term: text(t?.term) })));
        } catch (e) {
          if (e instanceof LiquidityError) return send(res, 400, { error: e.message });
          throw e;
        }
        return send(res, 200, loadLiquidity(db));
      }
      if (req.method === "GET" && req.url === "/reserve") return send(res, 200, loadReserve(db));
      // Reserva de emergência: troca a escolha inteira e devolve o que ficou.
      if (req.method === "POST" && req.url === "/reserve") {
        const { months, sources } = (await readJson(req)) as { months?: unknown; sources?: unknown };
        if (!Array.isArray(sources) || (months !== null && typeof months !== "number")) return send(res, 400, { error: "Faltou a meta ou o que conta como reserva." });
        try {
          saveReserve(db, {
            months,
            sources: sources.map((s: Partial<ReserveSource> | null) => ({ account: typeof s?.account === "string" ? s.account : "", asset: s?.asset === null ? null : typeof s?.asset === "string" ? s.asset : "" })),
          });
        } catch (e) {
          if (e instanceof ReserveError) return send(res, 400, { error: e.message });
          throw e;
        }
        return send(res, 200, loadReserve(db));
      }
      if (req.method === "GET" && req.url === "/retirement") return send(res, 200, loadRetirement(db));
      // Calculadora de retirada: troca tudo o que foi digitado e devolve o que ficou.
      if (req.method === "POST" && req.url === "/retirement") {
        const b = (await readJson(req)) as Record<string, unknown>;
        const text = (v: unknown) => v === null || typeof v === "string";
        const number = (v: unknown) => v === null || typeof v === "number";
        const { birth, state, stopAge, untilAge, monthly, spending, income, pension, pensionAge, rates, excluded, changes, objectives } = b;
        const texts = (v: unknown, keys: string[]) => Array.isArray(v) && v.every((o: unknown) => typeof o === "object" && o !== null && keys.every((k) => typeof (o as Record<string, unknown>)[k] === "string") && Object.keys(o).length === keys.length);
        if (!texts(changes, ["name", "from", "kind", "amount"]) || !texts(objectives, ["name", "reason", "by", "cost", "saved"]) || ![birth, state, monthly, spending, income, pension].every(text) || ![stopAge, untilAge, pensionAge].every(number) || !Array.isArray(rates) || !rates.every(text) || !Array.isArray(excluded) || !excluded.every((a) => typeof a === "string")) {
          return send(res, 400, { error: "Faltou parte dos dados da retirada." });
        }
        try {
          saveRetirement(db, { birth, state, stopAge, untilAge, monthly, spending, income, pension, pensionAge, rates, excluded, changes, objectives } as RetirementPlan);
        } catch (e) {
          if (e instanceof RetirementError) return send(res, 400, { error: e.message });
          throw e;
        }
        return send(res, 200, loadRetirement(db));
      }
      if (req.method === "GET" && req.url === "/protection") return send(res, 200, loadProtection(db));
      // Riscos e proteção: troca tudo o que foi digitado e devolve o que ficou.
      if (req.method === "POST" && req.url === "/protection") {
        const { cases, policies, assets, locked } = (await readJson(req)) as Record<string, unknown>;
        const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
        const text = (v: unknown) => v === null || typeof v === "string";
        const number = (v: unknown) => v === null || typeof v === "number";
        const texts = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === "string");
        const isCase = (v: unknown) => record(v) && Object.keys(v).length === 6 && [v.spending, v.benefit, v.income, v.once].every(text) && [v.length, v.benefitLength].every(number);
        const isPolicy = (v: unknown) => record(v) && Object.keys(v).length === 4 && typeof v.name === "string" && typeof v.amount === "string" && texts(v.covers) && text(v.until);
        if (!record(cases) || Object.keys(cases).length !== CASES.length || !CASES.every((c) => isCase(cases[c])) || !Array.isArray(policies) || !policies.every(isPolicy) || !texts(assets) || !texts(locked)) {
          return send(res, 400, { error: "Faltou parte dos dados de riscos e proteção." });
        }
        try {
          saveProtection(db, { cases, policies, assets, locked } as ProtectionPlan);
        } catch (e) {
          if (e instanceof ProtectionError) return send(res, 400, { error: e.message });
          throw e;
        }
        return send(res, 200, loadProtection(db));
      }
      const payYear = /^\/payslips\/(20\d\d)$/.exec(req.url ?? "");
      if (req.method === "GET" && payYear) return send(res, 200, loadImportedPayers(db, Number(payYear[1])));
      const taxYear = /^\/tax-return\/(20\d\d)$/.exec(req.url ?? "");
      if (req.method === "GET" && taxYear) return send(res, 200, loadTaxReturn(db, Number(taxYear[1])));
      // Simplificada ou completa: troca tudo o que foi digitado para o ano e devolve o que ficou.
      if (req.method === "POST" && taxYear) {
        const { payers, fund, sponsor, pgbl, dependents, students, excluded, others, extra, years } = (await readJson(req)) as Record<string, unknown>;
        const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
        const text = (v: unknown) => v === null || typeof v === "string";
        const number = (v: unknown) => v === null || typeof v === "number";
        const isPayer = (v: unknown) => record(v) && Object.keys(v).length === 7 && typeof v.name === "string" && typeof v.income === "string" && [v.repaid, v.social, v.withheld, v.health, v.healthBack].every(text);
        if (!Array.isArray(payers) || !payers.every(isPayer) || ![fund, sponsor, pgbl, extra].every(text) || ![dependents, students, years].every(number) || !Array.isArray(excluded) || !excluded.every((k) => typeof k === "string") || !record(others) || !Object.values(others).every((v) => typeof v === "string")) {
          return send(res, 400, { error: "Faltou parte dos dados do imposto." });
        }
        try {
          saveTaxReturn(db, Number(taxYear[1]), { payers, fund, sponsor, pgbl, dependents, students, excluded, others, extra, years } as TaxReturn);
        } catch (e) {
          if (e instanceof TaxReturnError) return send(res, 400, { error: e.message });
          throw e;
        }
        return send(res, 200, loadTaxReturn(db, Number(taxYear[1])));
      }
      if (req.method === "GET" && req.url === "/allocation") return send(res, 200, loadAllocation(db));
      // Classes dos ativos e metas por classe: troca tudo e devolve o que ficou.
      if (req.method === "POST" && req.url === "/allocation") {
        const { classes, goals } = (await readJson(req)) as { classes?: unknown; goals?: unknown };
        if (!Array.isArray(classes) || !Array.isArray(goals)) return send(res, 400, { error: "Faltaram as classes ou as metas." });
        const text = (v: unknown) => (typeof v === "string" ? v : "");
        try {
          saveAllocation(db, {
            classes: classes.map((c: Partial<Allocation["classes"][number]> | null) => ({ account: text(c?.account), asset: text(c?.asset), className: text(c?.className) })),
            goals: goals.map((g: Partial<Allocation["goals"][number]> | null) => ({ className: text(g?.className), percent: text(g?.percent) })),
          });
        } catch (e) {
          if (e instanceof AllocationError) return send(res, 400, { error: e.message });
          throw e;
        }
        return send(res, 200, loadAllocation(db));
      }
      if (req.method === "GET" && req.url === "/assets") return send(res, 200, loadAssetValues(db));
      // Valor de um bem em uma data: grava ou, com amount null, remove. Devolve a lista nova.
      if (req.method === "POST" && req.url === "/assets") {
        const b = (await readJson(req)) as Record<string, unknown>;
        const [name, asOf] = [String(b.name ?? "").trim().replace(/\s+/g, " "), String(b.asOf)];
        if (b.amount === null) deleteAssetValue(db, name, asOf);
        else {
          if (name === "" || name.length > 60) return send(res, 400, { error: "Informe o nome do bem, com até 60 letras." });
          if (asOf > today()) return send(res, 400, { error: "A data não pode ser futura." });
          try {
            setAssetValue(db, name, asOf, String(b.amount), true);
          } catch {
            return send(res, 400, { error: "Confira a data e o valor, como 120.000,00." });
          }
        }
        return send(res, 200, loadAssetValues(db));
      }
      if (req.method === "GET" && req.url === "/first-year") return send(res, 200, { year: firstYear(db) });
      if (req.method === "GET" && req.url === "/inflation") return send(res, 200, loadInflation(db));
      if (req.method === "GET" && req.url === "/rates") return send(res, 200, loadRates(db));
      if (req.method === "GET" && req.url === "/fiis") return send(res, 200, loadFiis(db));
      if (req.method === "POST" && req.url === "/fiis") {
        const { ticker, follow } = (await readJson(req)) as { ticker?: unknown; follow?: unknown };
        if (typeof ticker !== "string" || typeof follow !== "boolean") return send(res, 400, { error: "ticker e follow são obrigatórios" });
        try {
          followFii(db, ticker.trim().toUpperCase(), follow);
        } catch (e) {
          if (e instanceof FiiError) return send(res, 400, { error: e.message });
          throw e;
        }
        return send(res, 200, loadFiis(db));
      }
      if (req.method === "POST" && req.url === "/fiis/refresh") {
        try {
          const { missing } = await refreshFiis(db);
          return send(res, 200, { rows: loadFiis(db), missing });
        } catch {
          return send(res, 502, { error: "não consegui ler os dados da B3 e da CVM; os que já estavam gravados continuam valendo" });
        }
      }
      if (req.method === "GET" && req.url === "/stocks") return send(res, 200, loadStocks(db));
      if (req.method === "POST" && req.url === "/stocks") {
        const { ticker, follow } = (await readJson(req)) as { ticker?: unknown; follow?: unknown };
        if (typeof ticker !== "string" || typeof follow !== "boolean") return send(res, 400, { error: "ticker e follow são obrigatórios" });
        try {
          followStock(db, ticker.trim().toUpperCase(), follow);
        } catch (e) {
          if (e instanceof StockError) return send(res, 400, { error: e.message });
          throw e;
        }
        return send(res, 200, loadStocks(db));
      }
      if (req.method === "POST" && req.url === "/stocks/refresh") {
        try {
          const { missing } = await refreshStocks(db);
          return send(res, 200, { rows: loadStocks(db), missing });
        } catch {
          return send(res, 502, { error: "não consegui ler os dados da B3 e da CVM; os que já estavam gravados continuam valendo" });
        }
      }
      if (req.method === "GET" && req.url === "/stocks/us") return send(res, 200, loadUsStocks(db));
      if (req.method === "GET" && req.url === "/stocks/payers") return send(res, 200, loadPayers(db));
      if (req.method === "POST" && req.url === "/stocks/us") {
        const { ticker, cik } = (await readJson(req)) as { ticker?: unknown; cik?: unknown };
        if (typeof ticker !== "string" || typeof cik !== "string") return send(res, 400, { error: "ticker e cik são obrigatórios" });
        try {
          setCik(db, ticker, cik.trim());
        } catch (e) {
          if (e instanceof StockError) return send(res, 400, { error: e.message });
          throw e;
        }
        return send(res, 200, loadUsStocks(db));
      }
      if (req.method === "POST" && req.url === "/stocks/payers") {
        const { company, pays } = (await readJson(req)) as { company?: unknown; pays?: unknown };
        if (typeof company !== "string" || typeof pays !== "boolean") return send(res, 400, { error: "company e pays são obrigatórios" });
        try {
          setPayer(db, company, pays);
        } catch (e) {
          if (e instanceof StockError) return send(res, 400, { error: e.message });
          throw e;
        }
        return send(res, 200, loadPayers(db));
      }
      if (req.method === "POST" && req.url === "/stocks/us/refresh") {
        try {
          await refreshUsStocks(db);
        } catch {
          return send(res, 502, { error: "não consegui ler os dados da SEC; os que já estavam gravados continuam valendo" });
        }
        return send(res, 200, loadUsStocks(db));
      }
      if (req.method === "POST" && req.url === "/rates/refresh") {
        try {
          await refreshRates(db);
        } catch {
          return send(res, 502, { error: "não consegui ler as séries do Banco Central; os valores gravados continuam valendo" });
        }
        return send(res, 200, loadRates(db));
      }
      // Serviços com a mesma função, pelo modelo local. Vão só nomes e categorias; nada é gravado.
      if (req.method === "POST" && req.url === "/services/similar") {
        const services = comparableServices(reviewSpending(loadTransactions(db), today()), loadRules(db), loadCategories(db));
        if (services.length < 2) return send(res, 200, { compared: services.length, groups: [] });
        try {
          return send(res, 200, { compared: services.length, groups: similarServices(await ask(services), services) });
        } catch (e) {
          return send(res, 502, { error: e instanceof LocalModelError ? e.message : "O modelo local não deu uma resposta que dê para usar. Tente de novo." });
        }
      }
      const returns = req.method === "GET" ? /^\/returns\/(\d{4})$/.exec(req.url ?? "") : null;
      if (returns) return send(res, 200, loadReturns(db, Number(returns[1])));
      const budget = req.method === "GET" ? /^\/budget\/(\d{4})$/.exec(req.url ?? "") : null;
      if (budget) {
        // Grade de um ano. Valores vão como texto decimal exato; quem exibe arredonda.
        const year = Number(budget[1]);
        const done = loadHappened(db);
        const own = loadOwnCells(db);
        const account = accountValues(db);
        const cells = loadGrid(db)
          .filter((c) => c.year === year)
          .map((c) => ({
            month: c.month,
            categoryId: c.categoryId,
            amount: c.amount.amount.toString(),
            currency: c.amount.currency,
            provenance: c.provenance,
            status: c.status,
            own: own.get(cellKey(c))?.amount.amount.toString() ?? null, // a parte editável; o resto vem de faturas e extratos
            ...(kindOf(c.categoryId) === "expense" ? { account: spreadTotal(account(c.categoryId, `${year}-${String(c.month).padStart(2, "0")}`)).toString() } : {}), // tudo o que não é compra do cartão
            // Mês aberto: quanto do valor já aconteceu; o resto é previsão.
            ...(c.status === "projected" && done.has(cellKey(c)) ? { done: done.get(cellKey(c))!.toString() } : {}),
          }));
        // Orçado congelado do ano (vazio se o ano não foi congelado).
        return send(res, 200, { year, categories: loadCategories(db), cells, plan: loadPlan(db, year), spreads: loadSpreads(db) });
      }
      return send(res, 404, { error: "não encontrado" });
    } catch {
      // Mensagem genérica: nunca devolver nem logar valores ou descrições.
      return send(res, 400, { error: "requisição inválida" });
    }
  });
}


// POST /import/invoice?nome=<arquivo>&confirmar=1 — fatura de cartão no arquivo do banco (CSV da XP,
// PDF do Inter). O nome só serve para achar o vencimento no CSV. Sem confirmar, só prévia.
// aceito=1: o usuário leu o aviso de compra que sai, repetida ou de mês fechado.
// diluir=1: a compra que parece repetir um gasto anual também conta em 12 partes.
async function importInvoiceRoute(db: DatabaseSync, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const q = new URL(req.url ?? "", "http://127.0.0.1").searchParams;
  const bytes = await readBody(req, MAX_UPLOAD);
  if (bytes === null) return send(res, 413, { error: "arquivo grande demais (máx. 25 MB)" });
  let parsed;
  try {
    parsed = await parseInvoiceFile(bytes, q.get("nome") ?? "");
  } catch (e) {
    return send(res, 400, { error: `fatura não reconhecida: ${e instanceof Error ? e.message : "formato inválido"}` });
  }
  let r;
  try {
    r = importInvoice(db, parsed, q.get("confirmar") === "1", { accepted: q.get("aceito") === "1", spread: q.get("diluir") === "1" });
  } catch (e) {
    if (e instanceof UnconfirmedError) return send(res, 409, { error: e.message });
    throw e;
  }
  if (r.status === "duplicate") return send(res, 200, r);
  const item = (t: Transaction) => ({
    date: t.date,
    description: t.description,
    categoryId: t.categoryId,
    amount: t.amount.amount.toString(),
    currency: t.amount.currency,
  });
  return send(res, 200, {
    ...r,
    total: r.total.toString(),
    month: { before: r.month.before.toString(), after: r.month.after.toString() },
    resolved: r.resolved.map((t) => ({ ...item(t), billed: t.billed.toString() })),
    added: r.added.map((t) => ({ ...item(t), tag: t.tag, yearly: t.yearly })),
    repeated: r.repeated.map((t) => ({ ...item(t), otherDueDate: t.otherDueDate })),
    removed: r.removed.map((t) => ({ ...item(t), noted: t.noteId !== null })),
  });
}

// POST /import/statement?confirmar=1 — extrato de conta (PDF da XP e do Itaú, CSV do Inter, OFX de qualquer banco) ou de
// investimento (FUNPRESP, Global XP e XP; resposta com kind "position"), holerite ou informe de rendimentos (kind "pay"). Arquivo que não é extrato volta como "not-statement", e a tela o trata como fatura.
async function importStatementRoute(db: DatabaseSync, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const bytes = await readBody(req, MAX_UPLOAD);
  if (bytes === null) return send(res, 413, { error: "arquivo grande demais (máx. 25 MB)" });
  const confirm = new URL(req.url ?? "", "http://127.0.0.1").searchParams.get("confirmar") === "1";
  let parsed;
  try {
    const pay = await parsePaySlip(bytes);
    if (pay) return send(res, 200, { kind: "pay", ...importPay(db, pay, confirm) });
    const position = await parsePositionFile(bytes);
    if (position) return send(res, 200, { kind: "position", ...importPosition(db, position, confirm) });
    parsed = await parseStatementFile(bytes);
  } catch (e) {
    return send(res, 400, { error: `arquivo não reconhecido: ${e instanceof Error ? e.message : "formato inválido"}` });
  }
  if (parsed === null) return send(res, 200, { status: "not-statement" });
  return send(res, 200, importStatement(db, parsed, confirm));
}

export function listen(server: Server, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, HOST, () => {
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : port);
    });
  });
}

function debtAnswer(res: ServerResponse, db: DatabaseSync, change: () => void): void {
  try {
    change();
  } catch (e) {
    if (e instanceof DebtError) return send(res, 400, { error: e.message });
    throw e;
  }
  return send(res, 200, loadDebts(db));
}
