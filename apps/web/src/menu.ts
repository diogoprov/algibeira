import type { IconName } from "./icons";

// O menu, em grupos: o que se usa sempre primeiro. Só o grupo aberto mostra as telas dele.
export const MENU = [
  { group: "Dia a dia", icon: "inicio", screens: { inicio: "Início", lancamentos: "Lançamentos", planilha: "Planilha" } },
  { group: "Entrada de dados", icon: "importar", screens: { importar: "Importar", extratos: "Conferir extratos" } },
  { group: "Planejar", icon: "planejar", screens: { projecao: "Projeção", metas: "Metas e cortes", esperados: "Renda e gastos esperados" } },
  { group: "Investimentos", icon: "investimentos", screens: { carteira: "Carteira", rentabilidade: "Rentabilidade", liquidez: "Liquidez e reserva", fundos: "Fundos imobiliários", acoes: "Ações" } },
  { group: "Vida", icon: "vida", screens: { aposentadoria: "Aposentadoria", objetivos: "Objetivos", ciclo: "Ciclo de vida", riscos: "Riscos e proteção" } },
  { group: "Patrimônio", icon: "dividas", screens: { dividas: "Dívidas", bens: "Bens" } },
  { group: "Relatórios", icon: "relatorio", screens: { ano: "Ano", mes: "Mês", marcadores: "Marcadores", ir: "Imposto de Renda" } },
  { group: "Ajustes", icon: "ajustes", screens: { contas: "Contas", categorias: "Categorias", aparencia: "Aparência" } },
] as const satisfies { group: string; icon: IconName; screens: Record<string, string> }[];

type KeysOf<T> = T extends unknown ? keyof T : never;
export type View = KeysOf<(typeof MENU)[number]["screens"]>;
type Group = (typeof MENU)[number]["group"];

export const SCREENS = MENU.map(({ group, icon, screens }) => ({ group, icon, screens: Object.entries(screens) as [View, string][] }));
export const VIEWS = SCREENS.flatMap((g) => g.screens.map(([view]) => view));
export const groupOf = (view: View): Group => SCREENS.find((g) => g.screens.some(([v]) => v === view))!.group;

// Fora do menu, "Ano" e "Mês" sozinhos não dizem de quê.
const LONG: Partial<Record<View, string>> = { ano: "Relatório do ano", mes: "Relatório do mês", ir: "Resumo para o Imposto de Renda" };
export const titleOf = (view: View): string => LONG[view] ?? SCREENS.flatMap((g) => g.screens).find(([v]) => v === view)![1];

// Endereços de antes da divisão do menu: abrem a primeira parte da tela antiga.
export const OLD_VIEWS: Record<string, View> = { planejar: "projecao", investimentos: "carteira", relatorio: "ano", ajustes: "contas" };
