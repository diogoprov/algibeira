import { type FormEvent, useState } from "react";
import { Decimal } from "decimal.js";
import { type Debt, type Installment } from "@finapp/core";
import { send, useSave } from "./api";
import { typed } from "./Debts";
import { brl, typedBRL } from "./format";

// Formulários da tela Dívidas e bens. O servidor confere e devolve a lista nova.
const BAD_AMOUNT = "Use um valor como 1.234,00.";
const exact = (text: string) => {
  const v = typed(text);
  return v && new Decimal(v).toFixed(2);
};

export function NewDebtForm({ on, onChange }: { on: string; onChange: (debts: Debt[]) => void }) {
  const empty = { name: "", start: on, first: "", count: "", amount: "", paid: "0" };
  const [draft, setDraft] = useState<typeof empty | null>(null);
  const { busy, error, setError, save } = useSave();
  if (!draft) return <div className="actions"><button onClick={() => setDraft(empty)}>Nova dívida</button></div>;
  const field = (key: keyof typeof empty) => ({ required: true, value: draft[key], onChange: (e: { target: { value: string } }) => setDraft({ ...draft, [key]: e.target.value }) });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const amount = exact(draft.amount);
    if (!amount) return setError(BAD_AMOUNT);
    void save(async () => {
      onChange((await send("/debts", { ...draft, amount, count: Number(draft.count), paid: Number(draft.paid) })) as Debt[]);
      setDraft(null);
    });
  };
  return (
    <form onSubmit={submit}>
      <div className="fields">
      <label>Nome <input autoFocus maxLength={60} placeholder="ex.: Financiamento do carro" {...field("name")} /></label>
      <label>Data do contrato <input type="date" max={on} {...field("start")} /></label>
      <label>Vencimento da 1ª parcela <input type="date" {...field("first")} /></label>
      <label>Número de parcelas <input inputMode="numeric" size={3} {...field("count")} /></label>
      <label>Valor de cada parcela (R$) <input inputMode="decimal" size={10} placeholder="ex.: 1.234,00" {...field("amount")} /></label>
      <label>Quantas já foram pagas <input inputMode="numeric" size={3} {...field("paid")} /></label>
      </div>
      <p className="card-sub">Para parcelas iguais e mensais. As já pagas entram pagas no vencimento, pelo valor cheio; dá para mudar uma a uma depois.</p>
      <div className="actions">
        <button className="primary" disabled={busy}>Gravar dívida</button>
        <button type="button" onClick={() => { setDraft(null); setError(null); }}>Cancelar</button>
      </div>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

export function PaymentForm({ debt, installment, suggested, on, onDone }: { debt: Debt; installment: Installment; suggested: string; on: string; onDone: (debts?: Debt[]) => void }) {
  const [date, setDate] = useState(installment.paid?.date ?? on);
  const [amount, setAmount] = useState(typedBRL(installment.paid?.amount ?? suggested));
  const { busy, error, setError, save } = useSave();
  const store = (paid: Installment["paid"]) => save(async () => onDone((await send(`/debts/${debt.id}`, { payment: { number: installment.number, paid } })) as Debt[]));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = exact(amount);
    if (!value) return setError(BAD_AMOUNT);
    void store({ date, amount: value });
  };
  return (
    <form className="filters wrap" onSubmit={submit}>
      <strong>Parcela {installment.number}</strong>
      <label>Paga em <input type="date" required max={on} value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <label>Valor pago (R$) <input autoFocus required inputMode="decimal" size={10} value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
      <button className="primary" disabled={busy}>Gravar pagamento</button>
      {installment.paid && <button type="button" disabled={busy} onClick={() => void store(null)}>Voltar para em aberto</button>}
      <button type="button" onClick={() => onDone()}>Cancelar</button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

export function QuoteForm({ debt, open, on, onChange }: { debt: Debt; open: Installment[]; on: string; onChange: (debts: Debt[]) => void }) {
  const [number, setNumber] = useState(open.at(-1)!.number);
  const [payDate, setPayDate] = useState(on);
  const [amount, setAmount] = useState("");
  const { busy, error, setError, save } = useSave();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const value = exact(amount);
    if (!value) return setError(BAD_AMOUNT);
    void save(async () => {
      onChange((await send(`/debts/${debt.id}`, { quote: { number, payDate, amount: value } })) as Debt[]);
      setAmount("");
    });
  };
  return (
    <details>
      <summary>Anotar uma cotação do banco</summary>
      <p className="card-sub">
        Quanto o banco cobra hoje para adiantar uma parcela. Com isso, o app calcula o desconto e compara amortizar com investir. A última parcela dá a conta mais
        precisa.
      </p>
      <form className="filters wrap" onSubmit={submit}>
        <label>
          Parcela{" "}
          <select value={open.some((i) => i.number === number) ? number : open.at(-1)!.number} onChange={(e) => setNumber(Number(e.target.value))}>
            {open.map((i) => <option key={i.number} value={i.number}>{i.number} ({brl(i.amount)})</option>)}
          </select>
        </label>
        <label>Pagando em <input type="date" required value={payDate} onChange={(e) => setPayDate(e.target.value)} /></label>
        <label>Banco cobra (R$) <input required inputMode="decimal" size={10} value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <button className="primary" disabled={busy}>Gravar cotação</button>
        {error && <p role="alert">{error}</p>}
      </form>
    </details>
  );
}

export function DeleteDebt({ debt, onChange }: { debt: Debt; onChange: (debts: Debt[]) => void }) {
  const [asking, setAsking] = useState(false);
  const { busy, error, save } = useSave();
  if (!asking) return <div className="actions"><button onClick={() => setAsking(true)}>Apagar dívida</button></div>;
  return (
    <div role="alert">
      <p>Apagar "{debt.name}", com as {debt.installments.length} parcelas e os pagamentos? Não dá para desfazer. Dívida quitada pode ficar: ela já não conta no total.</p>
      <div className="actions">
        <button className="danger" disabled={busy} onClick={() => void save(async () => onChange((await send(`/debts/${debt.id}`, undefined, "DELETE")) as Debt[]))}>Apagar de vez</button>
        <button onClick={() => setAsking(false)}>Manter</button>
      </div>
      {error && <p>{error}</p>}
    </div>
  );
}
