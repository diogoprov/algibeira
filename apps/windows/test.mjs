// Abre o FinApp.exe de verdade e confere a janela. Uso, no Windows: node apps/windows/test.mjs <pasta com FinApp.exe>
// O teste fala com a janela pela porta 9333, que o release.yml abre pelo registro.
/* global console, fetch, process, setTimeout, WebSocket */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const exe = join(process.argv[2], "FinApp.exe");
const db = join(mkdtempSync(join(tmpdir(), "finapp-janela-")), "FinApp", "finapp.db"); // banco novo e vazio
const env = { ...process.env, FINAPP_DB: db };
const open = () => {
  const app = spawn(exe, { env });
  app.exited = new Promise((r) => app.once("exit", r));
  return app;
};
async function until(what, check) {
  for (const end = Date.now() + 30_000; Date.now() < end; await new Promise((r) => setTimeout(r, 250))) {
    const value = await check().catch(() => null);
    if (value) return value;
  }
  throw new Error(`Passou do tempo: ${what}`);
}
const page = () => until("a janela mostrar o app", async () =>
  (await (await fetch("http://127.0.0.1:9333/json")).json()).find((p) => p.type === "page" && /^http:\/\/127\.0\.0\.1:\d+\/$/.test(p.url)));
const alive = (url) => fetch(url).then(() => true, () => false);

async function evaluate(target, expression) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ok, no) => { socket.onopen = ok; socket.onerror = no; });
  const answer = new Promise((ok) => { socket.onmessage = (m) => ok(JSON.parse(m.data)); });
  socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression } }));
  const { result } = await answer;
  socket.close();
  return result.result.value;
}

let app = open();
let target = await page();
await until("o Início", async () => (await evaluate(target, "document.body.innerText")).includes("Vamos começar"));
assert.ok(existsSync(db), "o banco foi criado");
console.log("ok: a janela abre o Início");

const second = open();
assert.equal(await Promise.race([second.exited, new Promise((r) => setTimeout(r, 15_000, "aberta"))]), 0);
console.log("ok: abrir de novo não cria outra janela");

await evaluate(target, "location.href = 'https://example.com/'; window.open('https://example.com/')");
await new Promise((r) => setTimeout(r, 2000));
const pages = (await (await fetch("http://127.0.0.1:9333/json")).json()).filter((p) => p.type === "page");
assert.deepEqual(pages.map((p) => p.url), [target.url]);
console.log("ok: a janela não sai do app");

await evaluate(target, "Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob(['ok'])), download: 'finapp-teste.ics' }).click()");
await until("o arquivo gerado pela tela ser salvo", async () => existsSync(join(homedir(), "Downloads", "finapp-teste.ics")));
console.log("ok: a janela salva o arquivo do calendário");

execFileSync("taskkill", ["/PID", String(app.pid)]); // pede para fechar, como o X da janela
assert.equal(await app.exited, 0);
await until("o servidor sair ao fechar", async () => !(await alive(target.url)));
console.log("ok: fechar a janela desliga o servidor");

app = open();
target = await page();
execFileSync("taskkill", ["/F", "/PID", String(app.pid)]);
await until("o servidor sair numa queda", async () => !(await alive(target.url)));
console.log("ok: o servidor sai mesmo se o app cair");
