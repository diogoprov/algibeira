import { request } from "node:http";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { findCategory, money, NO_PROTECTION, NO_TAX_RETURN } from "@finapp/core";
import { openStore } from "@finapp/store";
import { putTransactions } from "../../../packages/store/test/helpers.js";
import { payslipPdf } from "../../../packages/store/test/pdf.js";
import { type BackupPlace, createApp, listen } from "../src/server.js";

const db = openStore(":memory:");
const server = createApp(db);
let port = 0;

beforeAll(async () => {
  port = await listen(server, 0);
});
afterAll(() => {
  server.close();
});

// Resolve com status e corpo, ou com o código de erro de conexão (ex.: ECONNREFUSED).
function call(
  host: string,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status?: number; json?: unknown; error?: string }> {
  return new Promise((resolve) => {
    // 4 s: o Windows leva cerca de 2 s para avisar que a conexão foi recusada.
    const req = request({ host, port, method, path, headers, timeout: 4000 }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, json: JSON.parse(data) }));
    });
    req.on("error", (e: NodeJS.ErrnoException) => resolve({ error: e.code ?? e.message }));
    req.on("timeout", () => req.destroy(Object.assign(new Error("timeout"), { code: "TIMEOUT" })));
    if (body !== undefined) req.write(Buffer.isBuffer(body) ? body : JSON.stringify(body));
    req.end();
  });
}

// Cabeçalho que só o próprio app manda (proteção contra CSRF).
const APP = { "x-finapp": "1" };

const lanIp = Object.values(networkInterfaces())
  .flat()
  .find((a) => a?.family === "IPv4" && !a.internal)?.address;

