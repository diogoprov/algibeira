import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { access, copyFile, mkdir, rename } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { today } from "@finapp/core";
import { SCHEMA_VERSION } from "./schema.js";

// Uma cópia do banco por dia, em backup/ ao lado dele, antes de qualquer migração. Nada é apagado.
// Devolve o caminho da cópia do dia, ou null se ainda não há banco.
export function dailyBackup(dbPath: string, day = today()): string | null {
  const target = join(dirname(dbPath), "backup", `auto-${day}.db`);
  if (!existsSync(dbPath)) return null;
  if (existsSync(target)) return target;
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    writeCopy(db, target);
  } finally {
    db.close();
  }
  return target;
}

function writeCopy(db: DatabaseSync, target: string): void {
  mkdirSync(dirname(target), { recursive: true });
  const partial = `${target}.parcial`;
  rmSync(partial, { force: true }); // sobra de uma cópia interrompida
  db.prepare("VACUUM INTO ?").run(partial);
  renameSync(partial, target); // só aparece com o nome final quando está completa
}

// Cópia do banco como está, se abrir com openStore for mudar o formato dele. À parte da cópia do dia,
// que pode ter sido feita antes das últimas gravações.
export function upgradeBackup(dbPath: string): void {
  if (!existsSync(dbPath)) return;
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const { user_version: version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
    if (version >= SCHEMA_VERSION || !db.prepare("SELECT 1 FROM sqlite_master LIMIT 1").get()) return;
    const now = new Date().toLocaleString("sv-SE").replace(/\D/g, ""); // AAAAMMDDHHMMSS
    writeCopy(db, join(dirname(dbPath), "backup", `formato-${version}-${now}.db`));
  } finally {
    db.close();
  }
}

export interface CloudBackup {
  place: "icloud" | "onedrive";
  folder: string;
}

// Pasta da nuvem que o sistema já sincroniza; null = nenhuma. No Windows, só o OneDrive pessoal: a variável
// OneDrive, sem sufixo, pode apontar para a conta do trabalho.
export function cloudBackup(platform: string = process.platform, env: NodeJS.ProcessEnv = process.env): CloudBackup | null {
  if (platform === "darwin") return { place: "icloud", folder: join(homedir(), "Library/Mobile Documents/com~apple~CloudDocs/FinApp") };
  if (platform === "win32" && env.OneDriveConsumer) return { place: "onedrive", folder: join(env.OneDriveConsumer, "FinApp") };
  return null;
}

// Leva a cópia do dia para a pasta da nuvem, se ainda não estiver lá. Sem a pasta de cima
// (nuvem desligada), não faz nada, em vez de criar uma pasta que ninguém sincroniza. Assíncrona porque
// o macOS pode parar aqui para pedir permissão, e as telas não podem travar junto.
export async function copyBackup(copy: string, folder: string): Promise<void> {
  try {
    await access(dirname(folder));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
    throw e;
  }
  await mkdir(folder, { recursive: true });
  const target = join(folder, basename(copy));
  if (await access(target).then(() => true, () => false)) return;
  await copyFile(copy, `${target}.parcial`);
  await rename(`${target}.parcial`, target);
}
