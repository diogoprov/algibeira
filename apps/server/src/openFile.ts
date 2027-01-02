import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

// Mostra o arquivo no programa que o sistema usa para ele. O caminho vai como argumento, sem passar por um shell.
export async function openFile(path: string, platform: string = process.platform, exec: (command: string, args: string[]) => Promise<unknown> = run): Promise<void> {
  if (platform === "darwin") await exec("open", [path]);
  else if (platform === "win32") await exec("rundll32", ["url.dll,FileProtocolHandler", path]);
  else await exec("xdg-open", [path]);
}
