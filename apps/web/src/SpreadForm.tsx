import { Decimal } from "decimal.js";
import type { SpreadKind } from "@finapp/core";
import { brl } from "./format";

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
