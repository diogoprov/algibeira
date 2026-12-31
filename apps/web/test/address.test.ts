import { expect, it } from "vitest";
import { fromHash, toHash } from "../src/address";

const views = ["inicio", "planilha"] as const;
const home = { view: "inicio", year: 2099, month: null } as const;
const read = (hash: string) => fromHash(hash, views, home, 2100);

it("vai e volta: tela, ano e mês", () => {
  for (const a of [{ view: "planilha", year: 2098, month: null }, { view: "inicio", year: 2099, month: 3 }, { view: "inicio", year: 2100, month: 12 }] as const) expect(read(toHash(a, home))).toEqual(a);
  expect(toHash({ view: "inicio", year: 2098, month: 3 }, home)).toBe("#inicio/2098-03");
});
it("o Início de hoje não põe nada no endereço", () => {
  expect(toHash(home, home)).toBe("");
  expect(toHash({ ...home, view: "planilha" }, home)).toBe("#planilha/2099");
});
it("endereço inválido abre o Início", () => {
  for (const bad of ["", "#", "#outra/2099", "#planilha", "#planilha/99", "#planilha/2099-00", "#planilha/2099-13", "#planilha/2101", "#planilha/1999", "#planilha/2099/x"]) expect(read(bad)).toEqual(home);
});
it("nome antigo abre a tela que ficou no lugar dela", () => {
  const old = { grade: "planilha" } as const;
  expect(fromHash("#grade/2098-03", views, home, 2100, old)).toEqual({ view: "planilha", year: 2098, month: 3 });
  expect(fromHash("#planilha/2098", views, home, 2100, old).view).toBe("planilha");
  expect(fromHash("#constructor/2098", views, home, 2100, old)).toEqual(home);
});
