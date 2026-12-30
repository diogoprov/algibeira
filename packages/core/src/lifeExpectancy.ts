import { type DeathTable, LIFE_TABLE } from "./lifeTable.js";

// Até que idade vive quem nasceu num ano, no Brasil. Segue a pessoa pelas tábuas projetadas: a chance de morrer aos 70 é a prevista para o ano em que
// ela fizer 70, e não a de hoje. São chances, não dinheiro: aqui `number` serve.
export interface LifeOutlook {
  average: number; // idade média ao morrer de quem já chegou à idade de hoje
  quarter: number; // idade a que chega 1 em cada 4
  tenth: number; // idade a que chega 1 em cada 10
}

export function lifeOutlook(sex: "women" | "men", birthYear: number, year: number, table: DeathTable = LIFE_TABLE): LifeOutlook | null {
  const rows = table[sex];
  const last = table.firstAge + rows[0]!.length - 1; // depois desta idade a tábua junta todos
  const age = year - birthYear;
  if (age < table.firstAge || age > last) return null;
  const outlook: LifeOutlook = { average: age + 0.5, quarter: age, tenth: age }; // quem morre num ano viveu, em média, metade dele
  let alive = 1;
  for (let x = age; x <= last; x++) {
    const row = rows[Math.max(0, Math.min(rows.length - 1, birthYear + x - table.firstYear))]!; // depois do último ano projetado, repete-o
    alive *= 1 - row[x - table.firstAge]! / table.per;
    outlook.average += alive;
    if (alive >= 0.25) outlook.quarter = x + 1;
    if (alive >= 0.1) outlook.tenth = x + 1;
  }
  return outlook;
}
