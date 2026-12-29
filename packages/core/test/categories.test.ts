import { describe, expect, it } from "vitest";
import { ACCOUNT_CATEGORIES, CATEGORIES, categoryFromId, findCategory } from "../src/categories.js";

describe("categorias", () => {
  it("ids únicos, e o id diz a categoria inteira", () => {
    const all = [...CATEGORIES, ...ACCOUNT_CATEGORIES];
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
    for (const c of all) expect(categoryFromId(c.id)).toEqual(c);
  });
  it("id que o app não conhece vira categoria com o nome original; o criado pelo usuário, não", () => {
    expect(categoryFromId("expense/Saúde/Clínica/Exames")).toMatchObject({ kind: "expense", group: "Saúde", name: "Clínica/Exames", fixed: true, cuttable: false });
    expect(categoryFromId("expense/custom/123")).toBeNull();
    expect(categoryFromId("outro/Grupo/Nome")).toBeNull();
    expect(categoryFromId("expense")).toBeNull();
  });
  it("a manutenção do carro é separada da manutenção da casa", () => {
    expect(findCategory("expense", "Manutenção do carro").group).toBe("Transporte");
    expect(findCategory("expense", "Manutenção/Reparos").group).toBe("Variáveis");
  });
  it("findCategory recusa nome inexistente", () => {
    expect(() => findCategory("expense", "Cassino")).toThrow(/inexistente/);
  });
});
