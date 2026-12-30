import { expect, it } from "vitest";
import { loadLiquidity, saveLiquidity } from "../src/liquidity.js";
import { openStore } from "../src/schema.js";

// ⚠️ DADOS FICTÍCIOS.
it("liquidez: começa vazia, guarda a última escolha e recusa prazo inválido ou repetido", () => {
  const db = openStore(":memory:");
  expect(loadLiquidity(db)).toEqual([]);
  const terms = [["Fundo X", "31c"], ["Ação Y", "2u"], ["CDB Z", "maturity"], ["Plano W", "locked"]].map(([asset, term]) => ({ account: "Corretora F", asset: asset!, term: term! }));
  saveLiquidity(db, terms);
  for (const term of ["", "31", "-1c", "1.5u", "12345c", "amanhã"]) expect(() => saveLiquidity(db, [{ ...terms[0]!, term }])).toThrow("prazos");
  expect(() => saveLiquidity(db, [terms[0]!, { ...terms[0]!, term: "2u" }])).toThrow("dois prazos");
  expect(loadLiquidity(db)).toEqual(terms);
  saveLiquidity(db, []);
  expect(loadLiquidity(db)).toEqual([]);
  db.close();
});
