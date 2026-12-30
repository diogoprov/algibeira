import { existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { Server } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { openStore } from "@finapp/store";

// ⚠️ Banco vazio em pasta temporária. Com FINAPP_DB, a cópia nunca vai para a nuvem.
const opened: Server[] = [];
async function start(dbPath: string) {
  vi.stubEnv("FINAPP_DB", dbPath);
  vi.stubEnv("FINAPP_PORT", "0");
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const listen = vi.spyOn(Server.prototype, "listen");
  vi.resetModules();
  await import("../src/main.js");
  opened.push(...(listen.mock.contexts as Server[]));
  const address = /http:\/\/\S+/.exec(String(log.mock.calls[0]))![0];
  return { address, errors: error.mock.calls.flat() };
}
afterEach(() => {
  for (const server of opened.splice(0)) server.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it("abre só neste computador, guarda a cópia do dia e não mostra aviso", async () => {
  const dir = mkdtempSync(join(tmpdir(), "finapp-main-"));
  openStore(join(dir, "t.db")).close();
  const { address, errors } = await start(join(dir, "t.db"));
  expect(new URL(address).hostname).toBe("127.0.0.1");
  expect(readdirSync(join(dir, "backup"))).toEqual([expect.stringMatching(/^auto-\d{4}-\d{2}-\d{2}\.db$/)]);
  expect(await (await fetch(`${address}/backup`)).json()).toEqual({ failed: [] });
  expect(errors).toEqual([]);
});

it("sem conseguir guardar a cópia, abre mesmo assim e avisa", async () => {
  const dir = mkdtempSync(join(tmpdir(), "finapp-main-"));
  openStore(join(dir, "t.db")).close();
  writeFileSync(join(dir, "backup"), "um arquivo no lugar da pasta");
  const { address, errors } = await start(join(dir, "t.db"));
  expect(await (await fetch(`${address}/backup`)).json()).toEqual({ failed: ["local"] });
  expect(errors).toEqual([expect.stringMatching(/cópia de segurança/)]);
  expect(existsSync(join(dir, "t.db"))).toBe(true);
});
