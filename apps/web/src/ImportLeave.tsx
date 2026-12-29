// O que toda prévia de arquivo recebe, e os botões para sair dela.
export interface ImportProps {
  file: File;
  more: boolean; // há outros arquivos esperando
  onImported: () => void;
  onReset: () => void; // abre o próximo da fila ou, sem fila, limpa a tela
}

// done: não resta nada a gravar neste arquivo.
export function LeaveButton({ more, done = false, onReset }: Pick<ImportProps, "more" | "onReset"> & { done?: boolean }) {
  return (
    <button className={more && done ? "primary" : undefined} onClick={onReset}>
      {done ? (more ? "Próximo arquivo" : "Importar outro") : more ? "Pular este" : "Cancelar"}
    </button>
  );
}

export function ImportError({ message, more, onReset }: Pick<ImportProps, "more" | "onReset"> & { message: string }) {
  return (
    <>
      <p role="alert">{message}</p>
      {more && (
        <div className="actions">
          <LeaveButton more done onReset={onReset} />
        </div>
      )}
    </>
  );
}
