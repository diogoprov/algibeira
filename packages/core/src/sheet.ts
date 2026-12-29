// Aba de planilha já lida: linhas × colunas.
export type SheetCell = string | number | boolean | Date | null;
export type SheetGrid = readonly (readonly SheetCell[])[];
