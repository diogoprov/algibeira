import { useRef, useState } from "react";
import { LoadError } from "./connection";
import { ImportBankFile } from "./ImportBankFile";
import { openInboxFile, useInbox } from "./inbox";
import { add, EMPTY, type FileState, go, next, type Queue, saved, stateOf, waiting } from "./importQueue";

// Tela Importar: soltar, escolher ou pegar da pasta de entrada um ou mais arquivos, ver a prévia de cada um e só então gravar.
// O arquivo vai para o servidor local (127.0.0.1) e fica só em memória; o original não muda.

const FILE_STATE: Record<FileState, string> = { open: "na tela", saved: "gravado", skipped: "não gravado", waiting: "na fila" };

export function Import({ onImported }: { onImported: () => void }) {
  const [queue, setQueue] = useState<Queue<File>>(EMPTY);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const drop = (files: File[]) => setQueue((q) => add(q, files));
  const file = queue.items[queue.current]?.file;
  const { inbox, error } = useInbox(queue);
  const [failed, setFailed] = useState<string | null>(null);
  const fresh = inbox?.files.filter((f) => !queue.items.some((i) => i.file.name === f.name && i.file.lastModified === f.modified)) ?? [];
  const review = () => {
    setFailed(null);
    Promise.all(fresh.map(openInboxFile)).then(drop, (e: unknown) => setFailed(e instanceof Error ? e.message : "Não consegui abrir os arquivos da pasta de entrada."));
  };

  return (
    <>
      <div
        className={`dropzone${over ? " is-over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          drop([...e.dataTransfer.files]);
        }}
      >
        <p className="dropzone-title">Solte um ou mais arquivos aqui</p>
        <p className="muted">
          ou{" "}
          <button className="link" onClick={() => input.current?.click()}>
            escolha no computador
          </button>
        </p>
        <p className="muted small">
          Faturas de cartão: XP (.csv) e Itaú (.xlsx), com o nome original, e
          Inter (.pdf). Extratos de conta: XP e Itaú (.pdf), Inter (.csv) e qualquer banco em OFX (.ofx). Extrato detalhado da FUNPRESP e
          extrato mensal da Global XP (.pdf). Posição detalhada da XP (.xlsx), com o nome original.
          Holerite e informe de rendimentos (.pdf), para o Imposto de Renda: servidor federal (Sigepe) e um modelo de empresa.
        </p>
        {inbox && <p className="muted small">O que você salvar em {inbox.path} também aparece aqui. O app não muda nem apaga os arquivos.</p>}
        <input
          ref={input}
          type="file"
          accept=".xlsx,.csv,.pdf,.ofx"
          hidden
          multiple
          onChange={(e) => {
            drop([...(e.target.files ?? [])]);
            e.target.value = ""; // escolher o mesmo arquivo de novo também conta
          }}
        />
      </div>

      {error && <LoadError>Não consegui ler a pasta de entrada.</LoadError>}
      {failed && <p role="alert">{failed}</p>}
      {fresh.length > 0 && (
        <section className="card">
          <h2>Na pasta de entrada ({fresh.length})</h2>
          <p className="card-sub">Ainda não gravados. Para tirar um da lista sem gravar, tire o arquivo da pasta.</p>
          <ul className="queue">{fresh.map((f) => <li key={f.name}>{f.name}</li>)}</ul>
          <div className="actions"><button className="primary" onClick={review}>Revisar {fresh.length === 1 ? "arquivo" : "arquivos"}</button></div>
        </section>
      )}

      {queue.items.length > 1 && (
        <section className="card">
          <h2>Arquivos ({queue.items.length})</h2>
          <p className="card-sub">Um por vez: cada um só entra quando você gravar.</p>
          <ol className="queue">
            {queue.items.map((item, i) => (
              <li key={i}>
                <button className="link" aria-current={i === queue.current || undefined} onClick={() => i !== queue.current && setQueue((q) => go(q, i))}>
                  {item.file.name}
                </button>
                <span className="muted">{FILE_STATE[stateOf(queue, i)]}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {file && <p className="file-name">Arquivo: {file.name}</p>}
      {/* A key faz cada arquivo começar do zero: a resposta atrasada de um não aparece no outro. */}
      {file && (
        <ImportBankFile
          key={queue.visit}
          file={file}
          more={waiting(queue) > 0}
          onImported={() => {
            setQueue((q) => saved(q, file));
            onImported();
          }}
          onReset={() => setQueue((q) => next(q) ?? EMPTY)}
        />
      )}
    </>
  );
}
