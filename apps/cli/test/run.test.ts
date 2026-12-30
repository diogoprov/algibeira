import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { findCategory } from "@finapp/core";
import { addAccount, loadAssetValues, loadDebts, loadRules, openStore } from "@finapp/store";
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

  it("sem comando ou com --help, mostra todos os comandos", async () => {
    const help = await capture(["--help"]);
    expect(help.code).toBe(0);
    for (const command of ["definir", "rendimento", "divida", "bem", "planejar", "grade", "congelar-orcado"]) expect(help.out).toContain(`fin ${command}`);
    expect(await capture([])).toEqual(help);
  });

  it("comando incompleto sai com código 1 e diz o que falta", async () => {
    for (const [args, message] of [
      [["definir", "Energia"], /uso: fin definir/], [["rendimento", "XP"], /uso: fin rendimento/], [["bem", "Carro"], /uso: fin bem/],
      [["divida"], /informe o arquivo/], [["planejar"], /informe o arquivo/], [["grade", "x"], /informe o ano/], [["congelar-orcado"], /informe o ano/],
      [["grade", "2099", "--nada"], /--nada/],
    ] as const) expect(await capture([...args])).toEqual({ code: 1, out: "", err: expect.stringMatching(message) });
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

describe("banco de um formato antigo", () => {
  // ⚠️ DADOS FICTÍCIOS (ano 2099), em pasta temporária.
  const dir = mkdtempSync(join(tmpdir(), "fin-test-"));
  const path = join(dir, "test.db");
  const version = () => {
    const db = new DatabaseSync(path, { readOnly: true });
    const { user_version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
    db.close();
    return user_version;
  };

  it("sem conseguir copiar, não muda o banco; com a cópia feita, atualiza", async () => {
    const db = openStore(path);
    const current = (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
    db.exec("PRAGMA user_version = 24");
    db.close();
    writeFileSync(join(dir, "regras.json"), "[]");
    writeFileSync(join(dir, "backup"), "um arquivo no lugar da pasta");
    for (const args of [["grade", "2099"], ["planejar", join(dir, "regras.json")]]) {
      const r = await capture([...args, "--db", path]);
      expect([r.code, r.err]).toEqual([1, expect.stringMatching(/não consegui copiar o banco/)]);
    }
    expect(version()).toBe(24);
    rmSync(join(dir, "backup"));
    expect((await capture(["grade", "2099", "--db", path])).code).toBe(0);
    expect(version()).toBe(current);
    expect(readdirSync(join(dir, "backup"))).toEqual([expect.stringMatching(/^formato-24-\d{14}\.db$/)]);
  });
});

describe("fin rendimento, divida, bem e planejar", () => {
  // ⚠️ DADOS FICTÍCIOS, em pasta temporária: a prévia não grava; --confirmar grava.
  const dir = mkdtempSync(join(tmpdir(), "fin-test-"));
  const path = join(dir, "test.db");
  const setup = openStore(path);
  addAccount(setup, "Conta Teste", { locked: false, goals: {} });
  setup.close();
  const file = (name: string, content: unknown) => {
    writeFileSync(join(dir, name), JSON.stringify(content));
    return join(dir, name);
  };
  const read = <T>(query: (db: DatabaseSync) => T): T => {
    const db = openStore(path);
    try {
      return query(db);
    } finally {
      db.close();
    }
  };
  // Prévia sem gravar, depois gravação; devolve o que ficou no banco em cada passo.
  const both = async <T>(args: string[], query: (db: DatabaseSync) => T) => {
    const preview = await capture([...args, "--db", path]);
    expect(preview).toMatchObject({ code: 0, err: "", out: expect.stringMatching(/Prévia: nada foi gravado/) });
    const before = read(query);
    const saved = await capture([...args, "--db", path, "--confirmar"]);
    expect(saved).toMatchObject({ code: 0, err: "", out: expect.stringMatching(/Gravado\.$/) });
    return { text: preview.out, before, after: read(query) };
  };

  it("rendimento: vários meses, com percentual negativo", async () => {
    const r = await both(["rendimento", "Conta Teste", "2020-01=0,90", "2020-02=-1,25"], (db) => db.prepare("SELECT month, percent FROM account_return ORDER BY month").all());
    expect(r.text).toMatch(/Conta Teste 2020-01: 0,90%\nConta Teste 2020-02: -1,25%/);
    expect(r.before).toEqual([]);
    expect(r.after).toEqual([{ month: "2020-01", percent: "0.90" }, { month: "2020-02", percent: "-1.25" }]);
  });

  it("rendimento: conta, mês ou percentual errado não grava nada", async () => {
    for (const args of [["Outra", "2020-03=1,00"], ["Conta Teste", "2020-03=1,00", "2020-04"], ["Conta Teste", "2020-03=1.00"], ["Conta Teste", "2999-01=1,00"]]) {
      expect((await capture(["rendimento", ...args, "--db", path, "--confirmar"])).code).toBe(1);
    }
    expect(read((db) => db.prepare("SELECT month FROM account_return WHERE month > '2020-02'").all())).toEqual([]);
  });

  it("divida: mostra o que está em aberto e grava o contrato", async () => {
    const debt = {
      id: "teste", name: "Teste", start: "2020-01-10", quotes: [],
      installments: [{ number: 1, dueDate: "2020-02-10", amount: "50.00", paid: { date: "2020-02-10", amount: "50.00" } }, { number: 2, dueDate: "2099-06-10", amount: "100.00", paid: null }],
    };
    const r = await both(["divida", file("divida.json", debt)], (db) => loadDebts(db));
    expect(r.text).toContain("Teste: 1 de 2 parcelas em aberto, R$ 100,00; quitar hoje: R$ 100,00");
    expect(r.before).toEqual([]);
    expect(r.after).toEqual([debt]);
  });

  it("bem: grava o valor na data", async () => {
    const r = await both(["bem", "Casa", "2020-01-01", "1.000,00"], (db) => loadAssetValues(db));
    expect(r.text).toContain("Casa em 2020-01-01: R$ 1.000,00");
    expect(r.before).toEqual([]);
    expect(r.after).toEqual([{ name: "Casa", asOf: "2020-01-01", amount: "1000.00" }]);
  });

  it("planejar: grava os valores esperados e diz quais variam ou seguem a inflação", async () => {
    const rule = { categoryId: findCategory("expense", "Energia").id, from: "2099-01", to: "2099-12", amount: "10.00", variable: true, adjusts: true };
    const r = await both(["planejar", file("regras.json", [rule])], (db) => loadRules(db));
    expect(r.text).toContain("2099-01 a 2099-12: R$ 10,00 (variável) (corrigido pela inflação)");
    expect(r.before).toEqual([]);
    expect(r.after).toMatchObject([rule]);
  });

  it("planejar: categoria que não existe é recusada; sem banco, a prévia usa as categorias do app", async () => {
    const rule = { categoryId: findCategory("expense", "Energia").id, from: "2099-01", to: "2099-12", amount: "10.00", variable: false, adjusts: false };
    const missing = join(dir, "nao-existe.db");
    expect(await capture(["planejar", file("ruim.json", [{ ...rule, categoryId: "nada" }]), "--db", path])).toMatchObject({ code: 1, err: expect.stringMatching(/regra 1 inválida/) });
    expect((await capture(["planejar", file("boa.json", [rule]), "--db", missing])).out).toMatch(/R\$ 10,00\nPrévia/);
    expect(await capture(["planejar", file("boa.json", [rule]), "--db", missing, "--confirmar"])).toMatchObject({ code: 1, err: expect.stringMatching(/banco não encontrado/) });
    expect(existsSync(missing)).toBe(false);
  });
});
