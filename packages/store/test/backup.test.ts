import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { copyBackup, dailyBackup } from "../src/backup.js";
import { addInstitution, listInstitutions } from "../src/index.js";
import { openStore } from "../src/schema.js";

let dir = "";
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), "finapp-backup-"))));
afterEach(() => rmSync(dir, { recursive: true }));

// ⚠️ DADOS FICTÍCIOS.
it("copia o banco uma vez por dia, mesmo com ele aberto e com sobra de cópia interrompida", () => {
  const path = join(dir, "x.db");
  expect(dailyBackup(path, "2099-01-01")).toBeNull(); // sem banco
  const db = openStore(path);
  addInstitution(db, "Banco Fictício", "bank");
  const copy = dailyBackup(path, "2099-01-01")!;
  expect(listInstitutions(openStore(copy))).toEqual(listInstitutions(db));
  writeFileSync(copy, "não refazer");
  expect(dailyBackup(path, "2099-01-01")).toBe(copy);
  expect(readFileSync(copy, "utf8")).toBe("não refazer");
  writeFileSync(join(dir, "backup", "auto-2099-01-02.db.parcial"), "lixo");
  dailyBackup(path, "2099-01-02");
  expect(readdirSync(join(dir, "backup")).filter((f) => f.endsWith(".db"))).toEqual(["auto-2099-01-01.db", "auto-2099-01-02.db"]);
});

it("leva a cópia para outra pasta uma vez só, e falha se a pasta de cima não existe", async () => {
  const copy = join(dir, "auto-2099-01-01.db");
  writeFileSync(copy, "um");
  await copyBackup(copy, join(dir, "nuvem"));
  writeFileSync(copy, "dois");
  await copyBackup(copy, join(dir, "nuvem"));
  expect(readdirSync(join(dir, "nuvem"))).toEqual(["auto-2099-01-01.db"]);
  expect(readFileSync(join(dir, "nuvem", "auto-2099-01-01.db"), "utf8")).toBe("um");
  await expect(copyBackup(copy, join(dir, "sem-icloud", "FinApp"))).rejects.toThrow();
  expect(existsSync(join(dir, "sem-icloud"))).toBe(false);
});
