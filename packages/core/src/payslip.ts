import { Decimal } from "decimal.js";
import type { Payer } from "./taxReturn.js";

// Renda e imposto retido de um holerite ou do informe do ano. O que não vai à declaração (isento, 13º) fica só em `outside`.
export interface PayRecord {
  payer: string;
  period: string; // AAAA-MM em que foi pago, ou AAAA no informe do ano
  income: Decimal; // tributável, com férias e sem 13º
  repaid: Decimal | null; // null = o informe não separa
  social: Decimal;
  withheld: Decimal;
  fund: Decimal; // previdência complementar, a parte do servidor
  sponsor: Decimal | null; // a parte do governo; null = o holerite não mostra
  healthBack: Decimal | null;
  onceIncome: Decimal; // parte de `income` que não se repete no mês seguinte
  onceRepaid: Decimal;
  outside: Decimal; // recebido e fora da conta, só para a prévia
}
export interface SponsorPart {
  month: string; // AAAA-MM em que entrou no fundo
  amount: Decimal; // sem o 13º
}
export interface ImportedPayer extends Payer {
  fund: string;
  sponsor: string | null; // null = falta o extrato do fundo
  yearly: boolean; // do informe do ano
  known: number[]; // meses com holerite
  repeated: number[]; // meses que repetem o holerite anterior
  absent: number[]; // meses antes do primeiro holerite: fora da conta
}

// Uma fonte pagadora por nome. O informe do ano vale no lugar dos holerites. Mês sem holerite repete o anterior, se ele for deste ano ou do ano passado.
export function importedPayers(records: readonly PayRecord[], sponsors: readonly SponsorPart[], year: number): ImportedPayer[] {
  const upTo = <T>(list: readonly T[], month: string, of: (x: T) => string) => list.filter((x) => of(x) <= month && of(x) >= `${year - 1}-01`).sort((a, b) => of(a).localeCompare(of(b))).at(-1);
  const fixed = (v: Decimal | null) => v?.toFixed(2) ?? null;
  return [...new Set(records.map((r) => r.payer))].sort((a, b) => a.localeCompare(b, "pt-BR")).flatMap((name): ImportedPayer[] => {
    const own = records.filter((r) => r.payer === name);
    const annual = own.find((r) => r.period === String(year));
    if (annual) {
      const { income, repaid, social, withheld, healthBack, fund, sponsor } = annual;
      return [{ name, income: income.toFixed(2), repaid: fixed(repaid), social: fixed(social), withheld: fixed(withheld), health: null, healthBack: fixed(healthBack), fund: fund.toFixed(2), sponsor: fixed(sponsor), yearly: true, known: [], repeated: [], absent: [] }];
    }
    const slips = own.filter((r) => r.period.length === 7);
    const months = Array.from({ length: 12 }, (_, i) => {
      const month = `${year}-${String(i + 1).padStart(2, "0")}`;
      const slip = upTo(slips, month, (r) => r.period);
      return { number: i + 1, month, slip, known: slip?.period === month };
    });
    const paid = months.flatMap((m) => (m.slip ? [{ ...m, slip: m.slip }] : []));
    if (paid.length === 0) return [];
    const total = (value: (r: PayRecord, known: boolean) => Decimal) => paid.reduce((s, m) => s.plus(value(m.slip, m.known)), new Decimal(0)).toFixed(2);
    const parts = paid.filter((m) => m.slip.fund.gt(0)).map((m) => upTo(sponsors, m.month, (s) => s.month)?.amount ?? null);
    return [{
      name, health: null, healthBack: null, yearly: false,
      income: total((r, known) => (known ? r.income : r.income.minus(r.onceIncome))),
      repaid: total((r, known) => (known ? r.repaid! : r.repaid!.minus(r.onceRepaid))),
      social: total((r) => r.social), withheld: total((r) => r.withheld), fund: total((r) => r.fund),
      sponsor: parts.includes(null) ? null : parts.reduce<Decimal>((s, v) => s.plus(v!), new Decimal(0)).toFixed(2),
      known: paid.filter((m) => m.known).map((m) => m.number), repeated: paid.filter((m) => !m.known).map((m) => m.number), absent: months.filter((m) => !m.slip).map((m) => m.number),
    }];
  });
}
