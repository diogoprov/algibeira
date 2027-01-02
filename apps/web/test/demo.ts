import { mkdtempSync } from "node:fs";
import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { expect, vi } from "vitest";
import { findCategory, money, newDebt } from "@finapp/core";
import {
  addAccount, openStore, saveAllocation, saveDebt, saveDueDay, saveGoals, saveRules, setAccountReturns, setAssetValue, setManualCell,
} from "@finapp/store";
import { createApp, listen } from "../../server/src/server.js";
import { putTransactions } from "../../../packages/store/test/helpers.js";

// O app num navegador simulado, com o servidor de verdade e um banco em memória. Todos os dados são fictícios e redondos,
// para dar para conferir a conta de cabeça: por mês, entram 5.000 e saem 1.500 + 200 + 800 + 100 = 2.600; sobram 2.400.

export const WAIT = { timeout: 10_000 };
export const E = (name: string) => findCategory("expense", name)!.id;
export const I = (name: string) => findCategory("income", name)!.id;
const realFetch = globalThis.fetch;
let App: () => React.ReactNode;
let server: Server;
export const opened: string[] = []; // anexos que a tela mandou abrir no programa do sistema

// Liga o servidor com um banco novo, cheio ou vazio. Chame `stop` no fim.
export async function start(filled = true): Promise<{ db: DatabaseSync; inbox: string; attachments: string }> {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-15T15:00:00Z") });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => undefined }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("Blob", NodeBlob); // os do jsdom não passam pelo fetch do Node
  vi.stubGlobal("File", NodeFile);
  window.scrollTo = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
  const db = openStore(":memory:");
  if (filled) seed(db);
  const inbox = mkdtempSync(join(tmpdir(), "finapp-entrada-"));
  const attachments = join(mkdtempSync(join(tmpdir(), "finapp-anexos-")), "anexos");
  opened.length = 0;
  server = createApp(db, undefined, undefined, inbox, [], { dir: attachments, open: async (path) => void opened.push(path) });
  const port = await listen(server, 0);
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => realFetch(`http://127.0.0.1:${port}${path.replace(/^\/api/, "")}`, init));
  ({ App } = await import("../src/App")); // só agora: o App lê a data e o modo do sistema ao carregar
  return { db, inbox, attachments };
}
export function stop(): void {
  cleanup();
  server.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
}

