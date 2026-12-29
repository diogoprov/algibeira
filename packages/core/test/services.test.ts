import { describe, expect, it } from "vitest";
import { CATEGORIES, findCategory } from "../src/categories.js";
import type { RecurringRule } from "../src/projection.js";
import { comparableServices, similarServices } from "../src/services.js";
import type { SpendingReview } from "../src/spending.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const id = (name: string) => findCategory("expense", name).id;
const sub = (name: string, category: string) => ({ name, categoryId: id(category), amount: "10.00", yearly: "120.00", since: "2099-01-01", last: "2099-03-01", count: 3, stopped: false });
const one = (name: string, category: string, date = "2099-02-01") => ({ name, categoryId: id(category), amount: "50.00", date });
const review = (subscriptions: ReturnType<typeof sub>[], oneOffs: ReturnType<typeof one>[]): SpendingReview => ({ subscriptions, oneOffs, instalments: [] });
const names = (r: SpendingReview, rules: RecurringRule[] = []) => comparableServices(r, rules, CATEGORIES).map((s) => s.name);

describe("serviços a comparar", () => {
  it("mensais e avulsas que podem ser anuais; saúde, seguro, transporte e viagem ficam fora", () => {
    const r = review([sub("Nuvem A", "Software e IA"), sub("Terapia", "Médicos/Terapeutas")], [one("Pacote B", "Cursos"), one("Farmácia", "Medicamentos"), one("Posto", "Combustível"), one("Voo", "Passagens"), one("Apólice", "Seguro Apto")]);
    expect(names(r)).toEqual(["Nuvem A", "Pacote B"]);
  });
  it("categoria sem sugestão de corte fica fora", () => {
    const r = review([sub("Nuvem A", "Software e IA"), sub("Nuvem B", "Doações")], []);
    const categories = CATEGORIES.map((c) => (c.name === "Doações" ? { ...c, cuttable: false } : c));
    expect(comparableServices(r, [], categories).map((s) => s.name)).toEqual(["Nuvem A"]);
  });
  it("categoria variável só entra se tiver uma cobrança mensal", () => {
    const rules = [{ categoryId: id("Software e IA"), variable: true }] as RecurringRule[];
    expect(names(review([], [one("App", "Software e IA")]), rules)).toEqual([]);
    expect(names(review([sub("IA", "Software e IA")], [one("App", "Software e IA")]), rules)).toEqual(["IA", "App"]);
  });
  it("o mesmo serviço com outro nome aparece uma vez, com a cobrança mais recente", () => {
    expect(names(review([sub("Nuvem (mensal)", "Software e IA")], [one("NUVEM*X1", "Software e IA")]))).toEqual(["Nuvem (mensal)"]);
    expect(names(review([], [one("CAIXA 1", "Cursos", "2099-01-01"), one("Caixa 2", "Cursos", "2099-03-01")]))).toEqual(["Caixa 2"]);
  });
});

describe("resposta do modelo", () => {
  const services = comparableServices(review([sub("A", "Software e IA"), sub("B", "Doações")], []), [], CATEGORIES);
  it("usa os valores do app; nome inventado e grupo de um só saem", () => {
    const g = (...itens: string[]) => ({ itens, funcao: "arquivos", pergunta: "usa os dois?" });
    expect(similarServices({ grupos: [g("A", "B", "Inventado"), g("A", "Inventado"), g("A", "A")] }, services)).toEqual([
      { services: [expect.objectContaining({ name: "A", amount: "10.00", monthly: true }), expect.objectContaining({ name: "B" })], reason: "arquivos", question: "usa os dois?" },
    ]);
  });
  it("fora do formato", () => {
    expect(similarServices({ grupos: [null, { itens: "A" }] }, services)).toEqual([]);
    expect(() => similarServices({}, services)).toThrow();
    expect(() => similarServices(null, services)).toThrow();
  });
});
