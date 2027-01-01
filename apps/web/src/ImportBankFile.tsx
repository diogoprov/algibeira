import { useEffect, useState } from "react";
import { reach } from "./connection";
import { formatBRL, inCurrency } from "./format";
import { ImportInvoice } from "./ImportInvoice";
import { ImportError, type ImportProps, LeaveButton } from "./ImportLeave";
import { formatDate } from "./transactionList";

// Extrato e fatura chegam com as mesmas extensões; quem distingue é o servidor, pelo conteúdo.
type PositionResult =
  | { kind: "position"; status: "duplicate" }
  | { kind: "position"; status: "preview" | "imported"; account: string; from: string; to: string; changed: number; unchanged: number; asOf: string; balance: string; currency: "BRL" | "USD"; onlySponsors: boolean };
type PayResult =
  | { kind: "pay"; status: "duplicate" }
  | { kind: "pay"; status: "preview" | "imported"; payer: string; period: string; income: string; repaid: string | null; social: string; withheld: string; fund: string; sponsor: string | null; healthBack: string | null; outside: string; replaces: boolean; yearly: boolean };
type StatementResult =
  | { status: "duplicate" }
  | { status: "not-statement" }
  | { status: "preview" | "imported" | "blocked"; account: string; from: string; to: string; ofx: boolean; inserted: number; unchanged: number; missing: number };
type Result = PositionResult | PayResult | (StatementResult & { kind?: undefined });

const formatMonth = (month: string) => month.split("-").reverse().join("/");

