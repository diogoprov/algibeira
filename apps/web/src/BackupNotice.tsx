import { LoadError } from "./connection";
import { useFresh } from "./WealthCards";

// Aviso de cópia de segurança que falhou ao abrir o app (GET /backup).
const MESSAGE = {
  local: "A cópia de segurança de hoje falhou. Veja se há espaço no disco e se a pasta FinApp/backup aceita arquivos.",
  icloud: "A cópia de hoje ficou só neste computador: não consegui levá-la para o iCloud. Veja se há espaço no iCloud e se o app tem permissão para usá-lo.",
  attachments: "Os anexos ficaram só neste computador: não consegui levá-los para a nuvem. Veja se há espaço nela e se o app tem permissão para usá-la.",
  onedrive: "A cópia de hoje ficou só neste computador: não consegui levá-la para o OneDrive. Veja se há espaço no OneDrive e se a pasta FinApp dele aceita arquivos.",
};

export function BackupNotice() {
  const { value, error } = useFresh<{ failed: (keyof typeof MESSAGE)[] }>("/backup");
  if (error) return <LoadError>Não consegui saber se a cópia de segurança de hoje foi feita.</LoadError>;
  return value?.failed.map((place) => <p key={place} className="card notice" role="alert">{MESSAGE[place]} Para tentar de novo, feche e abra o app.</p>);
}
