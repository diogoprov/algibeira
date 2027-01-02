import { useState } from "react";
import { Decimal } from "decimal.js";
import type { SpreadKind } from "@finapp/core";
import { send, useSave } from "./api";
import { brl } from "./format";
import { SPREAD_LABEL, type SpreadChoice, type SpreadTarget } from "./spreads";

// Grava a escolha, relê os dados e guarda como desfazer.
export function useSpread(reload: () => Promise<void> | void) {
  const [last, setLast] = useState<{ text: string; target: SpreadTarget; before: SpreadChoice } | null>(null);
  const { busy, error, save } = useSave();
  const write = (target: SpreadTarget, kind: SpreadChoice, next: typeof last, onDone?: () => void) => void save(async () => {
    setLast(null);
    await send("/spreads", { ...target, kind });
    await reload();
    setLast(next);
    onDone?.();
  });
  const apply = (target: SpreadTarget, kind: SpreadChoice, before: SpreadChoice, what: string, onDone?: () => void) =>
    write(target, kind, { target, before, text: kind === null || kind === "none" ? `${what} conta inteiro nas médias.` : `${what}: ${SPREAD_LABEL[kind]}.` }, onDone);
  const notice = (
    <>
      {error && <p role="alert">{error}</p>}
      {last && <p role="status">{last.text} <button type="button" className="link" disabled={busy} onClick={() => write(last.target, last.before, null)}>Desfazer</button></p>}
    </>
  );
  return { busy, apply, notice };
}

// Como um gasto grande conta nas médias. Grupo, e não formulário: também aparece dentro do editor da Planilha.
export function SpreadForm({ what, amount, current, busy, onApply, onClose }: {
  what: string; amount: string; current: SpreadKind | null; busy: boolean; onApply: (kind: SpreadKind | null) => void; onClose: () => void;
}) {
  return (
    <div className="split filters wrap" role="group" aria-label={`Diluir ${what}`} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } }}>
      <span>Esse gasto volta todo ano? Muda médias, alertas e metas; o valor do mês fica igual.</span>
      <button type="button" autoFocus disabled={busy || current === "yearly"} onClick={() => onApply("yearly")}>Todo ano: 12 partes de {brl(new Decimal(amount).div(12).toFixed(2))}</button>
      <button type="button" disabled={busy || current === "once"} onClick={() => onApply("once")}>Só desta vez: fora da média</button>
      {current !== null && <button type="button" disabled={busy} onClick={() => onApply(null)}>Parar de diluir</button>}
      <button type="button" onClick={onClose}>Cancelar</button>
    </div>
  );
}
