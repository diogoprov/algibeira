import { expect, it } from "vitest";
import { loadReserve, saveReserve } from "../src/reserve.js";
import { openStore } from "../src/schema.js";

// ⚠️ DADOS FICTÍCIOS.
it("reserva: começa vazia, guarda a última escolha e recusa o que não dá para usar", () => {
  const db = openStore(":memory:");
  expect(loadReserve(db)).toEqual({ months: null, sources: [] });
  const reserve = { months: 6, sources: [{ account: "Banco Fictício", asset: null }, { account: "Corretora", asset: "Fundo X" }] };
  saveReserve(db, reserve);
  for (const months of [0, 1.5, 121, -1, Number.NaN]) expect(() => saveReserve(db, { months, sources: [] })).toThrow("meses");
  expect(() => saveReserve(db, { months: null, sources: [{ account: "", asset: null }] })).toThrow("Confira");
  expect(() => saveReserve(db, { months: null, sources: [reserve.sources[0]!, reserve.sources[0]!] })).toThrow("duas vezes");
  expect(loadReserve(db)).toEqual(reserve);
  saveReserve(db, { months: null, sources: [] });
  expect(loadReserve(db)).toEqual({ months: null, sources: [] });
  db.close();
});
