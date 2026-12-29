import { afterEach, describe, expect, it } from "vitest";
import { CATEGORIES, findCategory } from "@finapp/core";
import { categoryById, groupedOptions, setCategories } from "../src/categoryList";
import { taxSummary } from "../src/annualReport";
import { isFixed } from "../src/freedom";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
afterEach(() => setCategories(CATEGORIES));
const dentist = findCategory("expense", "Dentista");

describe("lista de categorias da web", () => {
  it("usa o nome do banco; escondida só aparece se for a escolha atual", () => {
    const own = [{ ...dentist, name: "Doutora", hidden: true }, findCategory("expense", "Óculos")];
    setCategories(own);
    expect(categoryById(dentist.id)?.name).toBe("Doutora");
    expect(groupedOptions(own, "expense").flatMap(([, c]) => c.map((x) => x.name))).toEqual(["Óculos"]);
    expect(groupedOptions(own, "expense", dentist.id).flatMap(([, c]) => c.map((x) => x.name))).toEqual(["Doutora", "Óculos"]);
  });
  it("o IR e o custo fixo seguem a escolha do usuário, não o nome nem o grupo", () => {
    const gas = findCategory("expense", "Gás");
    const cells = [dentist, gas].map((c) => ({ month: 1, categoryId: c.id, amount: "50", currency: "BRL" as const, provenance: "import", status: "realized" as const }));
    const categories = CATEGORIES.map((c) => (c.id === dentist.id ? { ...c, tax: null } : c.id === gas.id ? { ...c, tax: "education" as const, fixed: false } : c));
    expect(taxSummary({ year: 2099, categories, cells, plan: [] })).toMatchObject({ health: "0", education: "50" });
    expect(isFixed(categories.find((c) => c.id === gas.id)!)).toBe(false);
    expect(isFixed({ ...dentist, group: "Variáveis" })).toBe(true);
  });
  it("renomear não tira a categoria da conta do IR", () => {
    const categories = CATEGORIES.map((c) => (c.id === dentist.id ? { ...c, name: "Doutora", group: "Outro" } : c));
    const cells = [{ month: 1, categoryId: dentist.id, amount: "50", currency: "BRL" as const, provenance: "import", status: "realized" as const }];
    expect(taxSummary({ year: 2099, categories, cells, plan: [] }).health).toBe("50");
  });
});