export function ImportBankFile({ file, more, onImported, onReset }: ImportProps) {
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(confirm: boolean) {
    setBusy(true);
    setError(null);
    try {
      const r = await reach(`/api/import/statement${confirm ? "?confirmar=1" : ""}`, {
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
  if (result.status === "not-statement") return <ImportInvoice file={file} more={more} onImported={onImported} onReset={onReset} />;
  if (result.kind === "pay") return <PaySlip result={result} busy={busy} more={more} onSave={() => void send(true)} onReset={onReset} />;
  if (result.kind === "position") {
    return (
      <section className="card">
        <h2>
          {
            {
              duplicate: "Extrato já importado",
              preview: "Prévia do extrato de investimento: nada foi gravado ainda",
              imported: "Extrato de investimento gravado",
            }[result.status]
          }
        </h2>
        {result.status !== "duplicate" && (
          <>
            <p className="card-sub">
              {result.account}, de {formatMonth(result.from)} a {formatMonth(result.to)} · os totais conferem
            </p>
            {result.onlySponsors && <p>Os saldos deste extrato já estão no app e não mudam. Agora entra a parte do governo de cada mês, para o Imposto de Renda.</p>}
            <p>
              Saldo em {formatDate(result.asOf)}: {inCurrency(result.currency === "USD" ? "US$" : "R$", result.balance)}. {result.changed}{" "}
              {result.changed === 1 ? "mês novo ou alterado" : "meses novos ou alterados"}, {result.unchanged} já no app.
            </p>
            <p className="muted small">Estes saldos valem no lugar dos que vieram da planilha. Os digitados por você não mudam.</p>
          </>
        )}
        <div className="actions">
          {result.status === "preview" && (
            <button className="primary" disabled={busy} onClick={() => void send(true)}>
              Gravar extrato
            </button>
          )}
          <LeaveButton more={more} done={result.status !== "preview"} onReset={onReset} />
        </div>
      </section>
    );
  }
  return (
    <section className="card">
      <h2>
        {
          {
            duplicate: "Extrato já importado",
            preview: "Prévia do extrato: nada foi gravado ainda",
            imported: "Extrato gravado",
            blocked: "Extrato recusado: nada foi gravado",
          }[result.status]
        }
      </h2>
      {result.status !== "duplicate" && (
        <>
          <p className="card-sub">
            {result.account}, de {formatDate(result.from)} a {formatDate(result.to)} · {result.ofx ? "o OFX não traz o saldo de cada lançamento: confira o número de lançamentos com o banco" : "os saldos conferem"}
          </p>
          <p>
            {result.inserted} {result.inserted === 1 ? "lançamento novo" : "lançamentos novos"}, {result.unchanged} já no app.
            {result.status === "preview" && result.inserted === 0 && " Vale gravar mesmo assim: o app passa a saber que o extrato cobre este período."}
          </p>
        </>
      )}
      {result.status === "blocked" && (
        <p role="alert">
          {result.missing} {result.missing === 1 ? "lançamento já gravado não está" : "lançamentos já gravados não estão"} neste
          arquivo, embora ele cubra o mesmo período. Gravar poderia contar em dobro.
        </p>
      )}
      {result.status === "imported" && (
        <p className="muted small">Na grade entram só os rendimentos. O resto está na tela Extratos, para conferir com o orçamento.</p>
      )}
      <div className="actions">
        {result.status === "preview" && (
          <button className="primary" disabled={busy} onClick={() => void send(true)}>
            Gravar extrato
          </button>
        )}
        <LeaveButton more={more} done={result.status !== "preview"} onReset={onReset} />
      </div>
    </section>
  );
}

function PaySlip({ result: r, busy, more, onSave, onReset }: { result: PayResult; busy: boolean; more: boolean; onSave: () => void; onReset: () => void }) {
  const isYear = r.status !== "duplicate" && r.period.length === 4;
  const what = isYear ? "Informe de rendimentos" : "Holerite";
  const rows: [string, string | null][] = r.status === "duplicate" ? [] : [
    ["Renda tributável, com férias e sem 13º", r.income], ["Devolvido, como reposição ao erário", r.repaid], ["INSS ou previdência oficial", r.social], ["Imposto retido, sem o do 13º", r.withheld],
    ["Fundo do servidor: sua parte", r.fund], ["Fundo do servidor: parte do governo", r.sponsor], ["Ressarcimento do plano de saúde", r.healthBack], ["Recebido e fora da conta: isento ou 13º", r.outside],
  ];
  return (
    <section className="card">
      <h2>{{ duplicate: "Arquivo já importado", preview: `Prévia: ${what.toLowerCase()}, nada foi gravado ainda`, imported: `${what} gravado` }[r.status]}</h2>
      {r.status !== "duplicate" && (
        <>
          <p className="card-sub">{r.payer} · {isYear ? `ano de ${r.period}` : `pago em ${formatMonth(r.period)}, conta no imposto de ${r.period.slice(0, 4)}`}</p>
          <table className="mini">
            <thead><tr><th scope="col">Em R$</th><th scope="col" className="num">Valor</th></tr></thead>
            <tbody>{rows.filter(([label, v], i) => i === 0 || (v !== null && Number(v) !== 0) || label.startsWith("Imposto")).map(([label, v]) => <tr key={label}><th scope="row">{label}</th><td className="num">{formatBRL(v!)}</td></tr>)}</tbody>
          </table>
          {r.status === "preview" && r.replaces && <p><strong>Já há um {isYear ? "informe deste ano" : "holerite deste mês"} desta fonte.</strong> Gravar troca os valores pelos deste arquivo.{!isYear && " Se os dois foram pagos no mês, digite a soma do ano em Imposto de Renda."}</p>}
          {!isYear && Number(r.fund) > 0 && <p>O holerite não mostra a parte do governo no fundo: ela vem do extrato da FUNPRESP.</p>}
          {r.yearly && <p>O informe de {r.period.slice(0, 4)} desta fonte já está no app e vale no lugar dos holerites.</p>}
          {isYear && <p>O informe vale no lugar dos holerites deste ano. Ele não separa o que você devolveu ao empregador.</p>}
          <p className="muted small">Serve só para Relatórios, Imposto de Renda. Não muda o orçamento: o salário já entra pelo extrato do banco. O app não guarda CPF, matrícula nem conta.</p>
        </>
      )}
      <div className="actions">
        {r.status === "preview" && <button className="primary" disabled={busy} onClick={onSave}>Gravar {what.toLowerCase()}</button>}
        <LeaveButton more={more} done={r.status !== "preview"} onReset={onReset} />
      </div>
    </section>
  );
}
