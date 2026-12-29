// Ícones de traço do menu, desenhados em 24×24.
const PATHS = {
  inicio: "M4 11 12 4l8 7M6 10v10h12V10M10 20v-6h4v6",
  lancamentos: "M3 6h18v12H3zM3 10h18M7 15h4",
  planilha: "M4 4h16v16H4zM4 9h16M4 14h16M10 4v16",
  planejar: "M12 3a9 9 0 1 0 9 9M12 8a4 4 0 1 0 4 4M12 12l8-8M17 4v3h3",
  investimentos: "M3 17l6-6 4 4 8-8M15 7h6v6",
  dividas: "M3 10 12 4l9 6zM5 10v8M10 10v8M14 10v8M19 10v8M3 20h18",
  relatorio: "M6 3h9l4 4v14H6zM9 12h7M9 16h7M9 8h3",
  extratos: "M6 3h9l4 4v14H6zM9 14l2.5 2.5L16 12",
  importar: "M12 15V4M8 8l4-4 4 4M4 14v6h16v-6",
  ajustes: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4",
};
export type IconName = keyof typeof PATHS;
export function Icon({ name }: { name: IconName }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
