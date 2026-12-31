import { useState } from "react";
import { type SimilarServices } from "@finapp/core";
import { reach } from "./connection";
import { Fold } from "./Fold";
import { brl } from "./format";
import { formatDate } from "./transactionList";

type State = { step: "idle" | "asking" } | { step: "error"; message: string } | { step: "done"; compared: number; groups: SimilarServices[] };

export function SimilarServicesCheck() {
  const [state, setState] = useState<State>({ step: "idle" });

  async function ask() {
    setState({ step: "asking" });
    try {
      const r = await reach("/api/services/similar", { method: "POST", headers: { "x-finapp": "1" } });
      const body = (await r.json()) as { error?: string; compared: number; groups: SimilarServices[] };
      setState(r.ok ? { step: "done", compared: body.compared, groups: body.groups } : { step: "error", message: body.error ?? "Não deu certo. Tente de novo." });
    } catch {
      setState({ step: "error", message: "O servidor do app não respondeu." });
    }
  }

  return (
    <Fold title="Serviços com a mesma função" hint="opcional, com IA neste computador">
      <p className="card-sub">
        Opcional: um modelo de IA instalado neste computador, pelo Bionic, procura serviços parecidos. Ele recebe só nomes e categorias, sem valores, e nada sai
        do computador. Leva perto de um minuto e usa uns 16 GB de memória, liberados cinco minutos depois.
      </p>
      <button type="button" disabled={state.step === "asking"} onClick={() => void ask()}>
        {state.step === "asking" ? "Procurando…" : state.step === "done" ? "Procurar de novo" : "Procurar serviços parecidos"}
      </button>
      <div aria-live="polite">
        {state.step === "asking" && <p>O modelo está lendo a lista. Pode continuar usando esta tela.</p>}
        {state.step === "error" && <p role="alert">{state.message}</p>}
        {state.step === "done" && state.groups.length === 0 && <p>Nenhum grupo encontrado entre {state.compared} serviços.</p>}
        {state.step === "done" && state.groups.map((g, i) => (
          <div key={i}>
            <p><strong>{g.reason}</strong></p>
            <ul>
              {g.services.map((s) => (
                <li key={s.name}>{s.name}: {s.monthly ? `${brl(s.amount)} por mês` : `${brl(s.amount)}, última cobrança em ${formatDate(s.last)}`}</li>
              ))}
            </ul>
            <p>{g.question}</p>
          </div>
        ))}
        {state.step === "done" && state.groups.length > 0 && <p className="card-sub">Sugestão do modelo, que pode errar; os valores são do app. Confira o que cada serviço inclui antes de cancelar.</p>}
      </div>
    </Fold>
  );
}
