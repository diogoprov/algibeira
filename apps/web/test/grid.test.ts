import { ACCOUNT_CATEGORIES, CATEGORIES } from "@finapp/core";
import { describe, expect, it } from "vitest";
import { buildGrid } from "../src/grid.js";

describe("buildGrid", () => {
  // ⚠️ VALORES FICTÍCIOS (ano 2099).
  const data = {
    year: 2099,
    categories: [...CATEGORIES, ...ACCOUNT_CATEGORIES],
    cells: [
      { month: 1, categoryId: "expense/Habitação/Energia", amount: "0.1", currency: "BRL" as const, provenance: "import", status: "projected" as const },
      { month: 1, categoryId: "expense/Habitação/Água", amount: "0.2", currency: "BRL" as const, provenance: "import", status: "realized" as const },
    ],
  };

  it("só mostra categorias com valor, e vazio como null", () => {
    const [s] = buildGrid(data);
    expect(s!.kind).toBe("expense");
    expect(s!.rows.map((r) => r.category.name)).toEqual(["Energia", "Água"]);
    expect(s!.rows[0]!.values[1]).toBeNull();
    expect(s!.rows.map((r) => r.projected[0])).toEqual([true, false]);
  });

  it("total do mês exato; mês sem células = null", () => {
    const [s] = buildGrid(data);
    expect(s!.totals[0]).toBe("0.3");
    expect(s!.totals[1]).toBeNull();
  });
});
