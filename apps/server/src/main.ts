import { fileURLToPath } from "node:url";
import { attachmentsDir, cloudBackup, copyAttachments, copyBackup, dailyBackup, defaultDbPath, inboxDir, openStore, upgradeBackup } from "@finapp/store";
import { openFile } from "./openFile.js";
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
  failedBackups.push("local");
  console.error("Não consegui fazer a cópia de segurança de hoje."); // o app abre mesmo assim
}
// Só o banco padrão vai para a nuvem; um banco de teste (FINAPP_DB) nunca.
const cloud = process.env.FINAPP_DB ? null : cloudBackup();
const attachments = attachmentsDir(dbPath);
// Uma cópia por vez: dois anexos seguidos não disputam o mesmo arquivo.
let copying = Promise.resolve();
function copyToCloud(): void {
  if (!cloud) return;
  copying = copying.then(() => copyAttachments(attachments, cloud.folder)).then(
    () => {
      const failed = failedBackups.indexOf("attachments");
      if (failed >= 0) failedBackups.splice(failed, 1);
    },
    () => {
      if (!failedBackups.includes("attachments")) failedBackups.push("attachments");
      console.error("Não consegui levar os anexos para a nuvem.");
    },
  );
}
const server = createApp(
  openStore(dbPath), fileURLToPath(new URL("../../web/dist", import.meta.url)), undefined, inboxDir(dbPath), failedBackups,
  { dir: attachments, open: openFile, added: copyToCloud },
);
const actual = await listen(server, port);
// Aberto pelo app do Mac: quando ele fecha (ou cai), a entrada padrão termina e o servidor sai junto.
if (process.env.FINAPP_EXIT_WITH_PARENT) process.stdin.on("end", () => process.exit(0)).resume();
console.log(`No Fim das Contas em http://${HOST}:${actual}`);
copyToCloud();
if (copy && cloud) {
  copyBackup(copy, cloud.folder).catch(() => {
    failedBackups.push(cloud.place);
    console.error("Não consegui levar a cópia de hoje para a nuvem.");
  });
}
