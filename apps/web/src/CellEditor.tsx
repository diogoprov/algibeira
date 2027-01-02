import { type FormEvent, type KeyboardEvent, useState } from "react";
import { Decimal } from "decimal.js";
import { type Category, MONTH_NAME } from "@finapp/core";
import { send, useSave } from "./api";
import { brl, typedBRL, withSymbol } from "./format";
import type { GridCell } from "./grid";
import { SpreadForm, useSpread } from "./SpreadForm";
import { SPREAD_LABEL, type StoredSpread } from "./spreads";

type Answer = { saved: true } | { saved: false; closed: boolean; replaces: boolean; before: string | null };
type Question = Extract<Answer, { saved: false }> & { amount: string | null };

// Linha que abre sob a categoria clicada na Planilha. Edita só a parte da conta: o que veio de faturas e
// extratos aparece ao lado e muda em Lançamentos ou Extratos.
export function CellEditor({ category, year, month, cell, spreads, onSpread, onSaved, onClose }: {
  category: Category; year: number; month: number; cell: GridCell | undefined; spreads: readonly StoredSpread[]; onSpread: () => void; onSaved: () => void; onClose: () => void;
}) {
  const own = cell?.own ?? null;
  const rest = cell ? new Decimal(cell.amount).minus(own ?? 0) : new Decimal(0);
  const [amount, setAmount] = useState(own === null ? "" : typedBRL(own));
  const [question, setQuestion] = useState<Question | null>(null);
  const { busy, error, save } = useSave();
  const key = `${year}-${String(month).padStart(2, "0")}`;
  const spread = spreads.find((s) => s.txnId === null && s.categoryId === category.id && s.from === key);
  const [spreading, setSpreading] = useState(false);
  const spreader = useSpread(onSpread);
  const account = new Decimal(cell?.account ?? 0); // pode incluir linhas do extrato
  const when = `${MONTH_NAME[month - 1]} de ${year}`;

  const write = (value: string | null, confirmed: boolean) => save(async () => {
    const a = (await send("/budget/cell", { categoryId: category.id, month: key, amount: value, confirmed })) as Answer;
    if (a.saved) onSaved();
    else setQuestion({ ...a, amount: value });
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void write(question ? question.amount : amount, question !== null);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") onClose();
  };

  return (
    <form className="cell-editor filters wrap" onSubmit={submit} onKeyDown={onKeyDown} aria-label={`Editar ${category.name}, ${when}`}>
      <strong>{category.name}, {when}</strong>
      {question === null ? (
        <>
          <label>
            {rest.isZero() ? "Valor (R$)" : "Parte da conta (R$)"}{" "}
            <input autoFocus required inputMode="decimal" size={12} placeholder="ex.: 1.234,00" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          {!rest.isZero() && <span>+ {brl(rest)} de faturas e extratos, que continuam somando</span>}
          <button className="primary" disabled={busy}>Gravar</button>
          {cell?.provenance === "manual" && own !== null && <button type="button" disabled={busy} onClick={() => void write(null, false)}>Apagar o digitado</button>}
        </>
      ) : (
        <>
          <span role="status">
            De {question.before === null ? "vazio" : brl(question.before)} para {question.amount === null ? "vazio" : withSymbol("R$", question.amount)}.
            {question.closed && " Este mês já fechou."}
            {question.replaces && " O valor de hoje veio de um arquivo e não volta sozinho."}
            {question.amount !== null && " Nenhuma importação futura muda o valor digitado."}
          </span>
          <button autoFocus className="primary" disabled={busy}>{question.amount === null ? "Apagar" : "Gravar assim mesmo"}</button>
          <button type="button" disabled={busy} onClick={() => setQuestion(null)}>Voltar</button>
        </>
      )}
      {question === null && category.kind === "expense" && (account.gt(0) || spread) && (
       
        <button type="button" disabled={busy || spreader.busy} aria-expanded={spreading} onClick={() => setSpreading(!spreading)}>{spread ? `Nas médias: ${SPREAD_LABEL[spread.kind]}` : "Diluir nas médias"}</button>
      )}
      {!spreading && <button type="button" onClick={onClose}>Cancelar</button>}
      {spreading && <SpreadForm what={`${category.name}, ${when}`} amount={spread?.amount ?? account.toString()} current={spread?.kind ?? null} busy={spreader.busy} onApply={(kind) => spreader.apply({ categoryId: category.id, month: key }, kind, spread?.kind ?? null, category.name, () => setSpreading(false))} onClose={() => setSpreading(false)} />}
      {spreader.notice}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
