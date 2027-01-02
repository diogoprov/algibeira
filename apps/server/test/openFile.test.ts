import { expect, it } from "vitest";
import { openFile } from "../src/openFile.js";

it("abre no programa do sistema, com o caminho inteiro num argumento só", async () => {
  const calls: unknown[] = [];
  const exec = async (command: string, args: string[]) => void calls.push([command, ...args]);
  for (const platform of ["darwin", "win32", "linux"]) await openFile("/pasta x/a; b.pdf", platform, exec);
  expect(calls).toEqual([["open", "/pasta x/a; b.pdf"], ["rundll32", "url.dll,FileProtocolHandler", "/pasta x/a; b.pdf"], ["xdg-open", "/pasta x/a; b.pdf"]]);
});
