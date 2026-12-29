import type { ReactNode, Ref } from "react";

// Bloco recolhido: o título e um resumo ficam à vista; o clique abre o resto. `card` = cartão da tela;
// sem ele, é uma parte dentro de um cartão. `open` é só o estado inicial: depois, vale o clique.
export function Fold({ title, hint, card = false, open = false, ref, children }: {
  title: string; hint?: string; card?: boolean; open?: boolean; ref?: Ref<HTMLDetailsElement>; children: ReactNode;
}) {
  const Title = card ? "h2" : "h3";
  return (
    <details className={card ? "fold card" : "fold"} open={open} ref={ref}>
      <summary><Title>{title}</Title>{hint && <span>{hint}</span>}</summary>
      {children}
    </details>
  );
}
