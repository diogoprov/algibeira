// @vitest-environment jsdom
import { cleanup, screen } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { DatabaseSync } from "node:sqlite";
import { money } from "@finapp/core";
import { setSpread } from "@finapp/store";
import { putTransactions } from "../../../packages/store/test/helpers.js";
import { card, click, E, open, shows, start, stop } from "./demo";

// O quadro "Compras no cartão" do Início. Hoje é 15/12/2026; o banco fictício tem 800 + 100 no dia 20 de cada mês.
let db: DatabaseSync;
beforeAll(async () => void ({ db } = await start()));
beforeEach(cleanup);
afterAll(stop);

const buy = (date: string, description: string, category: string, amount: string, account = "Cartão Exemplo") =>
  putTransactions(db, [{ account, date, cashDate: "2027-01-10", amount: money(amount, "BRL"), description, categoryId: E(category), installment: null }]);

describe("Compras no cartão", () => {
  it("sem compra no mês, pede a fatura parcial", async () => {
    await open("#inicio/2026-12");
    await card("Compras no cartão", "Nenhuma compra de dezembro no app ainda.", "comparar com novembro até o mesmo dia");
    click("Importar fatura");
    await shows("Importar");
    expect(location.hash).toContain("#importar");
  });

  it("compara até o mesmo dia, com o normal, o que subiu e o que ficou de fora", async () => {
    for (const [m, v] of [["09", "100.00"], ["10", "200.00"], ["11", "300.00"]] as const) buy(`2026-${m}-05`, "Mercado Teste", "Supermercado", v);
    buy("2026-11-06", "Loja Teste", "Supermercado", "50.00", "Cartão Dois");
    buy("2026-12-03", "Mercado Teste", "Supermercado", "450.00");
    buy("2026-12-10", "Restaurante Teste", "Restaurantes", "40.00");
    buy("2026-12-09", "Seguro Teste", "Supermercado", "1200.00");
    const { id } = db.prepare("SELECT id FROM txn WHERE description = 'Seguro Teste'").get() as { id: number };
    setSpread(db, { txnId: id }, "yearly");
    await open("#inicio/2026-12");
    // Até o dia 10: 450 + 40 = 490, contra 300 + 50 = 350. Normal: mediana de 0, 0, 0, 100, 200 e 350 = 50.
    await card(
      "Compras no cartão", "De 1º a 10 de dezembro", "R$ 490,00R$ 140,00 a mais que em novembro até esse dia.", "Novembro, até o mesmo dia350,00",
      "mediana de 6 meses50,00", "Supermercado: de R$ 350,00 para R$ 450,00", "Restaurantes: de R$ 0,00 para R$ 40,00",
      "Sem compras no app antes de novembro: Dois.", "Fora da conta, por serem gastos diluídos: R$ 1.200,00 em dezembro.", "Última compra no app: Dois, nenhuma em dezembro; Exemplo, 10/12.",
    );
  });

  it("só aparece no mês corrente", async () => {
    await open("#inicio/2026-11");
    await card("Metas de custos fixos");
    await shows("Sobra prevista"); // o quadro viria na mesma leitura
    expect(screen.queryByRole("heading", { name: "Compras no cartão" })).toBeNull();
  });
});