describe("servidor local", () => {
  it("responde em 127.0.0.1", async () => {
    expect(await call("127.0.0.1", "GET", "/health")).toEqual({ status: 200, json: { ok: true } });
  });

  it.skipIf(!lanIp)("recusa conexão pelo IP da rede local", async () => {
    const r = await call(lanIp!, "GET", "/health");
    expect(r.error).toBe("ECONNREFUSED");
  });

  it("categorias: cria, edita e devolve a lista; explica o erro; exige o cabeçalho do app", async () => {
    const post = (body: unknown, headers = APP as Record<string, string>) => call("127.0.0.1", "POST", "/categories", body, headers);
    const list = (r: { json?: unknown }) => r.json as { id: string; name: string; hidden?: boolean }[];
    const rules = { fixed: false, cuttable: true, tax: null };
    const created = list(await post({ id: null, kind: "expense", group: "Casa", name: "Teste", ...rules })).find((c) => c.name === "Teste")!;
    const edited = list(await post({ id: created.id, group: "Casa", name: "Teste 2", hidden: true, ...rules, tax: "health" }));
    expect(edited.find((c) => c.id === created.id)).toMatchObject({ name: "Teste 2", hidden: true, fixed: false, cuttable: true, tax: "health" });
    expect((await post({ id: created.id, group: "Casa", name: "Teste 2" })).status).toBe(400); // sem as regras, não adivinha
    expect((await post({ id: created.id, group: "Casa", name: "Teste 2", ...rules, tax: "salary" })).status).toBe(400);
    expect(list(await call("127.0.0.1", "GET", "/categories"))).toEqual(edited);
    expect(await post({ id: null, kind: "expense", group: "Casa", name: "teste 2", ...rules })).toMatchObject({ status: 400, json: { error: expect.stringContaining("Já existe") } });
    expect((await post({ id: null, kind: "expense", group: "Casa", name: "Outra" }, {})).status).toBe(403);
  });

  it("contas de investimento: cria, grava o saldo e só troca um valor existente com confirmação", async () => {
    const post = (path: string, body: unknown, headers = APP as Record<string, string>) => call("127.0.0.1", "POST", path, body, headers);
    const rules = { locked: false, goals: {} };
    const list = (await post("/investments", { id: null, name: "Conta Teste", ...rules })).json as { id: string; kind: string; name: string }[];
    const id = list.find((c) => c.kind === "investBalance" && c.name === "Conta Teste")!.id;
    expect((await post("/investments", { id, name: "Conta Teste" })).status).toBe(400); // sem as regras, não adivinha
    const edited = (await post("/investments", { id, name: "Conta Teste", locked: true, goals: { 2099: "4,5" } })).json as { id: string }[];
    expect(edited.find((c) => c.id === id)).toMatchObject({ locked: true, goals: { 2099: "4.5" } });
    const save = (over = {}) => post("/investments/balance", { id, month: "2020-01", amount: "1.000,00", ...over });
    expect((await save()).json).toEqual({ saved: true, current: null });
    expect((await save()).json).toEqual({ saved: true, current: null }); // o mesmo valor não pergunta
    expect((await save({ amount: "5,00" })).json).toEqual({ saved: false, current: "1000" });
    expect((await save({ amount: "5,00", replace: true })).json).toEqual({ saved: true, current: "1000" });
    expect((await save({ amount: "7" })).json).toEqual({ saved: false, current: "5" });
    for (const bad of [{ amount: "1.234" }, { month: "2999-01" }, { month: "2020-13" }, { id: findCategory("expense", "Outros").id }]) expect((await save(bad)).status).toBe(400);
    expect(await post("/investments", { id: null, name: "conta teste", ...rules })).toMatchObject({ status: 400, json: { error: expect.stringContaining("Já existe") } });
    expect((await post("/investments", { id: null, name: "Outra" }, {})).status).toBe(403);
  });

  it("valores esperados: cria, troca, remove; explica o erro; exige o cabeçalho do app", async () => {
    const rule = { categoryId: findCategory("expense", "Energia").id, from: "2099-01", to: "2099-12", amount: "10.00", variable: false, adjusts: true };
    const post = (body: unknown, headers = APP as Record<string, string>) => call("127.0.0.1", "POST", "/rules", body, headers);
    expect((await post({ id: null, ...rule }, {})).status).toBe(403);
    const [created] = (await post({ id: null, ...rule })).json as { id: number }[];
    expect(created).toMatchObject({ id: created!.id, ...rule });
    expect(await post({ id: null, ...rule })).toMatchObject({ status: 400, json: { error: expect.stringContaining("já tem um valor") } });
    expect((await post({ id: null })).status).toBe(400);
    expect((await post({ id: created!.id, ...rule, amount: "11.00" })).json).toMatchObject([{ id: created!.id, ...rule, amount: "11.00" }]);
    expect((await call("127.0.0.1", "DELETE", `/rules/${created!.id}`)).status).toBe(403);
    expect(await call("127.0.0.1", "DELETE", `/rules/${created!.id}`, undefined, APP)).toEqual({ status: 200, json: [] });
  });

  it("metas: grava a lista, explica o erro, exige o cabeçalho do app", async () => {
    const goals = [{ target: "", amount: "500.00" }];
    expect((await call("127.0.0.1", "POST", "/goals", { goals })).status).toBe(403);
    expect(await call("127.0.0.1", "POST", "/goals", { goals }, APP)).toEqual({ status: 200, json: goals });
    expect((await call("127.0.0.1", "POST", "/goals", {}, APP)).status).toBe(400);
    expect(await call("127.0.0.1", "POST", "/goals", { goals: [null] }, APP)).toMatchObject({ status: 400, json: { error: expect.stringContaining("Confira") } });
    expect((await call("127.0.0.1", "GET", "/goals")).json).toEqual(goals);
  });

  it("aparência: grava a escolha, recusa outro valor, exige o cabeçalho do app", async () => {
    expect((await call("127.0.0.1", "GET", "/theme")).json).toEqual({ theme: "auto" });
    expect((await call("127.0.0.1", "POST", "/theme", { theme: "dark" })).status).toBe(403);
    expect((await call("127.0.0.1", "POST", "/theme", { theme: "rosa" }, APP)).status).toBe(400);
    expect(await call("127.0.0.1", "POST", "/theme", { theme: "dark" }, APP)).toEqual({ status: 200, json: { theme: "dark" } });
    expect((await call("127.0.0.1", "GET", "/theme")).json).toEqual({ theme: "dark" });
  });

  it("divisão da carteira: grava, explica o erro, exige o cabeçalho do app", async () => {
    const allocation = { classes: [{ account: "XP", asset: "Fundo X", className: "Renda Fixa" }], goals: [{ className: "Renda Fixa", percent: "100" }] };
    expect((await call("127.0.0.1", "POST", "/allocation", allocation)).status).toBe(403);
    expect(await call("127.0.0.1", "POST", "/allocation", allocation, APP)).toEqual({ status: 200, json: allocation });
    expect((await call("127.0.0.1", "POST", "/allocation", { classes: [] }, APP)).status).toBe(400);
    expect((await call("127.0.0.1", "POST", "/allocation", { classes: [null], goals: [] }, APP)).status).toBe(400);
    expect(await call("127.0.0.1", "POST", "/allocation", { classes: [], goals: [{ className: "A", percent: "50" }] }, APP)).toMatchObject({ status: 400, json: { error: expect.stringContaining("100%") } });
    expect((await call("127.0.0.1", "GET", "/allocation")).json).toEqual(allocation);
  });

  it("liquidez: guarda os prazos, explica o erro e exige o cabeçalho do app", async () => {
    const terms = [{ account: "Corretora F", asset: "Fundo X", term: "31c" }];
    expect((await call("127.0.0.1", "POST", "/liquidity", { terms })).status).toBe(403);
    expect(await call("127.0.0.1", "POST", "/liquidity", { terms }, APP)).toEqual({ status: 200, json: terms });
    for (const bad of [{}, { terms: [null] }, { terms: [{ ...terms[0], term: 31 }] }]) expect((await call("127.0.0.1", "POST", "/liquidity", bad, APP)).status).toBe(400);
    expect((await call("127.0.0.1", "GET", "/liquidity")).json).toEqual(terms);
  });

  it("reserva de emergência: guarda a escolha, explica o erro e exige o cabeçalho do app", async () => {
    const reserve = { months: 6, sources: [{ account: "Banco F", asset: null }] };
    expect((await call("127.0.0.1", "POST", "/reserve", reserve)).status).toBe(403);
    expect(await call("127.0.0.1", "POST", "/reserve", reserve, APP)).toEqual({ status: 200, json: reserve });
    for (const bad of [{}, { months: "6", sources: [] }, { months: 6, sources: [null] }, { months: 0, sources: [] }]) expect((await call("127.0.0.1", "POST", "/reserve", bad, APP)).status).toBe(400);
    expect((await call("127.0.0.1", "GET", "/reserve")).json).toEqual(reserve);
  });

  it("retirada: guarda o que foi digitado, explica o erro e exige o cabeçalho do app", async () => {
    const plan = { birth: "1986-12", state: null, stopAge: 60, untilAge: 90, monthly: "500.00", spending: null, income: null, pension: null, pensionAge: null, rates: ["1", null, "4.5"], excluded: ["Conta F"], changes: [], objectives: [] };
    expect((await call("127.0.0.1", "POST", "/retirement", plan)).status).toBe(403);
    expect(await call("127.0.0.1", "POST", "/retirement", plan, APP)).toEqual({ status: 200, json: plan });
    for (const bad of [{}, { ...plan, birth: 1986 }, { ...plan, stopAge: "60" }, { ...plan, rates: [1, 2, 3] }, { ...plan, excluded: [null] }, { ...plan, changes: undefined }, { ...plan, changes: [{ name: "A" }] }, { ...plan, objectives: undefined }, { ...plan, objectives: [null] }, { ...plan, objectives: [{ name: "A", reason: "", by: "2099-01", cost: 1, saved: "0" }] }]) {
      expect(await call("127.0.0.1", "POST", "/retirement", bad, APP)).toEqual({ status: 400, json: { error: "Faltou parte dos dados da retirada." } });
    }
    expect((await call("127.0.0.1", "POST", "/retirement", { ...plan, untilAge: 50 }, APP)).json).toEqual({ error: "O dinheiro precisa durar até uma idade maior que a de parar." });
    expect((await call("127.0.0.1", "GET", "/retirement")).json).toEqual(plan);
  });

  it("riscos e proteção: guarda o que foi digitado, explica o erro e exige o cabeçalho do app", async () => {
    const one = { spending: "1000", length: 10, benefit: null, benefitLength: null, income: null, once: null };
    const plan = { cases: { job: one, disability: one, death: one }, policies: [{ name: "Seguro Teste", amount: "1000", covers: ["death"], until: null }], assets: [], locked: [] };
    expect((await call("127.0.0.1", "POST", "/protection", plan)).status).toBe(403);
    expect(await call("127.0.0.1", "POST", "/protection", plan, APP)).toEqual({ status: 200, json: plan });
    for (const bad of [{}, { ...plan, cases: { job: one, disability: one } }, { ...plan, cases: { ...plan.cases, death: { ...one, length: "10" } } }, { ...plan, cases: { ...plan.cases, death: { ...one, spending: 1 } } }, { ...plan, cases: { ...plan.cases, death: [] } }, { ...plan, policies: [{ name: "A" }] }, { ...plan, policies: [null] }, { ...plan, policies: {} }, { ...plan, assets: [1] }, { ...plan, locked: undefined }]) {
      expect(await call("127.0.0.1", "POST", "/protection", bad, APP)).toEqual({ status: 400, json: { error: "Faltou parte dos dados de riscos e proteção." } });
    }
    expect((await call("127.0.0.1", "POST", "/protection", { ...plan, assets: ["A", "A"] }, APP)).json).toEqual({ error: "Confira o que entra no patrimônio." });
    expect((await call("127.0.0.1", "GET", "/protection")).json).toEqual(plan);
  });

  it("imposto na declaração: um por ano, recusa pedaço faltando e explica o erro", async () => {
    const payer = { name: "Empresa Teste", income: "1000", repaid: null, social: null, withheld: null, health: null, healthBack: null };
    const typed = { payers: [payer], fund: null, sponsor: null, pgbl: null, dependents: 1, students: null, excluded: [], others: { a: "all" }, extra: null, years: null };
    expect((await call("127.0.0.1", "POST", "/tax-return/2099", typed)).status).toBe(403);
    expect(await call("127.0.0.1", "POST", "/tax-return/2099", typed, APP)).toEqual({ status: 200, json: typed });
    for (const bad of [{}, { ...typed, payers: [{ name: "A" }] }, { ...typed, payers: [{ ...payer, social: 1 }] }, { ...typed, dependents: "1" }, { ...typed, excluded: [1] }, { ...typed, others: [] }, { ...typed, others: { a: 1 } }, { ...typed, fund: undefined }]) {
      expect(await call("127.0.0.1", "POST", "/tax-return/2099", bad, APP)).toEqual({ status: 400, json: { error: "Faltou parte dos dados do imposto." } });
    }
    expect((await call("127.0.0.1", "POST", "/tax-return/2099", { ...typed, payers: [payer, payer] }, APP)).json).toEqual({ error: "Empresa Teste aparece duas vezes. Junte os valores ou mude o nome." });
    expect((await call("127.0.0.1", "GET", "/tax-return/2099")).json).toEqual(typed);
    expect((await call("127.0.0.1", "GET", "/tax-return/2098")).json).toMatchObject({ payers: [] });
    expect((await call("127.0.0.1", "GET", "/tax-return/99")).status).toBe(404);
  });

  it("dívidas e bens: cria, paga, cota e apaga; explica o erro; exige o cabeçalho do app", async () => {
    const post = (path: string, body: unknown, headers = APP as Record<string, string>) => call("127.0.0.1", "POST", path, body, headers);
    const input = { name: "Teste", start: "2020-01-01", first: "2099-02-10", count: 2, amount: "100.00", paid: 0 };
    expect((await post("/debts", input, {})).status).toBe(403);
    expect(await post("/debts", { ...input, count: 0 })).toMatchObject({ status: 400, json: { error: expect.stringContaining("parcelas") } });
    expect((await post("/debts", {})).status).toBe(400);
    const id = ((await post("/debts", input)).json as { id: string }[])[0]!.id;
    expect((await post(`/debts/${id}`, { payment: { number: 1, paid: { date: "2020-02-01", amount: "90.00" } } })).json).toMatchObject([{ installments: [{ paid: { amount: "90.00" } }, { paid: null }] }]);
    expect((await post(`/debts/${id}`, { quote: { number: 2, payDate: "2020-02-01", amount: "80.00" } })).json).toMatchObject([{ quotes: [{ number: 2 }] }]);
    expect((await post(`/debts/${id}`, {})).status).toBe(400);
    expect((await post("/debts/nada", { quote: {} })).status).toBe(404);
    expect((await call("127.0.0.1", "DELETE", `/debts/${id}`)).status).toBe(403);
    expect(await call("127.0.0.1", "DELETE", `/debts/${id}`, undefined, APP)).toEqual({ status: 200, json: [] });

    const asset = { name: "Casa", asOf: "2020-01-01", amount: "1.000,00" };
    expect((await post("/assets", asset)).json).toEqual([{ ...asset, amount: "1000.00" }]);
    for (const bad of [{ name: " " }, { asOf: "2999-01-01" }, { asOf: "x" }, { amount: "mil" }]) expect((await post("/assets", { ...asset, ...bad })).status).toBe(400);
    expect((await post("/assets", { ...asset, amount: null })).json).toEqual([]);
  });

  it("saldos de conta e séries: vazios num banco novo; atualizar exige o cabeçalho do app", async () => {
    expect(await call("127.0.0.1", "GET", "/accounts")).toEqual({ status: 200, json: [] });
    expect(await call("127.0.0.1", "GET", "/rates")).toEqual({ status: 200, json: [] });
    expect(await call("127.0.0.1", "GET", "/inflation")).toEqual({ status: 200, json: [] });
    expect(await call("127.0.0.1", "GET", "/first-year")).toMatchObject({ status: 200, json: { year: expect.any(Number) } });
    expect(await call("127.0.0.1", "GET", "/positions")).toEqual({ status: 200, json: [] });
    expect(await call("127.0.0.1", "GET", "/closing/2099-01")).toEqual({ status: 200, json: [] });
    expect((await call("127.0.0.1", "GET", "/closing/2099-13")).status).toBe(404);
    expect(await call("127.0.0.1", "GET", "/returns/2099")).toEqual({ status: 200, json: [] });
    expect((await call("127.0.0.1", "POST", "/rates/refresh")).status).toBe(403);
  });

  it("recusa Host de outro domínio (DNS rebinding)", async () => {
    const r = await call("127.0.0.1", "GET", "/health", undefined, { host: "evil.example" });
    expect(r.status).toBe(403);
  });

  it("não envia cabeçalho CORS", async () => {
    const res = await new Promise<import("node:http").IncomingMessage>((resolve) =>
      request({ host: "127.0.0.1", port, path: "/health" }, resolve).end(),
    );
    res.resume();
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("grava e lê uma instituição no SQLite", async () => {
    const created = await call("127.0.0.1", "POST", "/institutions", { name: "XP", kind: "broker" }, APP);
    expect(created.status).toBe(201);
    const list = await call("127.0.0.1", "GET", "/institutions");
    expect(list.json).toEqual([{ id: 1, name: "XP", kind: "broker" }]);
  });

  it("GET /budget/:ano devolve categorias e células do ano (vazio sem dados)", async () => {
    const r = await call("127.0.0.1", "GET", "/budget/2099");
    const body = r.json as { year: number; categories: unknown[]; cells: unknown[]; plan: unknown[] };
    expect(r.status).toBe(200);
    expect(body.year).toBe(2099);
    expect(body.categories.length).toBeGreaterThan(0);
    expect(body.cells).toEqual([]);
    expect(body.plan).toEqual([]);
  });

  it("rejeita kind fora da lista", async () => {
    const r = await call("127.0.0.1", "POST", "/institutions", { name: "X", kind: "casino" }, APP);
    expect(r.status).toBe(400);
  });

  it("recusa POST sem o cabeçalho do app ou com Origin de outro site (CSRF)", async () => {
    expect((await call("127.0.0.1", "POST", "/institutions", { name: "Y", kind: "broker" })).status).toBe(403);
    const r = await call("127.0.0.1", "POST", "/institutions", { name: "Y", kind: "broker" }, { ...APP, origin: "https://evil.example" });
    expect(r.status).toBe(403);
  });
});

describe("lançamentos", () => {
  // ⚠️ DADOS FICTÍCIOS (ano 2098).
  const academia = findCategory("expense", "Academia").id;
  const outros = findCategory("expense", "Outros").id;

  it("lista os lançamentos e grava a correção de categoria, que muda a grade", async () => {
    putTransactions(db, [{ account: "Cartão", date: "2098-01-05", cashDate: "2098-02-10", amount: money("10.50", "BRL"), description: "Loja", categoryId: outros, installment: { n: 1, of: 3 } }]);
    const list = (await call("127.0.0.1", "GET", "/transactions")).json as { id: number }[];
    expect(list).toEqual([{
      id: 1, account: "Cartão", date: "2098-01-05", cashDate: "2098-02-10", amount: "10.5", currency: "BRL",
      description: "Loja", bankDescription: null, categoryId: outros, installment: { n: 1, of: 3 }, reviewed: false, parts: [], tagId: null, noteId: null,
    }]);
    const path = "/transactions/category";
    const ids = [list[0]!.id];
    expect((await call("127.0.0.1", "POST", path, { ids, categoryId: academia })).status).toBe(403); // sem cabeçalho do app
    expect((await call("127.0.0.1", "POST", path, { ids, categoryId: "x" }, APP)).status).toBe(400);
    for (const bad of [{ categoryId: academia }, { ids: [], categoryId: academia }, { ids }]) expect((await call("127.0.0.1", "POST", path, bad, APP)).status).toBe(400);
    expect((await call("127.0.0.1", "POST", path, { ids, categoryId: academia }, APP)).status).toBe(200);
    expect((await call("127.0.0.1", "GET", "/transactions")).json).toMatchObject([{ categoryId: academia, reviewed: true }]);
    expect(((await call("127.0.0.1", "GET", "/budget/2098")).json as { cells: unknown[] }).cells).toMatchObject([{ month: 2, categoryId: academia, amount: "10.5" }]);
    expect((await call("127.0.0.1", "POST", path, { ids, categoryId: null }, APP)).status).toBe(200); // desfazer
    expect((await call("127.0.0.1", "GET", "/transactions")).json).toMatchObject([{ categoryId: outros, reviewed: false }]);

    // Dividir: a parte sai, o resto fica; lista vazia junta de novo.
    const split = (body: unknown, headers = APP) => call("127.0.0.1", "POST", "/transactions/parts", body, headers);
    const parts = [{ categoryId: academia, amount: "4,25" }];
    expect((await call("127.0.0.1", "POST", "/transactions/parts", { id: ids[0], parts })).status).toBe(403);
    for (const bad of [{ parts }, { id: ids[0] }, { id: ids[0], parts: [{ categoryId: academia, amount: 4 }] }, { id: ids[0], parts: [null] }]) expect((await split(bad)).status).toBe(400);
    expect(await split({ id: ids[0], parts: [{ categoryId: academia, amount: "10,50" }] })).toMatchObject({ status: 400, json: { error: expect.stringMatching(/menos que o valor/) } });
    expect(await split({ id: ids[0], parts })).toMatchObject({ status: 200, json: [{ categoryId: academia, amount: "4.25" }] });
    expect((await call("127.0.0.1", "GET", "/transactions")).json).toMatchObject([{ amount: "10.5", parts: [{ categoryId: academia, amount: "4.25" }] }]);
    expect((((await call("127.0.0.1", "GET", "/budget/2098")).json as { cells: { categoryId: string; amount: string }[] }).cells).map((c) => [c.categoryId, c.amount]).sort())
      .toEqual([[academia, "4.25"], [outros, "6.25"]].sort());
    expect(await split({ id: ids[0], parts: [] })).toMatchObject({ status: 200, json: [] });
  });

  it("fatura do banco: prévia, gravação e erro claro", async () => {
    const csv = Buffer.from("Data;Estabelecimento;Portador;Valor;Parcela\n05/01/2097;LOJA;FULANO;R$ 12,30;-\n");
    const path = "/import/invoice?nome=Fatura2097-01-10.csv";
    expect((await call("127.0.0.1", "POST", path, csv, APP)).json).toMatchObject({ status: "preview", total: "12.3", matched: 0, added: [{ description: "LOJA", amount: "12.3" }] });
    expect((await call("127.0.0.1", "POST", `${path}&confirmar=1`, csv)).status).toBe(403); // sem cabeçalho do app
    expect((await call("127.0.0.1", "POST", `${path}&confirmar=1`, csv, APP)).json).toMatchObject({ status: "imported" });
    expect(((await call("127.0.0.1", "GET", "/budget/2097")).json as { cells: unknown[] }).cells).toMatchObject([{ month: 1, amount: "12.3" }]);
    // Outra versão da mesma fatura, sem a compra: grava só com aceito=1.
    const other = Buffer.from("Data;Estabelecimento;Portador;Valor;Parcela\n05/01/2097;OUTRA;FULANO;R$ 1,00;-\n");
    expect((await call("127.0.0.1", "POST", path, other, APP)).json).toMatchObject({ status: "preview", warnings: { removesBank: true }, month: { before: "12.3", after: "1" } });
    expect((await call("127.0.0.1", "POST", `${path}&confirmar=1`, other, APP)).status).toBe(409);
    expect((await call("127.0.0.1", "POST", `${path}&confirmar=1&aceito=1`, other, APP)).json).toMatchObject({ status: "imported" });
    const bad = await call("127.0.0.1", "POST", "/import/invoice?nome=x.csv", csv, APP);
    expect(bad).toMatchObject({ status: 400, json: { error: expect.stringMatching(/FaturaAAAA-MM-DD/) } });
  });
});

it("fundos imobiliários: acompanha e deixa de acompanhar, só pelo app e só com código válido", async () => {
  const post = (body: unknown, headers: Record<string, string> = APP) => call("127.0.0.1", "POST", "/fiis", body, headers);
  expect((await post({ ticker: "TEST11", follow: true }, {})).status).toBe(403);
  expect((await call("127.0.0.1", "POST", "/fiis/refresh")).status).toBe(403);
  for (const bad of [{ ticker: "TEST3", follow: true }, { ticker: "TEST11" }]) expect((await post(bad)).status).toBe(400);
  expect((await post({ ticker: " test11 ", follow: true })).json).toEqual([{ ticker: "TEST11", held: false, data: null }]);
  expect((await post({ ticker: "TEST11", follow: false })).json).toEqual([]);
});

it("ações: acompanha e deixa de acompanhar, só pelo app e só com código válido", async () => {
  const post = (body: unknown, headers: Record<string, string> = APP) => call("127.0.0.1", "POST", "/stocks", body, headers);
  expect((await post({ ticker: "TEST3", follow: true }, {})).status).toBe(403);
  expect((await call("127.0.0.1", "POST", "/stocks/refresh")).status).toBe(403);
  for (const bad of [{ ticker: "TEST11", follow: true }, { ticker: "TEST3" }]) expect((await post(bad)).status).toBe(400);
  expect((await post({ ticker: " test3 ", follow: true })).json).toEqual([{ ticker: "TEST3", held: false, data: null }]);
  expect((await call("127.0.0.1", "GET", "/stocks")).json).toEqual([{ ticker: "TEST3", held: false, data: null }]);
  expect((await post({ ticker: "TEST3", follow: false })).json).toEqual([]);
});

describe("editar uma célula da Planilha", () => {
  // ⚠️ DADOS FICTÍCIOS (anos 2096 e 2020).
  const outros = findCategory("expense", "Outros").id;
  const energia = findCategory("expense", "Energia").id;
  const post = (body: object, headers: Record<string, string> = APP) => call("127.0.0.1", "POST", "/budget/cell", { categoryId: energia, month: "2096-01", amount: "300,00", ...body }, headers);
  const cell = async (year: number, categoryId: string) =>
    ((await call("127.0.0.1", "GET", `/budget/${year}`)).json as { cells: { categoryId: string }[] }).cells.find((c) => c.categoryId === categoryId);

  it("mês aberto grava direto e soma com a fatura, sem mudá-la; apagar pede confirmação", async () => {
    const csv = Buffer.from("Data;Estabelecimento;Portador;Valor;Parcela\n05/01/2096;LOJA;FULANO;R$ 12,30;-\n");
    await call("127.0.0.1", "POST", "/import/invoice?nome=Fatura2096-01-10.csv&confirmar=1", csv, APP);
    expect(await cell(2096, outros)).toMatchObject({ amount: "12.3", own: null });
    expect((await post({ categoryId: outros })).json).toEqual({ saved: true });
    expect(await cell(2096, outros)).toMatchObject({ amount: "312.3", own: "300", provenance: "manual" });
    expect((await post({ categoryId: outros, amount: null })).json).toEqual({ saved: false, closed: false, replaces: false, before: "300" });
    expect((await post({ categoryId: outros, amount: null, confirmed: true })).json).toEqual({ saved: true });
    expect(await cell(2096, outros)).toMatchObject({ amount: "12.3", own: null });
    expect((await post({ categoryId: outros, amount: null, confirmed: true })).status).toBe(400); // nada digitado
  });

  it("mês fechado só grava com confirmação", async () => {
    const past = { month: "2020-03" };
    expect((await post(past)).json).toEqual({ saved: false, closed: true, replaces: false, before: null });
    expect(await cell(2020, energia)).toBeUndefined();
    expect((await post({ ...past, confirmed: true })).json).toEqual({ saved: true });
    expect(await cell(2020, energia)).toMatchObject({ amount: "300", status: "realized" });
    expect((await post({ ...past, amount: "5" })).json).toMatchObject({ saved: false, before: "300" });
  });

  it("só pelo app; recusa valor ambíguo, categoria e mês inválidos", async () => {
    expect((await post({}, {})).status).toBe(403);
    for (const bad of [{ amount: "1.234" }, { amount: undefined }, { month: "2096-13" }, { categoryId: "expense/x" }]) expect((await post(bad)).status).toBe(400);
  });
});

describe("extratos", () => {
  // ⚠️ DADOS FICTÍCIOS (ano 2099).
  const csv = Buffer.from(
    " Extrato Conta Corrente \nConta ;1\nPeríodo ;01/01/2099 a 31/01/2099\nSaldo ;8,00\n\nData Lançamento;Histórico;Descrição;Valor;Saldo\n03/01/2099;Pix enviado ;Beltrano;-2,00;8,00\n02/01/2099;Pix recebido;Sicrano;10,00;10,00\n",
  );
  const energia = findCategory("expense", "Energia").id;
  type Lines = { lines: { id: number; status: string; amount: string; categoryId: string | null }[] };

  it("prévia, gravação, decisão e efeito na grade", async () => {
    expect((await call("127.0.0.1", "POST", "/import/statement", csv, APP)).json).toMatchObject({ status: "preview", account: "Conta Inter", inserted: 2 });
    expect((await call("127.0.0.1", "GET", "/statements")).json).toEqual({ lines: [], open: [] });
    expect((await call("127.0.0.1", "POST", "/import/statement?confirmar=1", csv, APP)).json).toMatchObject({ status: "imported" });
    const { lines } = (await call("127.0.0.1", "GET", "/statements")).json as Lines;
    expect(lines.map((l) => [l.status, l.amount])).toEqual([["pending", "-2"], ["pending", "10"]]);
    const path = `/statements/${lines[0]!.id}/decision`;
    expect((await call("127.0.0.1", "POST", path, { decision: "entry", categoryId: energia })).status).toBe(403);
    expect((await call("127.0.0.1", "POST", path, { decision: "apagar" }, APP)).status).toBe(400);
    expect((await call("127.0.0.1", "POST", path, { decision: "entry", categoryId: energia }, APP)).status).toBe(200);
    const { cells } = (await call("127.0.0.1", "GET", "/budget/2099")).json as { cells: { month: number; categoryId: string; amount: string }[] };
    expect(cells.filter((c) => c.month === 1 && c.categoryId === energia)).toMatchObject([{ amount: "2", done: "2" }]);
    await call("127.0.0.1", "POST", path, { decision: null }, APP);
    expect(((await call("127.0.0.1", "GET", "/statements")).json as Lines).lines[0]).toMatchObject({ status: "pending", categoryId: null });
  });

  it("holerite: prévia, gravação e renda do ano, sem mexer no orçamento", async () => {
    const before = (await call("127.0.0.1", "GET", "/budget/2099")).json;
    const slip = payslipPdf("23/12/2099");
    expect((await call("127.0.0.1", "POST", "/import/statement", slip, APP)).json).toMatchObject({ kind: "pay", status: "preview", period: "2099-12", withheld: "1500.00" });
    expect((await call("127.0.0.1", "GET", "/payslips/2099")).json).toEqual([]);
    expect((await call("127.0.0.1", "POST", "/import/statement?confirmar=1", slip, APP)).json).toMatchObject({ status: "imported" });
    expect((await call("127.0.0.1", "POST", "/import/statement", slip, APP)).json).toEqual({ kind: "pay", status: "duplicate" });
    expect((await call("127.0.0.1", "GET", "/payslips/2099")).json).toMatchObject([{ name: "EMPRESA EXEMPLO LTDA", income: "10000.00", known: [12] }]);
    expect((await call("127.0.0.1", "GET", "/budget/2099")).json).toEqual(before);
  });

  it("arquivo que não é extrato é devolvido para a tela tratar como fatura", async () => {
    expect((await call("127.0.0.1", "POST", "/import/statement", Buffer.from("a;b\n"), APP)).json).toEqual({ status: "not-statement" });
  });
});

it("mês conferido: marca e desfaz, só pelo app e só com mês válido", async () => {
  const post = (body: unknown, headers = APP as Record<string, string>) => call("127.0.0.1", "POST", "/checked-months", body, headers);
  expect((await post({ month: "2099-03", checked: true }, {})).status).toBe(403);
  expect((await post({ month: "2099-13", checked: true })).status).toBe(400);
  expect((await post({ month: "2099-03" })).status).toBe(400);
  expect((await post({ month: "2099-03", checked: true })).json).toEqual(["2099-03"]);
  expect((await call("127.0.0.1", "GET", "/checked-months")).json).toEqual(["2099-03"]);
  expect((await post({ month: "2099-03", checked: false })).json).toEqual([]);
});

it("próximos vencimentos: só o app grava, e o erro diz o que corrigir", async () => {
  const day = { categoryId: findCategory("expense", "Energia").id, day: 10, account: null };
  expect((await call("127.0.0.1", "POST", "/upcoming/day", day)).status).toBe(403);
  expect((await call("127.0.0.1", "POST", "/upcoming/day", { ...day, day: 40 }, APP)).json).toEqual({ error: "Use um dia de 1 a 31." });
  expect((await call("127.0.0.1", "POST", "/upcoming/day", day, APP)).json).toMatchObject({ due: [day] });
  expect((await call("127.0.0.1", "GET", "/upcoming")).json).toMatchObject({ due: [day] });
  expect((await call("127.0.0.1", "POST", "/upcoming/balance", { account: "Conta X", amount: "1" }, APP)).status).toBe(400);
  expect((await call("127.0.0.1", "POST", "/upcoming/day", { ...day, day: null }, APP)).json).toMatchObject({ due: [] });
});

describe("cópia de segurança", () => {
  it("diz qual cópia de hoje falhou, inclusive depois de o servidor abrir", async () => {
    const failed: BackupPlace[] = [];
    const app = createApp(db, undefined, undefined, undefined, failed);
    const url = `http://127.0.0.1:${await listen(app, 0)}/api/backup`;
    try {
      expect(await (await fetch(url)).json()).toEqual({ failed: [] });
      failed.push("icloud");
      expect(await (await fetch(url)).json()).toEqual({ failed: ["icloud"] });
    } finally {
      app.close();
    }
  });
});

describe("notas e anexos", () => {
  // ⚠️ Banco, compra e arquivo fictícios, numa pasta temporária.
  const dir = join(mkdtempSync(join(tmpdir(), "finapp-anexos-")), "anexos");
  const store = openStore(":memory:");
  store.exec(`INSERT INTO import_batch (source, file_hash, imported_at, parsed_count, inserted_count, conflict_count) VALUES ('teste', 't', '2099-01-01', 1, 1, 0);
    INSERT INTO txn (account, date, cash_date, amount, currency, description, category_id, dedupe_key, import_batch_id) VALUES ('Cartão', '2099-01-05', NULL, '10', 'BRL', 'Loja', 'expense/x/y', 'k', 1)`);
  const opened: string[] = [];
  let added = 0;
  const app = createApp(store, undefined, undefined, undefined, [], { dir, open: async (path) => { if (opened.length > 0) throw new Error("sem programa"); opened.push(path); }, added: () => added++ });
  let base = "";
  beforeAll(async () => void (base = `http://127.0.0.1:${await listen(app, 0)}/api/notes`));
  afterAll(() => void app.close());
  const ask = async (path: string, method: string, body?: string | Uint8Array<ArrayBuffer>, headers: Record<string, string> = { "x-finapp": "1" }) => {
    const r = await fetch(base + path, { method, headers, ...(body === undefined ? {} : { body }) });
    return { status: r.status, body: (await r.json()) as unknown };
  };

  it("grava o texto, anexa, abre, remove e avisa da cópia", async () => {
    expect(await ask("", "POST", JSON.stringify({ txnId: 1, text: "garantia" }))).toMatchObject({ status: 200, body: [{ text: "garantia", txns: [1] }] });
    expect(await ask("/files?txnId=1&nome=nota%20a.pdf", "POST", "%PDF-1.4")).toMatchObject({ status: 200, body: [{ files: [{ id: 1, name: "nota a.pdf" }] }] });
    expect(added).toBe(1);
    expect(await ask("/files/1/open", "POST")).toMatchObject({ status: 200 });
    expect(opened).toEqual([expect.stringContaining(join(dir, "nota a-"))]);
    expect(await ask("/files/1/open", "POST")).toMatchObject({ status: 500, body: { error: expect.stringContaining("Ele está em") } });
    expect(await ask("/loose/1", "DELETE")).toMatchObject({ status: 400 });
    expect(await ask("/files/1", "DELETE")).toMatchObject({ status: 200, body: [{ text: "garantia", files: [] }] });
    expect(await ask("/files/1/open", "POST")).toMatchObject({ status: 404 });
  });

  it("recusa pedido de outra página, alvo errado, arquivo de outro tipo e grande demais", async () => {
    expect(await ask("/files?txnId=1&nome=a.pdf", "POST", "%PDF-1.4", {})).toMatchObject({ status: 403 });
    expect(await ask("/files/1/open", "POST", undefined, {})).toMatchObject({ status: 403 });
    for (const q of ["nome=a.pdf", "txnId=1&lineId=1&nome=a.pdf", "txnId=x&nome=a.pdf"]) expect(await ask(`/files?${q}`, "POST", "%PDF-1.4")).toMatchObject({ status: 400 });
    expect(await ask("", "POST", JSON.stringify({ txnId: 1 }))).toMatchObject({ status: 400 });
    expect(await ask("/files?txnId=1&nome=a.pdf", "POST", "MZ")).toMatchObject({ status: 400, body: { error: expect.stringContaining("PDF, JPG") } });
    expect(await ask("/files?txnId=1&nome=a.pdf", "POST", new Uint8Array(10 * 1024 * 1024 + 1))).toMatchObject({ status: 413 });
    expect(added).toBe(1);
  });
});

describe("pasta de entrada", () => {
  // ⚠️ Arquivo fictício, numa pasta temporária.
  const dir = mkdtempSync(join(tmpdir(), "finapp-inbox-"));
  writeFileSync(join(dir, "a b.csv"), "oi");
  const app = createApp(db, undefined, undefined, dir);
  let base = "";
  beforeAll(async () => {
    base = `http://127.0.0.1:${await listen(app, 0)}`;
  });
  afterAll(() => {
    app.close();
    rmSync(dir, { recursive: true });
  });

  it("lista e entrega o arquivo; o que não está nela dá 404", async () => {
    expect(await (await fetch(`${base}/api/inbox`)).json()).toEqual({ path: dir, files: [{ name: "a b.csv", modified: expect.any(Number) }] });
    expect(await (await fetch(`${base}/api/inbox/file?nome=a%20b.csv`)).text()).toBe("oi");
    expect((await fetch(`${base}/api/inbox/file?nome=..%2Ffinapp.db`)).status).toBe(404);
  });
});

// ⚠️ Páginas fictícias, numa pasta temporária.
describe("telas", () => {
  const dir = mkdtempSync(join(tmpdir(), "finapp-web-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<p>oi</p>");
  writeFileSync(join(dir, "assets", "index-A_b1.js"), "1");
  writeFileSync(join(dir, "segredo.js"), "2");
  const app = createApp(db, dir);
  let base = "";
  beforeAll(async () => {
    base = `http://127.0.0.1:${await listen(app, 0)}`;
  });
  afterAll(() => {
    app.close();
    rmSync(dir, { recursive: true });
  });

  it("entrega a página e os arquivos de assets, com o tipo certo", async () => {
    const page = await fetch(`${base}/`);
    expect([page.status, page.headers.get("content-type"), await page.text()]).toEqual([200, "text/html; charset=utf-8", "<p>oi</p>"]);
    expect((await fetch(`${base}/assets/index-A_b1.js`)).headers.get("content-type")).toBe("text/javascript; charset=utf-8");
  });
  it("nenhuma outra página pode abrir o app dentro dela", async () => {
    for (const path of ["/", "/assets/index-A_b1.js", "/api/health", "/nada"]) {
      expect((await fetch(base + path)).headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    }
  });
  it("dados respondem em /api; POST continua exigindo o cabeçalho", async () => {
    expect(await (await fetch(`${base}/api/health`)).json()).toEqual({ ok: true });
    expect((await fetch(`${base}/api/rates/refresh`, { method: "POST" })).status).toBe(403);
  });
  it("não sai da pasta de assets", async () => {
    for (const path of ["/assets/nada.js", "/assets/%2e%2e%2fsegredo.js", "/segredo.js", "/assets/"]) {
      expect((await fetch(base + path)).status).toBe(404);
    }
    const status = await new Promise((ok) => {
      const { port: p } = new URL(base);
      request({ host: "127.0.0.1", port: p, path: "/assets/../segredo.js" }, (r) => ok(r.resume().statusCode)).end();
    });
    expect(status).toBe(404);
  });
});

// ⚠️ DADOS FICTÍCIOS (ano 2099).
describe("serviços com a mesma função", () => {
  const store = openStore(":memory:");
  const cat = findCategory("expense", "Software e IA").id;
  const row = (description: string) => ({
    account: "Cartão", date: "2099-01-05", cashDate: "2099-01-28", amount: money("987.65", "BRL"), description, categoryId: cat, installment: null,
  });
  let answer: () => unknown = () => ({ grupos: [] });
  let asked: unknown = null;
  const app = createApp(store, undefined, async (services) => {
    asked = services;
    return answer();
  });
  let own = 0;
  const post = (headers: Record<string, string> = { "x-finapp": "1" }) => fetch(`http://127.0.0.1:${own}/services/similar`, { method: "POST", headers });
  beforeAll(async () => {
    own = await listen(app, 0);
  });
  afterAll(() => {
    app.close();
  });

  it("sem o que comparar, nem chama o modelo; sem cabeçalho do app, recusa", async () => {
    expect((await post({})).status).toBe(403);
    expect(await (await post()).json()).toEqual({ compared: 0, groups: [] });
    expect(asked).toBeNull();
  });
  it("devolve os grupos; erro do modelo vira mensagem sem dados", async () => {
    putTransactions(store, [row("Alfa"), row("Beta")]);
    answer = () => ({ grupos: [{ itens: ["Alfa", "Beta"], funcao: "arquivos", pergunta: "usa os dois?" }] });
    expect(await (await post()).json()).toMatchObject({ compared: 2, groups: [{ reason: "arquivos", services: [{ amount: "987.65" }, {}] }] });
    answer = () => {
      throw new Error("Alfa 987.65");
    };
    const r = await post();
    expect(r.status).toBe(502);
    expect(await r.text()).not.toMatch(/Alfa|987/);
  });
});

describe("pedidos que dão errado", () => {
  // ⚠️ DADOS FICTÍCIOS.
  const post = (path: string, body: unknown) => call("127.0.0.1", "POST", path, body, APP);
  afterEach(() => vi.unstubAllGlobals());

  it("marcadores: cria, marca, lista e apaga; pedido errado é recusado", async () => {
    const tag = (await post("/tags", { id: null, name: "Viagem Fictícia" })).json as { id: number };
    expect(await post("/tags", { id: null, name: "viagem ficticia" })).toMatchObject({ status: 400, json: { error: expect.stringMatching(/Já existe/) } });
    for (const [path, body] of [
      ["/tags", { name: "X" }], ["/tags", { id: 99_999, name: "X" }], ["/transactions/tag", { marks: [] }], ["/transactions/tag", { marks: [null] }], ["/transactions/tag", { marks: [{ id: 99_999, tagId: tag.id }] }],
      ["/statements/tag", { id: 1 }], ["/statements/tag", { id: 99_999, tagId: null }],
    ] as const) expect([path, (await post(path, body)).status]).toEqual([path, 400]);
    expect((await call("127.0.0.1", "GET", "/tags")).json).toMatchObject([{ id: tag.id, name: "Viagem Fictícia", totals: [], entries: [] }]);
    expect((await call("127.0.0.1", "DELETE", `/tags/${tag.id}`)).status).toBe(403); // sem o cabeçalho do app
    expect((await call("127.0.0.1", "DELETE", `/tags/${tag.id}`, undefined, APP)).status).toBe(200);
    expect((await call("127.0.0.1", "DELETE", `/tags/${tag.id}`, undefined, APP)).status).toBe(400);
    expect((await call("127.0.0.1", "GET", "/tags")).json).toEqual([]);
  });

  it("pedido incompleto ou que não é JSON é recusado com explicação", async () => {
    for (const [path, body, message] of [
      ["/institutions", { name: "X" }, /name e kind/], ["/categories", { name: "X" }, /nome e grupo/], ["/investments", {}, /nome é obrigatório/],
      ["/transactions/category", { ids: [] }, /ids e categoryId/], ["/transactions/category", { ids: [999_999], categoryId: "nada" }, /./],
      ["/allocation", {}, /Faltaram/], ["/institutions", Buffer.from("{"), /^requisição inválida$/],
    ] as const) expect(await post(path, body)).toMatchObject({ status: 400, json: { error: expect.stringMatching(message) } });
  });

  it("arquivo ilegível: diz que não reconheceu, sem gravar", async () => {
    const pdf = Buffer.from("%PDF-1.7 quebrado");
    expect(await post("/import/statement?confirmar=1", pdf)).toMatchObject({ status: 400, json: { error: expect.stringMatching(/^arquivo não reconhecido/) } });
    expect(await post("/import/invoice?nome=x.pdf&confirmar=1", pdf)).toMatchObject({ status: 400, json: { error: expect.stringMatching(/^fatura não reconhecida/) } });
  });

  it("arquivo acima de 25 MB é recusado com explicação", async () => {
    const huge = Buffer.alloc(25 * 1024 * 1024 + 1);
    for (const path of ["/import/statement", "/import/invoice?nome=x.csv"]) expect(await post(path, huge)).toMatchObject({ status: 413, json: { error: expect.stringMatching(/25 MB/) } });
  });

  it("a mesma fatura duas vezes é avisada como repetida", async () => {
    const csv = Buffer.from("Data;Estabelecimento;Portador;Valor;Parcela\n05/01/2095;LOJA;FULANO;R$ 1,00;-\n");
    const path = "/import/invoice?nome=Fatura2095-01-10.csv&confirmar=1";
    expect((await post(path, csv)).json).toMatchObject({ status: "imported" });
    expect((await post(path, csv)).json).toMatchObject({ status: "duplicate" });
  });

  it("Banco Central, B3 e CVM fora do ar: avisa e mantém o que já estava gravado", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("sem rede")));
    await post("/fiis", { ticker: "TEST11", follow: true });
    const before = [(await call("127.0.0.1", "GET", "/rates")).json, (await call("127.0.0.1", "GET", "/fiis")).json];
    expect(await post("/rates/refresh", undefined)).toMatchObject({ status: 502, json: { error: expect.stringMatching(/Banco Central/) } });
    expect(await post("/fiis/refresh", undefined)).toMatchObject({ status: 502, json: { error: expect.stringMatching(/B3 e da CVM/) } });
    expect([(await call("127.0.0.1", "GET", "/rates")).json, (await call("127.0.0.1", "GET", "/fiis")).json]).toEqual(before);
    await post("/stocks", { ticker: "TEST3", follow: true });
    expect(await post("/stocks/refresh", undefined)).toMatchObject({ status: 502, json: { error: expect.stringMatching(/B3 e da CVM/) } });
    await post("/stocks", { ticker: "TEST3", follow: false });
    await post("/fiis", { ticker: "TEST11", follow: false });
  });

  it("sem fundo na lista, atualizar não busca nada na internet", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    for (const path of ["/fiis/refresh", "/stocks/refresh"]) expect(await post(path, undefined)).toEqual({ status: 200, json: { rows: [], missing: [] } });
    expect(fetched).not.toHaveBeenCalled();
  });

  it("Banco Central respondendo: devolve as taxas gravadas", async () => {
    vi.stubGlobal("fetch", async (url: string) => new Response(JSON.stringify(url.includes("Expectativas") ? { value: [{ Data: "2020-01-03", DataReferencia: "2020", Mediana: 3.5 }] } : url.includes("sgs.4391/") ? [{ data: "01/01/2020", valor: "1.16" }] : [])));
    expect(await post("/rates/refresh", undefined)).toMatchObject({ status: 200, json: [{ month: "2020-01", cdi: "1.16" }] });
  });

  it("erro inesperado no banco vira mensagem genérica, sem detalhe", async () => {
    const broken = openStore(":memory:");
    const app = createApp(broken);
    const own = await listen(app, 0);
    broken.close();
    const rule = { categoryId: findCategory("expense", "Energia").id, from: "2099-01", to: "2099-12", amount: "10.00", variable: false, adjusts: false };
    try {
      for (const [path, body] of [
        ["/categories", { kind: "expense", group: "Casa", name: "Segredo", fixed: false, cuttable: true, tax: null }], ["/investments", { name: "Segredo", locked: false, goals: {} }],
        ["/transactions/category", { ids: [1], categoryId: rule.categoryId }], ["/transactions/parts", { id: 1, parts: [] }], ["/rules", { id: null, ...rule }],
        ["/upcoming/day", { categoryId: rule.categoryId, day: 10, account: null }], ["/goals", { goals: [{ target: "", amount: "500.00" }] }],
        ["/liquidity", { terms: [{ account: "Segredo", asset: "Fundo X", term: "31c" }] }], ["/reserve", { months: 6, sources: [] }], ["/retirement", { birth: null, state: null, stopAge: 60, untilAge: null, monthly: null, spending: null, income: null, pension: null, pensionAge: null, rates: [null, null, null], excluded: [], changes: [], objectives: [] }], ["/allocation", { classes: [], goals: [] }],
        ["/protection", NO_PROTECTION], ["/tax-return/2099", NO_TAX_RETURN], ["/fiis", { ticker: "TEST11", follow: true }], ["/debts", { name: "Segredo", start: "2020-01-01", first: "2099-02-10", count: 2, amount: "100.00", paid: 0 }],
      ] as const) {
        const r = await fetch(`http://127.0.0.1:${own}${path}`, { method: "POST", headers: APP, body: JSON.stringify(body) });
        expect([path, r.status, await r.json()]).toEqual([path, 400, { error: "requisição inválida" }]);
      }
    } finally {
      app.close();
    }
  });
});