function seed(db: DatabaseSync) {
  const put = (category: string, m: number, amount: string) => setManualCell(db, { category, month: `2026-${String(m).padStart(2, "0")}`, amount }, true);
  const buy = (m: number, description: string, category: string, amount: string) => ({
    account: "Cartão Exemplo", date: m === 1 ? "2025-12-20" : `2026-${String(m - 1).padStart(2, "0")}-20`, cashDate: `2026-${String(m).padStart(2, "0")}-10`,
    amount: money(amount, "BRL"), description, categoryId: E(category), installment: null,
  });
  addAccount(db, "Conta Teste", { locked: false, goals: { 2026: "4,00" } });
  for (let m = 1; m <= 12; m++) {
    put(I("Salário"), m, "5000.00");
    put(E("Aluguel"), m, "1500.00");
    put(E("Energia"), m, "200.00");
    put("investBalance/Investimentos/Conta Teste", m, `${10000 + 1000 * m}.00`);
    put("investContribution/Investimentos/Conta Teste", m, "900.00");
  }
  putTransactions(db, Array.from({ length: 12 }, (_, i) => [buy(i + 1, "Mercado Teste", "Supermercado", "800.00"), buy(i + 1, "Restaurante Teste", "Restaurantes", "100.00")]).flat());
  setAccountReturns(db, "Conta Teste", Array.from({ length: 11 }, (_, i) => ({ month: `2026-${String(i + 1).padStart(2, "0")}`, percent: "1,00" })), true);
  saveAllocation(db, { classes: [], goals: [{ className: "Renda Fixa", percent: "100" }] });
  saveDebt(db, newDebt("teste", { name: "Empréstimo Teste", start: "2026-06-10", first: "2026-07-10", count: 12, amount: "300.00", paid: 6 }, "2026-12-15"));
  setAssetValue(db, "Carro Teste", "2026-12-01", "40.000,00", true);
  saveGoals(db, [{ target: "", amount: "3000.00" }]);
  saveRules(db, [[I("Salário"), "5000.00"], [E("Aluguel"), "1500.00"], [E("Supermercado"), "800.00"]].map(([categoryId, amount]) => ({ categoryId: categoryId!, from: "2027-01", to: "2028-12", amount: amount!, variable: false, adjusts: false })));
  // Um fundo imobiliário inventado: preço 100, valor patrimonial 125 e 1,00 por mês.
  const asset = db.prepare("INSERT INTO holding (account, month, as_of, name, value, currency, import_batch_id) VALUES ('Conta Teste', '2026-12', '2026-12-14', ?, ?, 'BRL', ?)");
  const { id: batch } = db.prepare("SELECT id FROM import_batch").get() as { id: number };
  asset.run("TEST11 · Fundos Imobiliários", "4000.00", batch);
  asset.run("Título Teste", "18000.00", batch);
  db.prepare("INSERT INTO setting (name, value) VALUES ('fii-data/TEST11', ?)").run(JSON.stringify({
    ticker: "TEST11", name: "FUNDO FICTICIO", priceDate: "2026-12-14", price: "100.00", priceYearAgo: "100.00", navs: [{ month: "2026-11", value: "125.00" }],
    payments: Array.from({ length: 12 }, (_, i) => ({ id: i + 1, date: i === 0 ? "2025-12-20" : `2026-${String(i).padStart(2, "0")}-20`, amount: "1.00" })),
  }));
  // Uma ação inventada: P/VP 2,00 = P/L 10,00 × 20% de lucro sobre o patrimônio; metade do lucro vira dividendo.
  asset.run("TEST3 · Ações", "0.00", batch);
  db.prepare("INSERT INTO setting (name, value) VALUES ('stock-data/TEST3', ?)").run(JSON.stringify({
    ticker: "TEST3", company: "EMPRESA FICTICIA", sector: "Setor Teste", price: "20.00", priceDate: "2026-12-14", until: "2026-09-30", issue: null,
    equity: "1000.00", profit: "200.00", pvp: "2.00", pl: "10.00", roe: "20.0", dividends: "100.00", yield: "5.0", payout: "50", peers: { count: 8, pvp: "1.00", pl: "10.20", roe: "9.0" },
  }));
  // Conta corrente: 1.000 no começo de novembro, 3.400 no fim dele e 7.450 em 14/12, com um Pix que ainda não está em nenhuma categoria.
  const statement = db.prepare("INSERT INTO statement (account, holder, from_date, to_date, opening_balance, import_batch_id) VALUES ('Conta Exemplo', NULL, ?, ?, ?, ?)");
  statement.run("2026-11-01", "2026-11-30", "1000.00", batch);
  statement.run("2026-12-01", "2026-12-14", "3400.00", batch);
  const line = db.prepare("INSERT INTO statement_line (account, date, amount, description, dedupe_key, import_batch_id) VALUES ('Conta Exemplo', ?, ?, ?, ?, ?)");
  const lines: [string, string, string][] = [
    ["2026-11-05", "5000.00", "Salário Teste"], ["2026-11-10", "-900.00", "Pagamento de fatura Cartão Exemplo"], ["2026-11-12", "-200.00", "Débito Energia Teste"],
    ["2026-11-20", "-1500.00", "Pix Imobiliária Teste"], ["2026-12-05", "5000.00", "Salário Teste"], ["2026-12-10", "-900.00", "Pagamento de fatura Cartão Exemplo"],
    ["2026-12-11", "-50.00", "Pix Desconhecido Teste"],
  ];
  for (const [i, [date, amount, description]] of lines.entries()) line.run(date, amount, description, `teste-${i}`, batch);
  db.prepare("INSERT INTO invoice (account, due_date, total, import_batch_id) VALUES ('Cartão Exemplo', '2026-12-10', '900.00', ?)").run(batch);
  saveDueDay(db, { categoryId: E("Aluguel"), day: 20, account: "Conta Exemplo" });
}

// Abre o app no endereço e devolve a parte principal da tela.
export async function open(hash: string): Promise<HTMLElement> {
  location.hash = hash;
  render(createElement(App));
  return screen.getByRole("main");
}
// Espera o cartão com este título aparecer com o texto pedido, e devolve o cartão.
export async function card(title: string | RegExp, ...texts: string[]): Promise<HTMLElement> {
  return waitFor(() => {
    const box = screen.getByRole("heading", { name: title }).closest<HTMLElement>("section, details, form")!;
    for (const text of texts) expect(box.textContent).toContain(text);
    return box;
  }, WAIT);
}
export const shows = (text: string) => waitFor(() => expect(screen.getByRole("main").textContent).toContain(text), WAIT);
// Vai a uma tela pelo menu: abre o grupo dela, se estiver fechado, e clica.
export function goTo(screenName: string) {
  const item = within(screen.getByRole("navigation", { name: "Tela" })).getByRole("button", { name: screenName, hidden: true });
  const group = item.parentElement!.previousElementSibling!;
  if (group.getAttribute("aria-expanded") === "false") fireEvent.click(group);
  fireEvent.click(within(item.parentElement!).getByRole("button", { name: screenName }));
}
export const click = (name: string | RegExp, role = "button") => fireEvent.click(screen.getByRole(role, { name }));
