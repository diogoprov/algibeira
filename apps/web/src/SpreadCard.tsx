import { useState } from "react";
import { Decimal } from "decimal.js";
import { MONTH_ABBR } from "@finapp/core";
import { send, useSave } from "./api";
import { Fold } from "./Fold";
import { brl, formatBRL } from "./format";
import { SpreadForm } from "./SpreadForm";
import { SPREAD_LABEL, type SpreadChoice, spreadName, type SpreadTarget, type StoredSpread, targetOf } from "./spreads";

const label = (month: string) => `${MONTH_ABBR[Number(month.slice(5)) - 1]}/${month.slice(0, 4)}`;

// Quadro com tudo o que está diluído. É também onde o app pergunta quando um gasto anual parece ter voltado.
export function SpreadCard({ spreads, onChanged }: { spreads: readonly StoredSpread[]; onChanged: () => Promise<void> }) {
  const [editing, setEditing] = useState<number | null>(null);
  const [last, setLast] = useState<{ text: string; target: SpreadTarget; before: SpreadChoice } | null>(null);
  const { busy, error, save } = useSave();
  const apply = (target: SpreadTarget, kind: SpreadChoice, before: SpreadChoice, what: string) =>
    void save(async () => {
      setLast(null);
      await send("/spreads", { ...target, kind });
      await onChanged();
      setEditing(null);
      setLast({ target, before, text: kind === null ? `${what} voltou a contar inteiro.` : kind === "none" ? `${what} conta inteiro.` : `${what}: ${SPREAD_LABEL[kind]}.` });
    });
  const undo = () => void save(async () => {
    await send("/spreads", { ...last!.target, kind: last!.before });
    await onChanged();
    setLast(null);
  });
  const back = spreads.filter((s) => s.returned !== null);
  return (
    <Fold card open title="Gastos diluídos" hint={spreads.length === 0 ? "nenhum" : String(spreads.length)}>
      <p className="card-sub">
        Um gasto anual conta em 12 partes nas médias, nos alertas e nas metas; um que foi só desta vez sai das médias e dos alertas. A Planilha, os totais
        e a projeção continuam com o valor cheio.
      </p>
      {back.map((s) => {
        const [r, name] = [s.returned!, spreadName(s.returned!)];
        return (
          <div className="skip-box" key={s.id}>
            <p><strong>{spreadName(s)} parece ter voltado:</strong> {r.name && r.name !== s.name ? `${r.name}, ` : ""}{brl(r.amount)} em {label(r.month)}. Diluir também?</p>
            <div className="actions">
              <button className="primary" disabled={busy} onClick={() => apply(targetOf(r), "yearly", null, name)}>Sim, em 12 partes</button>
              <button disabled={busy} onClick={() => apply(targetOf(r), "once", null, name)}>Só desta vez</button>
              <button disabled={busy} onClick={() => apply(targetOf(r), "none", null, name)}>Não diluir</button>
            </div>
          </div>
        );
      })}
      {spreads.length === 0 ? <p>Para começar, clique em “diluir” numa compra grande em Lançamentos, ou num valor da Planilha.</p> : (
        <div className="scroll-x">
          <table className="mini">
            <thead><tr><th scope="col">Gasto</th><th scope="col">Mês</th><th scope="col" className="num">Valor</th><th scope="col">Como conta</th><th scope="col" aria-label="Ações"></th></tr></thead>
            <tbody>
              {spreads.map((s) => {
                const target = targetOf({ ...s, month: s.from });
                return (
                  <tr key={s.id}>
                    <th scope="row">{spreadName(s)}</th>
                    <td>{label(s.from)}</td>
                    <td className="num">{formatBRL(s.amount)}</td>
                    <td className="roomy">
                      {s.parts.length === 0 ? "O valor não está mais na Planilha" : s.kind === "once" ? "Fora da média" : `${brl(new Decimal(s.amount).div(12).toFixed(2))} por mês, até ${label(s.to)}`}
                      {editing === s.id && <SpreadForm what={spreadName(s)} amount={s.amount} current={s.kind} busy={busy} onApply={(kind) => apply(target, kind, s.kind, spreadName(s))} onClose={() => setEditing(null)} />}
                    </td>
                    <td><button className="link" disabled={busy} aria-expanded={editing === s.id} aria-label={`Mudar ${spreadName(s)}, ${label(s.from)}`} onClick={() => setEditing(editing === s.id ? null : s.id)}>mudar</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {last && <p role="status">{last.text} <button className="link" disabled={busy} onClick={undo}>Desfazer</button></p>}
    </Fold>
  );
}
