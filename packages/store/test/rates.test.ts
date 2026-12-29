import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadInflation, loadRates, refreshRates } from "../src/rates.js";
import { findCategory } from "@finapp/core";
import { openStore } from "../src/schema.js";
import { firstYear } from "../src/transactions.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099), no formato que a API do Banco Central devolve.
const now = new Date("2099-02-10T12:00:00Z");
const answer = (cdi: unknown, usd: unknown) => {
  const urls: string[] = [];
  const get = async (url: string) => {
    urls.push(url);
    return new Response(JSON.stringify(url.includes("sgs.4391/") ? cdi : url.includes("sgs.12/") ? daily : url.includes("sgs.433/") ? ipca : url.includes("Expectativas") ? focus : usd));
  };
  return { urls, get };
};
const cdi = [{ data: "01/01/2099", valor: "1.16" }, { data: "01/02/2099", valor: "0.30" }];
const daily = [{ data: "02/01/2099", valor: "0.055131" }];
const ipca = [{ data: "01/01/2099", valor: "-0.32" }];
const focus = { value: [
  { Data: "2099-02-06", DataReferencia: "2099", Mediana: 5.3818 }, { Data: "2099-02-06", DataReferencia: "2100", Mediana: 4 },
  { Data: "2099-02-05", DataReferencia: "2099", Mediana: 9.9 },
] };
const usd = [{ data: "01/01/2099", valor: "5.2301" }];

describe("CDI, IPCA e dólar do Banco Central", () => {
  it("grava por mês; atualizar de novo substitui o mês em curso", async () => {
    const db = openStore(":memory:");
    const { urls, get } = answer(cdi, usd);
    await refreshRates(db, get, now);
    expect(urls[0]).toContain("dataInicial=01/01/2099&dataFinal=10/02/2099");
    await refreshRates(db, answer([cdi[0], { data: "01/02/2099", valor: "0.95" }], usd).get, now);
    expect(loadRates(db)).toEqual([
      { month: "2099-01", cdi: "1.16", ipca: "-0.32", usd: "5.2301" },
      { month: "2099-02", cdi: "0.95", ipca: null, usd: null },
    ]);
    expect(loadInflation(db)).toEqual([{ year: 2099, percent: "5.38", asOf: "2099-02-06" }, { year: 2100, percent: "4.00", asOf: "2099-02-06" }]);
    expect(db.prepare("SELECT day, value FROM cdi_day").all()).toEqual([{ day: "2099-01-02", value: "0.055131" }]);
  });

  it("banco da v13 passa a aceitar o IPCA, sem perder as taxas gravadas", () => {
    const path = join(mkdtempSync(join(tmpdir(), "finapp-")), "t.db");
    const old = openStore(path);
    old.exec(`DROP TABLE rate;
      CREATE TABLE rate (series TEXT NOT NULL CHECK (series IN ('cdi', 'usd')), month TEXT NOT NULL, value TEXT NOT NULL,
        PRIMARY KEY (series, month)) STRICT;
      INSERT INTO rate VALUES ('cdi', '2099-01', '1.16');
      PRAGMA user_version = 13`);
    old.close();
    const db = openStore(path);
    db.exec("INSERT INTO rate VALUES ('ipca', '2099-01', '0.33')");
    expect(loadRates(db)).toEqual([{ month: "2099-01", cdi: "1.16", ipca: "0.33", usd: null }]);
    db.close();
  });

  it("busca desde o primeiro ano com renda ou gasto; saldo antigo não conta, e o período para em dez anos", async () => {
    const db = openStore(":memory:");
    const cell = db.prepare("INSERT INTO budget_cell (year, month, category_id, amount, currency, provenance, status) VALUES (?, 1, ?, '1', 'BRL', 'manual', 'realized')");
    cell.run(2090, "investBalance/Investimentos/XP");
    cell.run(2097, findCategory("expense", "Energia").id);
    expect(firstYear(db, now)).toBe(2097);
    cell.run(2050, findCategory("expense", "Energia").id);
    const { urls, get } = answer(cdi, usd);
    await refreshRates(db, get, now);
    expect(urls[0]).toContain("dataInicial=01/01/2090&");
  });

  it("resposta fora do formato: erro, e nada é gravado", async () => {
    const db = openStore(":memory:");
    await expect(refreshRates(db, answer(cdi, [{ data: "2099-01", valor: "x" }]).get, now)).rejects.toThrow("formato");
    await expect(refreshRates(db, async () => new Response("{}", { status: 500 }), now)).rejects.toThrow("Banco Central");
    expect(loadRates(db)).toEqual([]);
  });
});
