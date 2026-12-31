import { reach } from "./connection";
import { useFresh } from "./WealthCards";

// Resposta de GET /inbox: arquivos da pasta de entrada ainda não importados.
export interface Inbox {
  path: string;
  files: { name: string; modified: number }[];
}

export function useInbox(version: unknown): { inbox: Inbox | null; error: boolean } {
  const { value, error } = useFresh<Inbox>("/inbox", version);
  return { inbox: value, error };
}

// O arquivo da pasta, como se tivesse sido solto na tela.
export async function openInboxFile({ name, modified }: Inbox["files"][number]): Promise<File> {
  const r = await reach(`/api/inbox/file?nome=${encodeURIComponent(name)}`);
  if (!r.ok) throw new Error(((await r.json()) as { error: string }).error);
  return new File([await r.blob()], name, { lastModified: modified });
}
