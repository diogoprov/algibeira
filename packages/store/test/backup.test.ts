import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vitest";
import { cloudBackup, copyBackup, dailyBackup, upgradeBackup } from "../src/backup.js";
import { addInstitution, listInstitutions } from "../src/index.js";
import { openStore } from "../src/schema.js";
import { saveTheme } from "../src/theme.js";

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
  const copied = openStore(copy);
  expect(listInstitutions(copied)).toEqual(listInstitutions(db));
  copied.close(); // o Windows não apaga arquivo em uso
  writeFileSync(copy, "não refazer");
  expect(dailyBackup(path, "2099-01-01")).toBe(copy);
  expect(readFileSync(copy, "utf8")).toBe("não refazer");
  writeFileSync(join(dir, "backup", "auto-2099-01-02.db.parcial"), "lixo");
  dailyBackup(path, "2099-01-02");
  expect(readdirSync(join(dir, "backup")).filter((f) => f.endsWith(".db"))).toEqual(["auto-2099-01-01.db", "auto-2099-01-02.db"]);
  db.close();
});

it("leva a cópia para outra pasta uma vez só; sem a pasta de cima (iCloud desligado), não faz nada", async () => {
  const copy = join(dir, "auto-2099-01-01.db");
  writeFileSync(copy, "um");
  await copyBackup(copy, join(dir, "nuvem"));
  writeFileSync(copy, "dois");
  await copyBackup(copy, join(dir, "nuvem"));
  expect(readdirSync(join(dir, "nuvem"))).toEqual(["auto-2099-01-01.db"]);
  expect(readFileSync(join(dir, "nuvem", "auto-2099-01-01.db"), "utf8")).toBe("um");
  await copyBackup(copy, join(dir, "sem-icloud", "FinApp"));
  expect(existsSync(join(dir, "sem-icloud"))).toBe(false);
});

it("nuvem: iCloud no Mac; no Windows, só o OneDrive pessoal, nunca o do trabalho", () => {
  expect(cloudBackup("darwin", {})).toMatchObject({ place: "icloud", folder: expect.stringMatching(/CloudDocs.FinApp$/) });
  const work = { OneDrive: "trabalho", OneDriveCommercial: "trabalho" };
  expect(cloudBackup("win32", { ...work, OneDriveConsumer: "pessoal" })).toEqual({ place: "onedrive", folder: join("pessoal", "FinApp") });
  expect(cloudBackup("win32", work)).toBeNull();
  expect(cloudBackup("linux", { OneDriveConsumer: "pessoal" })).toBeNull();
});

it("falha quando não consegue gravar a cópia", async () => {
  const path = join(dir, "x.db");
  openStore(path).close();
  writeFileSync(join(dir, "backup"), "um arquivo no lugar da pasta");
  expect(() => dailyBackup(path, "2099-01-01")).toThrow();
  mkdirSync(join(dir, "icloud"));
  writeFileSync(join(dir, "icloud", "FinApp"), "um arquivo no lugar da pasta");
  await expect(copyBackup(path, join(dir, "icloud", "FinApp"))).rejects.toThrow();
});

it("copia o banco antes de mudar o formato, mesmo com a cópia do dia já feita", () => {
  const path = join(dir, "x.db");
  upgradeBackup(path); // sem banco
  writeFileSync(path, "");
  upgradeBackup(path); // vazio: nada a perder
  const db = openStore(path);
  upgradeBackup(path); // formato atual
  expect(existsSync(join(dir, "backup"))).toBe(false);
  dailyBackup(path);
  addInstitution(db, "Banco Fictício", "bank"); // depois da cópia do dia
  db.exec("PRAGMA user_version = 24");
  db.close();
  upgradeBackup(path);
  const copies = readdirSync(join(dir, "backup")).filter((f) => f.startsWith("formato-24-"));
  expect(copies).toHaveLength(1);
  const copy = new DatabaseSync(join(dir, "backup", copies[0]!));
  expect(copy.prepare("PRAGMA user_version").get()).toEqual({ user_version: 24 });
  expect(copy.prepare("SELECT name FROM institution").all()).toEqual([{ name: "Banco Fictício" }]);
  copy.close();
});

// O passo a passo do README: apagar o banco e pôr a cópia no lugar, com o nome dele.
it("restaura: a cópia no lugar de um banco estragado traz tudo de volta e aceita gravar", () => {
  const path = join(dir, "x.db");
  const tables = (db: DatabaseSync) =>
    (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}"`).all()]);
  const db = openStore(path);
  addInstitution(db, "Banco Fictício", "bank");
  saveTheme(db, "dark");
  const before = tables(db);
  const copy = dailyBackup(path, "2099-01-01")!;
  db.close();
  writeFileSync(path, "estragado");
  const broken = new DatabaseSync(path); // não por openStore: o erro deixaria o arquivo em uso, e o Windows não o apagaria
  expect(() => broken.prepare("SELECT * FROM institution").all()).toThrow("not a database");
  broken.close();
  rmSync(path);
  copyFileSync(copy, path);
  const restored = openStore(path);
  expect(restored.prepare("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" });
  expect(tables(restored)).toEqual(before);
  addInstitution(restored, "Outro Banco Fictício", "bank");
  expect(listInstitutions(restored).map((i) => i.name)).toContain("Outro Banco Fictício");
  restored.close();
});
