import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { access, copyFile, mkdir, rename } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { today } from "@finapp/core";

// Uma cópia do banco por dia, em backup/ ao lado dele, antes de qualquer migração. Nada é apagado.
// Devolve o caminho da cópia do dia, ou null se ainda não há banco.
export function dailyBackup(dbPath: string, day = today()): string | null {
  const target = join(dirname(dbPath), "backup", `auto-${day}.db`);
  if (!existsSync(dbPath)) return null;
  if (existsSync(target)) return target;
  mkdirSync(dirname(target), { recursive: true });
  const partial = `${target}.parcial`;
  rmSync(partial, { force: true }); // sobra de uma cópia interrompida
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    db.prepare("VACUUM INTO ?").run(partial);
  } finally {
    db.close();
  }
  renameSync(partial, target); // só aparece com o nome final quando está completa
  return target;
}

export const ICLOUD_BACKUP = join(homedir(), "Library/Mobile Documents/com~apple~CloudDocs/FinApp");

// Leva a cópia do dia para outra pasta (iCloud Drive), se ainda não estiver lá. Sem a pasta de cima
// (iCloud Drive desligado), não faz nada, em vez de criar uma pasta que ninguém sincroniza. Assíncrona porque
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
