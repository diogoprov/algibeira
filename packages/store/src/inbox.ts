import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

// Pasta de entrada: entrada/ ao lado do banco. O app só lê o que está nela; nunca muda, move ou apaga.
export const inboxDir = (dbPath: string): string => join(dirname(dbPath), "entrada");

export interface InboxFile {
  name: string;
  modified: number; // milissegundos
}

const MAX_SIZE = 25 * 1024 * 1024; // o mesmo limite da tela Importar

// Arquivos de banco soltos na pasta (subpastas, atalhos e ocultos ficam de fora) ainda não importados.
export async function listInbox(db: DatabaseSync, dir: string): Promise<InboxFile[]> {
  await mkdir(dir, { recursive: true });
  const imported = db.prepare("SELECT 1 FROM import_batch WHERE file_hash = ?");
  const entries = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isFile() && /^[^.].*\.(csv|ofx|pdf|xlsx)$/i.test(e.name) && !e.name.startsWith("~$"));
  const files = await Promise.all(entries.map(async ({ name }): Promise<InboxFile | null> => {
    try {
      const { size, mtimeMs } = await stat(join(dir, name));
      if (size === 0 || size > MAX_SIZE) return null;
      const hash = createHash("sha256").update(await readFile(join(dir, name))).digest("hex");
      return imported.get(hash) ? null : { name, modified: Math.floor(mtimeMs) };
    } catch {
      return null; // saiu da pasta ou não dá para ler: não derruba a lista
    }
  }));
  return files.filter((f) => f !== null).sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { numeric: true }));
}

// null = não está na lista. Só entrega o que ela mostra, para o nome não alcançar outra pasta.
export async function readInbox(db: DatabaseSync, dir: string, name: string): Promise<Buffer | null> {
  return (await listInbox(db, dir)).some((f) => f.name === name) ? readFile(join(dir, name)) : null;
}

// Caminho para mostrar na tela, com ~ no lugar da pasta do usuário.
export const shortPath = (path: string): string => (path.startsWith(`${homedir()}/`) ? `~${path.slice(homedir().length)}` : path);
