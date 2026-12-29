import { Decimal } from "decimal.js";

export interface PaymentChoice {
  installments: string; // soma das parcelas
  presentValue: string; // o que as parcelas custam hoje, com o dinheiro rendendo até cada uma
  difference: string; // presentValue − à vista: positivo, à vista sai mais barato
  breakEven: string | null; // rendimento líquido, em % ao ano, que empata; null se parcelar não custa mais
}

// À vista × parcelado, com parcelas iguais e mensais. first = meses até a primeira (0 = hoje).
// cashback: % de cada parcela que volta no pagamento parcelado. yearly = rendimento líquido, % ao ano.
export function compareInstalments(
  input: { cash: string; count: number; amount: string; first: number; cashback: string; yearly: string },
): PaymentChoice {
  const each = new Decimal(input.amount).times(new Decimal(100).minus(input.cashback)).div(100);
  const cash = new Decimal(input.cash);
  const value = (yearly: Decimal) => {
    const discount = new Decimal(1).div(yearly.div(100).plus(1).pow(new Decimal(1).div(12)));
    let [sum, factor] = [new Decimal(0), discount.pow(input.first)];
    for (let k = 0; k < input.count; k++) {
      sum = sum.plus(each.times(factor));
      factor = factor.times(discount);
    }
    return sum;
  };
  const total = each.times(input.count);
  const pv = value(new Decimal(input.yearly));
  let breakEven: string | null = null;
  // Só há empate se parcelar custa mais e sobra parcela depois de hoje. Teto da busca: 1.000% ao ano.
  let [low, high] = [new Decimal(0), new Decimal(1000)];
  if (total.gt(cash) && value(high).lt(cash)) {
    while (high.minus(low).gt("0.001")) {
      const mid = low.plus(high).div(2);
      if (value(mid).gt(cash)) low = mid;
      else high = mid;
    }
    breakEven = high.toFixed(2);
  }
  return { installments: total.toFixed(2), presentValue: pv.toFixed(2), difference: pv.minus(cash).toFixed(2), breakEven };
}
