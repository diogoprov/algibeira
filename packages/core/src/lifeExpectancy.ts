import { type DeathTable, LIFE_TABLE } from "./lifeTable.js";
import { STATE_RATIOS, type StateRatios } from "./stateRatios.js";

// Até que idade vive quem nasceu num ano, no Brasil. Segue a pessoa pelas tábuas projetadas: a chance de morrer aos 70 é a prevista para o ano em que
// ela fizer 70, e não a de hoje. São chances, não dinheiro: aqui `number` serve.
export interface LifeOutlook {
  average: number; // idade média ao morrer de quem já chegou à idade de hoje
  quarter: number; // idade a que chega 1 em cada 4
  tenth: number; // idade a que chega 1 em cada 10
}

// Quantas vezes a mortalidade do estado é a do Brasil. Entre dois anos da tabela, a média pesada dos dois; fora dela, o valor mais próximo.
function stateRatio(rows: readonly (readonly number[])[], ratios: StateRatios, year: number, age: number): number {
  const band = Math.max(0, Math.min(rows[0]!.length - 1, Math.floor((age - ratios.firstAge) / ratios.ageStep)));
  const at = Math.max(0, Math.min(rows.length - 1, (year - ratios.firstYear) / ratios.yearStep));
  const [before, after] = [rows[Math.floor(at)]![band]!, rows[Math.ceil(at)]![band]!];
  return (before + (after - before) * (at % 1)) / 100;
}

// `state` = sigla de onde a pessoa mora; null = o Brasil todo.
export function lifeOutlook(sex: "women" | "men", birthYear: number, year: number, state: string | null = null, table: DeathTable = LIFE_TABLE, ratios: StateRatios = STATE_RATIOS): LifeOutlook | null {
  const rows = table[sex];
  const last = table.firstAge + rows[0]!.length - 1; // depois desta idade a tábua junta todos
  const local = state === null ? null : ratios[sex][state]!;
  const age = year - birthYear;
  if (age < table.firstAge || age > last) return null;
  const outlook: LifeOutlook = { average: age + 0.5, quarter: age, tenth: age }; // quem morre num ano viveu, em média, metade dele
  let alive = 1;
  for (let x = age; x <= last; x++) {
    const row = rows[Math.max(0, Math.min(rows.length - 1, birthYear + x - table.firstYear))]!; // depois do último ano projetado, repete-o
    // A taxa de morte cresce na razão do estado; a chance de sobreviver, elevada a ela.
    alive *= (1 - row[x - table.firstAge]! / table.per) ** (local ? stateRatio(local, ratios, birthYear + x, x) : 1);
    outlook.average += alive;
    if (alive >= 0.25) outlook.quarter = x + 1;
    if (alive >= 0.1) outlook.tenth = x + 1;
  }
  return outlook;
}
