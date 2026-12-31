// Tela, ano e mês no endereço (#planilha/2026 ou #inicio/2026-11), para recarregar sem voltar ao Início.
export interface Address<View extends string> {
  view: View;
  year: number;
  month: number | null; // null = o mês padrão do ano
}

// Início no ano de hoje, sem mês escolhido, fica sem nada no endereço: amanhã ele abre no período certo.
export function toHash({ view, year, month }: Address<string>, home: Address<string>): string {
  if (view === home.view && year === home.year && month === null) return "";
  return `#${view}/${year}${month === null ? "" : `-${String(month).padStart(2, "0")}`}`;
}

// Endereço que não dá para entender abre o Início. `old`: nomes que as telas já tiveram.
export function fromHash<View extends string>(hash: string, views: readonly View[], home: Address<View>, lastYear: number, old: Record<string, View> = {}): Address<View> {
  const m = /^#([a-z]+)\/(\d{4})(?:-(0[1-9]|1[0-2]))?$/.exec(hash);
  const view = views.find((v) => v === (old[m?.[1] ?? ""] ?? m?.[1]));
  const year = Number(m?.[2]);
  if (!m || view === undefined || year < 2000 || year > lastYear) return home;
  return { view, year, month: m[3] === undefined ? null : Number(m[3]) };
}
