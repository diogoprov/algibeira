import { useEffect, useState } from "react";
import { read } from "./WealthCards";

// Resposta de GET /inbox: arquivos da pasta de entrada ainda não importados.
export interface Inbox {
  path: string;
  files: { name: string; modified: number }[];
}

// Relê quando `version` muda e quando a pessoa volta ao app, que é quando costuma haver arquivo novo.
export function useInbox(version: unknown): { inbox: Inbox | null; error: boolean } {
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    const load = () =>
      void read<Inbox>("/inbox").then((next) => {
        if (!active) return;
        setInbox(next);
        setError(false);
      }, () => active && setError(true));
    load();
    window.addEventListener("focus", load);
    return () => {
      active = false;
      window.removeEventListener("focus", load);
    };
  }, [version]);
  return { inbox, error };
}

// O arquivo da pasta, como se tivesse sido solto na tela.
export async function openInboxFile({ name, modified }: Inbox["files"][number]): Promise<File> {
  const r = await fetch(`/api/inbox/file?nome=${encodeURIComponent(name)}`);
  if (!r.ok) throw new Error(((await r.json()) as { error: string }).error);
  return new File([await r.blob()], name, { lastModified: modified });
}
