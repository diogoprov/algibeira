import { describe, expect, it } from "vitest";
import { allocationRows, classedAssets, classSlices, classSlots, defaultClass, furthestBelow } from "../src/allocation";
import type { AccountPosition } from "../src/netWorth";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const position = (account: string, assets: [string, string][], brl: string | null, total: string): AccountPosition => ({
  account, asOf: "2099-01-31", currency: brl === total ? "BRL" : "USD", total, brl,
  assets: assets.map(([name, value]) => ({ name, quantity: null, price: null, value, percent: "0" })),
});
const home = position("Casa", [["AAA1 · Ações", "300"], ["CDB Y · Renda Fixa", "500"]], "800", "800");
const abroad = position("Fora", [["ZZZ · FUND NAME", "40"]], "200", "40");

describe("divisão por classe", () => {
  it("lê a classe só quando ela é conhecida; o nome do ativo não vira classe", () => {
    expect(["AAA1 · Ações", "Caixa", "Proventos a receber", "ZZZ · FUND NAME", "Cotas do plano"].map(defaultClass)).toEqual(["Ações", "Caixa", "Caixa", null, null]);
  });
  it("sem metas, só a divisão; ativo sem classe conta no total e fica no fim", () => {
    expect(allocationRows(classedAssets([home, abroad], []).assets, [])).toEqual([
      { className: "Renda Fixa", value: "500.00", percent: "50.0", goal: null, gap: null },
      { className: "Ações", value: "300.00", percent: "30.0", goal: null, gap: null },
      { className: null, value: "200.00", percent: "20.0", goal: null, gap: null },
    ]);
  });
  it("a classe do usuário vence a do arquivo; dólar entra em reais; as distâncias somam zero", () => {
    const { assets } = classedAssets([home, abroad], [{ account: "Fora", asset: "ZZZ · FUND NAME", className: "Exterior" }, { account: "Casa", asset: "AAA1 · Ações", className: "Exterior" }]);
    const rows = allocationRows(assets, [{ className: "Exterior", percent: "60" }, { className: "Ouro", percent: "40" }]);
    expect(rows.map((r) => [r.className, r.percent, r.goal, r.gap])).toEqual([["Exterior", "50.0", "60", "100.00"], ["Renda Fixa", "50.0", "0", "-500.00"], ["Ouro", "0.0", "40", "400.00"]]);
    expect(furthestBelow(rows)?.className).toBe("Ouro");
  });
  it("conta sem dólar gravado é avisada; carteira vazia ou na meta não tem classe abaixo", () => {
    const { assets, noRate } = classedAssets([home, { ...abroad, brl: null }], []);
    expect([assets.length, noRate]).toEqual([2, ["Fora"]]);
    expect(allocationRows([], [])).toEqual([]);
    expect(furthestBelow(allocationRows(assets, [{ className: "Ações", percent: "37.5" }, { className: "Renda Fixa", percent: "62.5" }]))).toBeNull();
  });
  it("cor: fixa nas conhecidas; as do usuário usam as livres; sem classe, sem valor ou sem cor livre ficam sem", () => {
    const row = (className: string | null, value = "10.00") => ({ className, value, percent: "0", goal: null, gap: null });
    expect([...classSlots([row("Tesouro Direto"), row("Ouro"), row("Exterior"), row("Ações"), row("COE", "0.00"), row(null)])]).toEqual([
      ["Tesouro Direto", 8], ["Ouro", 3], ["Exterior", 2], ["Ações", 1], [null, null],
    ]);
    const many = Array.from({ length: 9 }, (_, i) => row(`Classe ${i + 1}`));
    expect(classSlots(many).get("Classe 9")).toBeNull();
  });
  it("com mais de oito classes, as maiores têm cores diferentes e as pequenas viram uma fatia só", () => {
    const row = (className: string | null, value: string) => ({ className, value, percent: "0", goal: null, gap: null });
    const rows = [row("Previdência Privada", "90"), row("Renda Fixa", "80"), row("Fundos de Investimentos", "70"), row("ETFs", "60"), row("Ações", "50"),
      row("Tesouro Direto", "40"), row("UCITs", "30"), row("Fundos Imobiliários", "20"), row("COE", "4"), row("REIT", "3"), row(null, "2"), row("Vazia", "0")];
    const slices = classSlices(rows, classSlots(rows));
    expect(slices.map((s) => s.slot).slice(0, 8).sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(slices.slice(8)).toEqual([{ name: "Outras (3)", amount: "9.00", slot: null }]);
    expect(classSlices(rows.slice(0, 9), classSlots(rows.slice(0, 9))).at(-1)).toEqual({ name: "COE", amount: "4.00", slot: null }); // sozinha, mantém o nome
  });
});
