import { type ReactNode, useEffect, useSyncExternalStore } from "react";

// O servidor local respondeu à última chamada? Quando ele para, o App mostra um aviso só, em vez de um erro por cartão.
let offline = false;
let failedCards = 0; // cartões que não conseguiram ler e precisam ser montados de novo quando ele voltar
const listeners = new Set<() => void>();
function mark(next: boolean) {
  if (next === offline) return;
  offline = next;
  for (const listener of listeners) listener();
}

// Toda chamada ao servidor local passa por aqui. Resposta de um pedido feito antes da queda pode chegar depois dela: não
// prova que ele voltou.
let calls = 0;
let failedAt = 0;
export async function reach(path: string, init?: RequestInit): Promise<Response> {
  const call = ++calls;
  try {
    const r = await fetch(path, init);
    if (call > failedAt) mark(false);
    return r;
  } catch (e) {
    failedAt = calls;
    mark(true);
    throw e;
  }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const useOffline = () => useSyncExternalStore(subscribe, () => offline);
export const hasFailedCards = () => failedCards > 0;

// Erro de leitura de um cartão. Some enquanto o aviso geral está na tela.
export function LoadError({ children }: { children: ReactNode }) {
  useEffect(() => {
    failedCards++;
    return () => void failedCards--;
  }, []);
  return useOffline() ? null : <p role="alert">{children}</p>;
}
