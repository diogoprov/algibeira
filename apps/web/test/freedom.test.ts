import { ACCOUNT_CATEGORIES, CATEGORIES } from "@finapp/core";
import { describe, expect, it } from "vitest";
import { financialFreedom } from "../src/freedom";
import type { BudgetResponse } from "../src/grid";
import type { AccountReturn } from "../src/netWorth";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const cell = (month: number, kind: string, name: string, amount: string, status: "projected" | "realized" = "realized") => ({
  month,
  categoryId: [...CATEGORIES, ...ACCOUNT_CATEGORIES].find((c) => c.kind === kind && c.name === name)!.id,
  amount,
  currency: "BRL" as const,
  provenance: "import",
  status,
});
const returns = (account: string, percents: string[]): AccountReturn => ({
  account, from: "", to: "", percent: "", cdi: null, ofCdi: null, goal: null, locked: false, byShare: false,
  months: percents.map((percent, i) => ({ month: `2099-0${i + 1}`, percent })),
});
const data: BudgetResponse = {
  year: 2099,
  categories: [...CATEGORIES, ...ACCOUNT_CATEGORIES],
  plan: [],
  cells: [
    ...[1, 2, 3, 4].flatMap((m) => [cell(m, "investBalance", "XP", "1000"), cell(m, "expense", "Energia", "100")]),
    // Saldo que salta sem rentabilidade medida (transferência de ativos) não é renda.
    cell(1, "investBalance", "Global XP", "10"),
    cell(2, "investBalance", "Global XP", "9999"),
    cell(2, "expense", "Seguro de Vida", "500"),
    cell(2, "expense", "Manutenção do carro", "500"),
    cell(2, "expense", "Entrada do carro", "500"),
  ],
};

describe("financialFreedom", () => {
  // Acumulado 10% → 21% → 8,9%: no mês, +10% e −10%.
  const f = financialFreedom(data, "2099-04", [returns("XP", ["10", "21", "8.9", "8.9"])]);

  it("renda = saldo anterior × rentabilidade do mês; só despesas fixas", () => {
    expect(f.months[1]).toEqual({ month: 2, income: "100.00", fixed: "100", degree: "100.0", toDate: "100.0" });
  });

  it("mês negativo tem grau zero, como na planilha, mas a perda entra no acumulado", () => {
    expect(f.months[2]).toEqual({ month: 3, income: "-100.00", fixed: "100", degree: "0.0", toDate: "0.0" });
    expect(f.total).toEqual({ income: "0.00", fixed: "200", degree: "0.0", from: 2, to: 3 });
  });

  it("sem saldo anterior ou em mês aberto não há valor", () => {
    expect(f.months.map((m) => m.degree === null)).toEqual([true, false, false, ...Array<boolean>(9).fill(true)]);
  });

  it("janeiro usa o saldo de dezembro do ano anterior", () => {
    const previous = { ...data, year: 2098, cells: [cell(12, "investBalance", "XP", "500")] };
    const r = financialFreedom(data, "2099-04", [returns("XP", ["10", "21", "8.9"])], previous);
    expect(r.months[0]).toEqual({ month: 1, income: "50.00", fixed: "100", degree: "50.0", toDate: "50.0" });
    expect(r.total).toMatchObject({ income: "50.00", from: 1, to: 3 });
  });

  it("despesa projetada ou rentabilidade faltando em uma das contas: sem valor", () => {
    const projected = { ...data, cells: [...data.cells, cell(2, "expense", "Gás", "1", "projected")] };
    expect(financialFreedom(projected, "2099-04", [returns("XP", ["10", "21"])]).months[1]!.degree).toBeNull();
    const two = { ...data, cells: [...data.cells, cell(1, "investBalance", "FUNPRESP", "1"), cell(2, "investBalance", "FUNPRESP", "1")] };
    expect(financialFreedom(two, "2099-04", [returns("XP", ["10", "21"]), returns("FUNPRESP", ["1"])]).months[1]!.degree).toBeNull();
    expect(financialFreedom(data, "2099-04", []).total).toBeNull();
  });
});
