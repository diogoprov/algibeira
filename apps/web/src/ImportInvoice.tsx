import { useEffect, useState } from "react";
import { type Currency, MONTH_NAME } from "@finapp/core";
import { categoryById } from "./categoryList";
import { reach } from "./connection";
import { brl, formatBRL } from "./format";
import { ImportError, type ImportProps, LeaveButton } from "./ImportLeave";
import { formatDate } from "./transactionList";

// Prévia da fatura do banco: o que já estava gravado, o que entra, o que sai e os recibos que
// ela resolve. Depois de gravar, a fatura no app é exatamente a do arquivo.

interface Item {
  date: string;
  description: string;
  categoryId: string;
  amount: string;
  currency: Currency;
  tag?: string | null; // só nas novas: o marcador das outras parcelas
  noted?: boolean; // só nas que saem: tem nota ou anexo
  yearly?: string | null; // só nas novas: mês do gasto anual que ela parece repetir
}
type Result =
  | { status: "duplicate" }
  | {
      status: "preview" | "imported";
      account: string;
      dueDate: string;
      total: string;
      warnings: { removesBank: boolean; closedMonth: boolean };
      month: { before: string; after: string }; // despesa do mês do vencimento
      ignoredPayments: number;
      matched: number;
      resolved: (Item & { billed: string })[];
      added: Item[];
      removed: Item[];
      repeated: (Item & { otherDueDate: string })[]; // também em `added`
    };

export function ImportInvoice({ file, more, onImported, onReset }: ImportProps) {
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [spread, setSpread] = useState(false);

  async function send(confirm: boolean) {
    setBusy(true);
    setError(null);
    const q = new URLSearchParams({ nome: file.name });
    if (confirm) q.set("confirmar", "1");
    if (confirm && accepted) q.set("aceito", "1");
    if (confirm && spread) q.set("diluir", "1");
    try {
      const r = await reach(`/api/import/invoice?${q}`, {
        method: "POST",
        headers: { "x-finapp": "1", "content-type": "application/octet-stream" },
        body: file,
      });
      const body = (await r.json()) as Result & { error?: string };
      if (!r.ok) return setError(body.error ?? `HTTP ${r.status}`);
      setResult(body);
      if (body.status === "imported") onImported();
    } catch {
      setError("Não consegui falar com o servidor local. Ele está rodando?");
    } finally {
      setBusy(false);
    }
  }

  // Só a prévia; roda uma vez por arquivo (quem usa passa key={arquivo}).
  useEffect(() => {
    void send(false);
  }, []);

  if (error) return <ImportError message={error} more={more} onReset={onReset} />;
  if (!result) return <p className="muted">Lendo…</p>;
  if (result.status === "duplicate") {
    return (
      <section className="card">
        <h2>Fatura já importada</h2>
        <div className="actions">
          <LeaveButton more={more} done onReset={onReset} />
        </div>
      </section>
    );
  }
  const month = `${MONTH_NAME[Number(result.dueDate.slice(5, 7)) - 1]} de ${result.dueDate.slice(0, 4)}`;
  const { removesBank, closedMonth } = result.warnings;
  const risky = result.status === "preview" && (removesBank || closedMonth || result.repeated.length > 0);
  return (
    <section className="card">
      <h2>{result.status === "imported" ? "Fatura gravada" : "Prévia da fatura: nada foi gravado ainda"}</h2>
      <p className="card-sub">
        {result.account}, vencimento {formatDate(result.dueDate)} · total {brl(result.total)}
        {result.ignoredPayments > 0 && " · o pagamento da fatura anterior não conta como despesa"}
      </p>
      <p>
        {result.matched} já no banco, {result.added.length} {result.added.length === 1 ? "nova" : "novas"},{" "}
        {result.resolved.length} {result.resolved.length === 1 ? "recibo resolvido" : "recibos resolvidos"},{" "}
        {result.removed.length} {result.removed.length === 1 ? "sai" : "saem"}.
      </p>
      {result.month.before !== result.month.after && (
        <p>
          Despesa de {month}: {brl(result.month.before)} → <strong>{brl(result.month.after)}</strong>
        </p>
      )}
      {risky && (
        <div className="skip-box" role="alert">
          {closedMonth && (
            <p>
              <strong>O mês de {month} já está fechado.</strong> Antes de gravar, veja se estas compras já não foram contadas em outro mês.
            </p>
          )}
          {removesBank && (
            <p>
              <strong>Esta fatura já veio do banco, e este arquivo tem compras a menos.</strong> Ele pode ser parcial. As compras que saem
              perdem a categoria e o marcador que você escolheu.
            </p>
          )}
          {result.repeated.length > 0 && (
            <>
              <p>
                <strong>Há compras iguais em outra fatura deste cartão.</strong> Confira o vencimento, que nas faturas da XP vem do nome do arquivo. Se
                gravar, elas contam nas duas:
              </p>
              <ul>
                {result.repeated.map((t, i) => (
                  <li key={i}>
                    {formatDate(t.date)}, {t.description}, {brl(t.amount)}: já está na fatura de {formatDate(t.otherDueDate)}
                  </li>
                ))}
              </ul>
            </>
          )}
          <label>
            <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} /> Conferi e quero gravar
          </label>
        </div>
      )}
      {result.added.some((t) => t.yearly) && (
        <div className="skip-box">
          <p>{result.added.filter((t) => t.yearly).map((t) => `${t.description}, ${brl(t.amount)}, parece o gasto anual de ${t.yearly!.split("-").reverse().join("/")}.`).join(" ")}</p>
          {result.status === "preview" && <label><input type="checkbox" checked={spread} onChange={(e) => setSpread(e.target.checked)} /> Contar também em 12 partes nas médias</label>}
        </div>
      )}
      {result.added.some((t) => t.tag) && <p>Parcela de compra que já tem marcador recebe o mesmo.</p>}
      <Items title="Novas compras, com a categoria sugerida" list={result.added} />
      <Items title="Recibos que estavam sem fatura" list={result.resolved} />
      <Items title="Saem: estão no app, mas não neste arquivo" list={result.removed} />
      <div className="actions">
        {result.status === "preview" && (
          <button className="primary" disabled={busy || (risky && !accepted)} onClick={() => void send(true)}>
            Gravar fatura
          </button>
        )}
        <LeaveButton more={more} done={result.status !== "preview"} onReset={onReset} />
      </div>
      {result.status === "imported" && (
        <p className="muted small">O que ficou em “Outros” está em Lançamentos, na aba Para revisar.</p>
      )}
    </section>
  );
}

function Items({ title, list }: { title: string; list: (Item & { billed?: string })[] }) {
  if (list.length === 0) return null;
  return (
    <details open>
      <summary>
        {title} ({list.length})
      </summary>
      <table className="mini">
        <tbody>
          {list.map((t, i) => (
            <tr key={i}>
              <td>{formatDate(t.date)}</td>
              <td>{t.description}</td>
              <td className="muted">{categoryById(t.categoryId)?.name}{t.tag && ` · marcador ${t.tag}`}{t.noted && " · a nota fica em Lançamentos, sem compra"}</td>
              <td className="num">
                {t.billed && `${t.currency === "USD" ? "US$ " : ""}${formatBRL(t.amount)} → `}
                {formatBRL(t.billed ?? t.amount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
