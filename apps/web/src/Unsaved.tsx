import { useLayoutEffect } from "react";

// Cartões com mudanças que só estão na tela. Trocar de tela ou de ano desmonta o cartão e as perde: o App pergunta antes.
const pending = new Set<string>();
export const unsavedCards = () => [...pending];

// Fica ao lado do botão de gravar: avisa que falta gravar e registra o cartão.
export function Unsaved({ card, when }: { card: string; when: boolean }) {
  // Layout: o registro muda junto com o que aparece na tela, e não um instante depois.
  useLayoutEffect(() => {
    if (!when) return;
    pending.add(card);
    return () => void pending.delete(card);
  }, [card, when]);
  return when ? <span className="unsaved">Há mudanças ainda não gravadas.</span> : null;
}
