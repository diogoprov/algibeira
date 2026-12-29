import { useState } from "react";

// Grava no servidor local e devolve a resposta; o erro traz a mensagem do servidor.
export async function send(path: string, body?: unknown, method = "POST"): Promise<unknown> {
  let r: Response;
  try {
    r = await fetch(`/api${path}`, { method, headers: { "x-finapp": "1", "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  } catch {
    throw new Error("Nada foi gravado. O servidor local está rodando?");
  }
  const json = (await r.json()) as unknown;
  if (!r.ok) throw new Error((json as { error: string }).error);
  return json;
}

// Estado de um formulário que grava: ocupado e erro.
export function useSave() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Nada foi gravado.");
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, save };
}
