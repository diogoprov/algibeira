import { fileURLToPath } from "node:url";
import { copyBackup, dailyBackup, defaultDbPath, ICLOUD_BACKUP, inboxDir, openStore, upgradeBackup } from "@finapp/store";
import { type BackupPlace, createApp, HOST, listen } from "./server.js";

const dbPath = defaultDbPath();
const port = Number(process.env.FINAPP_PORT ?? 4317);

// O app do Mac não mostra o terminal: o Início também avisa.
const failedBackups: BackupPlace[] = [];
let copy: string | null = null;
try {
  copy = dailyBackup(dbPath);
  upgradeBackup(dbPath);
} catch {
  failedBackups.push("mac");
  console.error("Não consegui fazer a cópia de segurança de hoje."); // o app abre mesmo assim
}
const server = createApp(openStore(dbPath), fileURLToPath(new URL("../../web/dist", import.meta.url)), undefined, inboxDir(dbPath), failedBackups);
const actual = await listen(server, port);
// Aberto pelo FinApp.app: quando ele fecha (ou cai), a entrada padrão termina e o servidor sai junto.
if (process.env.FINAPP_EXIT_WITH_PARENT) process.stdin.on("end", () => process.exit(0)).resume();
console.log(`FinApp em http://${HOST}:${actual}`);
// Só o banco padrão vai para o iCloud; um banco de teste (FINAPP_DB) nunca.
if (copy && !process.env.FINAPP_DB) {
  copyBackup(copy, ICLOUD_BACKUP).catch(() => {
    failedBackups.push("icloud");
    console.error("Não consegui levar a cópia de hoje para o iCloud.");
  });
}
