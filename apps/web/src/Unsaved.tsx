import { useLayoutEffect } from "react";
import { list } from "./format";

// Cartões com mudanças que só estão na tela. Trocar de tela ou de ano desmonta o cartão e as perde: o App pergunta antes.
const pending = new Set<string>();
export const unsavedCards = () => [...pending];

// Fechar ou recarregar também perderia as mudanças. No navegador, a página pergunta (App.tsx); as janelas do Mac e do
// Windows perguntam sozinhas, e para isso precisam saber o nome dos cartões. "" = nada a gravar.
interface Hosts {
  webkit?: { messageHandlers?: { unsaved?: { postMessage(text: string): void } } };
  chrome?: { webview?: { postMessage(text: string): void } };
}
export function tellWindow() {
  const { webkit, chrome } = window as unknown as Hosts;
  webkit?.messageHandlers?.unsaved?.postMessage(list([...pending]));
  chrome?.webview?.postMessage(list([...pending]));
}

// Fica ao lado do botão de gravar: avisa que falta gravar e registra o cartão.
export function Unsaved({ card, when }: { card: string; when: boolean }) {
  // Layout: o registro muda junto com o que aparece na tela, e não um instante depois.
  useLayoutEffect(() => {
    if (!when) return;
    pending.add(card);
    tellWindow();
    return () => {
      pending.delete(card);
      tellWindow();
    };
  }, [card, when]);
  return when ? <span className="unsaved">Há mudanças ainda não gravadas.</span> : null;
}
