import { useCallback, useEffect, useState } from "react";
import { type Decision, formatBRL, KIND_LABEL, type LineStatus, MONTH_ABBR } from "@finapp/core";
import { Empty, type Go } from "./Empty";
import { allCategories, categoryById } from "./categoryList";
import { formatDate } from "./transactionList";

// Tela Extratos: conferência das contas com o orçamento, mês a mês. O extrato não muda o orçamento;
// só entram na grade os rendimentos e o que o usuário mandar lançar aqui.

interface Line {
  id: number;
  account: string;
  date: string;
  description: string;
  amount: string;
  decision: Decision | null;
  status: LineStatus;
  categoryId: string | null;
}
interface Data {
  lines: Line[];
  open: { year: number; month: number; categoryId: string; amount: string; missing: string }[];
}

const STATUS: Record<LineStatus, string> = {
  pending: "A decidir",
  budgeted: "No orçamento",
  entry: "Lançado",
  yield: "Rendimento",
  outside: "Fora do orçamento",
  transfer: "Entre contas suas",
  invoice: "Pagamento de fatura",
};
const categoryOptions = () => (["income", "expense", "investContribution"] as const).map((k) => (
  <optgroup key={k} label={KIND_LABEL[k]}>
    {allCategories().filter((c) => c.kind === k && !c.hidden).map((c) => (
      <option key={c.id} value={c.id}>
        {c.group} › {c.name}
      </option>
    ))}
  </optgroup>
));
const monthLabel = (m: string) => `${MONTH_ABBR[Number(m.slice(5)) - 1]}/${m.slice(0, 4)}`;

export function Statements({ onChanged, onGo }: { onChanged: () => void; onGo: Go }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [onlyPending, setOnlyPending] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/statements");
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setData((await r.json()) as Data);
    } catch {
      setError("Não consegui falar com o servidor local. Ele está rodando?");
    }
  }, []);
  useEffect(() => void load(), [load]);

  async function decide(line: Line, decision: Decision | null, categoryId: string | null) {
    setError(null);
    try {
      const r = await fetch(`/api/statements/${line.id}/decision`, {
        method: "POST",
        headers: { "x-finapp": "1", "content-type": "application/json" },
        body: JSON.stringify({ decision, categoryId }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      await load(); // uma decisão pode mudar a conferência dos outros lançamentos do mês
      onChanged();
    } catch {
      setError("A escolha não foi gravada. O servidor local está rodando?");
    }
  }

  if (!data) return error ? <p role="alert">{error}</p> : <p className="muted">Lendo…</p>;
  if (data.lines.length === 0) {
    return (
      <Empty title="Nenhum extrato ainda" actions={[["Importar extrato", () => onGo("importar")]]}>
        Aqui você confere o que entrou e saiu da conta e diz o que cada lançamento é. Traga o extrato da XP, do Itaú ou do Inter.
      </Empty>
    );
  }

  const months = [...new Set(data.lines.map((l) => l.date.slice(0, 7)))].sort().reverse();
  const current = month ?? months[0]!;
  const inMonth = data.lines.filter((l) => l.date.startsWith(current));
  const pendingIn = (m: string) => data.lines.filter((l) => l.status === "pending" && l.date.startsWith(m)).length;
  const shown = onlyPending ? inMonth.filter((l) => l.status === "pending") : inMonth;
  const open = data.open.filter((o) => `${o.year}-${String(o.month).padStart(2, "0")}` === current);

  return (
    <>
      <nav aria-label="Mês" className="tabs">
        {months.map((m) => (
          <button key={m} aria-pressed={m === current} onClick={() => setMonth(m)}>
            {monthLabel(m)}
            {pendingIn(m) > 0 && ` (${pendingIn(m)} a decidir)`}
          </button>
        ))}
      </nav>
      {error && <p role="alert">{error}</p>}
      {open.length > 0 && (
        <section className="card">
          <h2>No orçamento, mas não nos extratos</h2>
          <p className="card-sub">Passou por outra conta, ainda não aconteceu ou o valor é diferente.</p>
          <table className="mini">
            <tbody>
              {open.map((o) => (
                <tr key={o.categoryId}>
                  <td>{categoryById(o.categoryId)?.name}</td>
                  <td className="num">{formatBRL(o.amount)}</td>
                  <td className="muted">{o.missing !== o.amount && `falta achar ${formatBRL(o.missing)}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <div className="filters">
        <label>
          <input type="checkbox" checked={onlyPending} onChange={(e) => setOnlyPending(e.target.checked)} /> Só os a decidir
        </label>
      </div>
      <p className="card-sub">
        “Já no orçamento” só liga o lançamento ao valor que existe. “Falta lançar” soma o valor à categoria naquele mês.
        “Fora do orçamento” serve para empréstimo e acerto entre pessoas. Se o app ligou um lançamento errado, use “corrigir”: a sua escolha vale mais que a dele.
      </p>
      {shown.length === 0 ? (
        <p className="muted">Nada a decidir neste mês.</p>
      ) : (
        <div className="scroll">
          <table className="txns">
            <thead>
              <tr>
                <th scope="col">Data</th>
                <th scope="col">Conta</th>
                <th scope="col">Descrição</th>
                <th scope="col" className="num">Valor</th>
                <th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((l) => (
                <tr key={l.id}>
                  <td>{formatDate(l.date)}</td>
                  <td>{l.account}</td>
                  <td className="desc" title={l.description}>{l.description}</td>
                  <td className="num">{formatBRL(l.amount)}</td>
                  <td>{l.status === "pending" ? <Decide line={l} decide={decide} /> : <Settled line={l} decide={decide} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

type Decide = (line: Line, decision: Decision | null, categoryId: string | null) => Promise<void>;

// Escolha do usuário se desfaz; o que o app decidiu sozinho se corrige com uma escolha, que vence a dele.
function Settled({ line, decide }: { line: Line; decide: Decide }) {
  const [fixing, setFixing] = useState(false);
  return (
    <>
      {STATUS[line.status]}
      {line.categoryId && <span className="muted"> · {categoryById(line.categoryId)?.name}</span>}
      {line.decision ? (
        <button className="link keep" onClick={() => void decide(line, null, null)}>
          desfazer
        </button>
      ) : (
        <button className="link keep" aria-expanded={fixing} onClick={() => setFixing(!fixing)}>
          {fixing ? "cancelar" : "corrigir"}
        </button>
      )}
      {fixing && !line.decision && (
        <>
          {line.status === "invoice" && <p className="muted small">As compras da fatura já entram pelo cartão. “Falta lançar” contaria de novo.</p>}
          <Decide line={line} decide={(...choice) => decide(...choice).then(() => setFixing(false))} />
        </>
      )}
    </>
  );
}

function Decide({ line, decide }: { line: Line; decide: Decide }) {
  const [categoryId, setCategoryId] = useState("");
  const [missing, setMissing] = useState(false); // clicou sem dizer a categoria
  const choose = (decision: Decision) => {
    if (categoryId) void decide(line, decision, categoryId);
    else setMissing(true);
  };
  return (
    <div className="decide">
      <select aria-label={`Categoria de ${line.description}`} value={categoryId} onChange={(e) => { setCategoryId(e.target.value); setMissing(false); }}>
        <option value="">Escolha a categoria</option>
        {categoryOptions()}
      </select>
      <button onClick={() => choose("budgeted")}>Já no orçamento</button>
      <button onClick={() => choose("entry")}>Falta lançar</button>
      <button onClick={() => void decide(line, "outside", null)}>Fora do orçamento</button>
      {missing && <p role="alert">Escolha a categoria antes.</p>}
    </div>
  );
}
