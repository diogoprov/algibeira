import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { inboxDir, listInbox, readInbox } from "../src/inbox.js";
import { openStore } from "../src/schema.js";

// ⚠️ Arquivos fictícios, numa pasta temporária.
let base: string;
let dir: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "finapp-inbox-"));
  dir = inboxDir(join(base, "finapp.db"));
});
afterEach(() => rmSync(base, { recursive: true, force: true }));
const names = async (db = openStore(":memory:")) => (await listInbox(db, dir)).map((f) => f.name);

it("cria a pasta se ela não existe", async () => {
  expect(await names()).toEqual([]);
  expect(readdirSync(base)).toEqual(["entrada"]);
});

it("lista só arquivos de banco soltos na pasta, em ordem de nome", async () => {
  mkdirSync(join(dir, "antigos.pdf"), { recursive: true });
  writeFileSync(join(base, "segredo.csv"), "x");
  symlinkSync(join(base, "segredo.csv"), join(dir, "atalho.csv"));
  for (const n of ["b10.PDF", "b2.csv", "b3.ofx", "c.xlsx", "~$c.xlsx", ".oculto.csv", "nota.txt", "d.csv.crdownload"]) writeFileSync(join(dir, n), n);
  writeFileSync(join(dir, "vazio.csv"), "");
  expect(await names()).toEqual(["b2.csv", "b3.ofx", "b10.PDF", "c.xlsx"]);
});

it("arquivo já importado sai da lista pelo conteúdo, e o original fica como estava", async () => {
  const db = openStore(":memory:");
  mkdirSync(dir);
  writeFileSync(join(dir, "a.csv"), "conteudo");
  expect(await names(db)).toEqual(["a.csv"]);
  db.prepare("INSERT INTO import_batch (source, file_hash, imported_at, parsed_count, inserted_count, conflict_count) VALUES ('teste', ?, '2099-01-01', 0, 0, 0)")
    .run(createHash("sha256").update("conteudo").digest("hex"));
  expect(await names(db)).toEqual([]);
  expect(readFileSync(join(dir, "a.csv"), "utf8")).toBe("conteudo");
});

it("entrega só o que está na lista", async () => {
  const db = openStore(":memory:");
  mkdirSync(dir);
  writeFileSync(join(base, "finapp.csv"), "segredo");
  writeFileSync(join(dir, "a.csv"), "conteudo");
  expect((await readInbox(db, dir, "a.csv"))?.toString()).toBe("conteudo");
  expect(await readInbox(db, dir, "../finapp.csv")).toBeNull();
  expect(await readInbox(db, dir, join(base, "finapp.csv"))).toBeNull();
});
