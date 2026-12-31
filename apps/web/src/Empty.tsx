import type { ReactNode } from "react";
import { type Goto } from "./Home";

export type Go = (to: Goto) => void;

// Tela sem dados: diz o que falta e leva até onde se resolve.
export function Empty({ title, children, actions }: { title: string; children: ReactNode; actions: [string, () => void][] }) {
  return (
    <section className="card empty-state">
      <h2>{title}</h2>
      <p>{children}</p>
      <div className="actions">
        {actions.map(([label, onClick], i) => <button key={label} className={i === 0 ? "primary" : undefined} onClick={onClick}>{label}</button>)}
      </div>
    </section>
  );
}

const STEPS: [Goto, string, string][] = [
  ["importar", "Traga uma fatura ou um extrato", "A fatura do cartão já entra no orçamento. No extrato da conta, você confirma cada lançamento em Conferir extratos."],
  ["esperados", "Diga quanto espera receber e gastar", "Com isso, o app calcula a sobra prevista para os próximos dois anos."],
  ["contas", "Cadastre suas contas de investimento", "Digite o saldo do mês ou importe o extrato da corretora."],
  ["dividas", "Anote suas dívidas", "Elas saem da conta do seu patrimônio."],
  ["bens", "Anote carro e imóvel", "Eles entram na conta do seu patrimônio."],
];

// Primeiro uso: por onde começar, em qualquer ordem.
export function Welcome({ onGo }: { onGo: Go }) {
  return (
    <>
      <section className="card hero">
        <div className="hero-value">Vamos começar</div>
        <p>O app ainda não tem dados. Comece pelo passo que preferir; dá para fazer os outros depois.</p>
      </section>
      <div className="steps">
        {STEPS.map(([to, title, text]) => (
          <button key={to} className="card tile" onClick={() => onGo(to)}>
            <strong>{title}</strong>
            <span className="stat-sub">{text}</span>
          </button>
        ))}
      </div>
    </>
  );
}
