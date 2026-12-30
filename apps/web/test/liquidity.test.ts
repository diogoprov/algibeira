import { Decimal } from "decimal.js";
import { expect, it } from "vitest";
import { bandOf, bandRows, byLiquidity, liquidityRows, termText } from "../src/liquidity";

// ⚠️ DADOS FICTÍCIOS.
const option = (asset: string | null, value: number, account = "Corretora F") => ({ account, asset, value: new Decimal(value) });
const options = [
  option(null, 100, "Banco F"), option("CDB BANCO F - JUN/2098 · Renda Fixa", 200), option("Fundo X · Fundos de Investimentos", 300), option("Fundo Y · Fundos de Investimentos", 30),
  option("ABCD3 · Ações", 50), option("LTN jan/2098 · Tesouro Direto", 60), option("Proventos a receber", 5), option("ETF Z", 40), option("Cotas do plano", 900, "Previdência F"),
];
const rows = liquidityRows(options, [{ account: "Corretora F", asset: "ETF Z", className: "Ações" }], ["Previdência F"], [
  { account: "Corretora F", asset: "Fundo X · Fundos de Investimentos", term: "31c" }, { account: "Outra", asset: "ABCD3 · Ações", term: "90c" },
]);

it("prazo: o informado vale mais que o padrão da classe, e fundo sem prazo não ganha chute", () => {
  expect(rows.map((r) => r.term)).toEqual(["0u", "maturity", "31c", null, "2u", "1u", "maturity", "2u", "locked"]);
  expect(rows[2]).toMatchObject({ standard: null, own: "31c" });
});

it("faixas: soma cada uma, acumula só as que têm prazo e esconde as vazias", () => {
  expect(bandRows(rows).map((b) => [b.name, b.value.toString(), b.upTo?.toString() ?? null])).toEqual([
    ["Até 1 dia útil", "160", "160"], ["Até 1 semana", "90", "250"], ["Até 1 mês", "300", "550"],
    ["Só no vencimento", "205", null], ["Sem resgate agora", "900", null], ["Falta informar", "30", null],
  ]);
  expect(["1c", "2c", "5u", "6u", "31c", "22u", "32c", "23u"].map(bandOf)).toEqual([0, 1, 1, 2, 2, 2, 3, 3]);
});

it("ordena do mais rápido ao mais lento e escreve o prazo por extenso", () => {
  expect([...rows].sort(byLiquidity).map((r) => termText(r.term, r.asset))).toEqual([
    "no mesmo dia", "1 dia útil", "2 dias úteis", "2 dias úteis", "31 dias corridos", "no vencimento, jun/2098", "na data do pagamento", "sem resgate agora", "falta informar",
  ]);
  expect([termText("1c", "X"), termText("maturity", "COE X")]).toEqual(["1 dia corrido", "no vencimento"]);
});
