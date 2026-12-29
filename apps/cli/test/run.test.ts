import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "@finapp/store";
import { describe, expect, it } from "vitest";
import { run } from "../src/run.js";

async function capture(args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(args, (l) => out.push(l), (l) => err.push(l));
  return { code, out: out.join("\n"), err: err.join("\n") };
}

describe("fin", () => {
  it("--version imprime a versão do package.json", async () => {
    const r = await capture(["--version"]);
    expect(r).toEqual({ code: 0, out: "0.0.0", err: "" });
  });

  it("comando desconhecido sai com código 1", async () => {
    const r = await capture(["nada"]);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/desconhecido/);
  });
});

describe("banco inexistente", () => {
  // ⚠️ DADOS FICTÍCIOS (ano 2099).
  const dir = mkdtempSync(join(tmpdir(), "fin-test-"));
  const db = join(dir, "nao-existe.db");

  it("consultar ou definir com o caminho errado dá erro e não cria o arquivo", async () => {
    for (const args of [["grade", "2099"], ["definir", "Energia", "2099-01", "1,00", "--confirmar"]]) {
      const r = await capture([...args, "--db", db]);
      expect([r.code, r.err]).toEqual([1, expect.stringMatching(/banco não encontrado/)]);
    }
    expect(existsSync(db)).toBe(false);
  });
});

describe("fin definir + grade + congelar-orcado", () => {
  // ⚠️ DADOS FICTÍCIOS (ano 2099), em pasta temporária: testam o fluxo prévia → gravação.
  const db = join(mkdtempSync(join(tmpdir(), "fin-test-")), "test.db");
  openStore(db).close();
  const energia = ["definir", "Energia", "2099-01", "2,50", "--db", db];

  it("sem --confirmar mostra a prévia e não grava", async () => {
    expect((await capture(energia)).out).toMatch(/nada foi gravado/);
    expect((await capture(["grade", "2099", "--db", db])).out).not.toMatch(/Energia/);
  });

  it("com --confirmar grava; a grade mostra valores e vazio como —", async () => {
    expect((await capture([...energia, "--confirmar"])).out).toMatch(/Gravado/);
    expect((await capture(["grade", "2099", "--db", db])).out).toMatch(/Habitação › Energia\s+2,50\*\s+—/); // * = projetado
  });

  it("congelar-orcado: prévia, grava a projeção uma vez e recusa de novo", async () => {
    const prev = (await capture(["congelar-orcado", "2099", "--db", db])).out;
    expect(prev).toMatch(/Orçado de 2099: 1 valores projetados/);
    expect(prev).toMatch(/nada foi gravado/);
    expect((await capture(["congelar-orcado", "2099", "--db", db, "--confirmar"])).out).toMatch(/Congelado/);
    expect((await capture(["congelar-orcado", "2099", "--db", db, "--confirmar"])).out).toMatch(/já congelado/);
    expect((await capture(["congelar-orcado", "2098", "--db", db])).out).toMatch(/Nenhum valor projetado/);
  });
});
