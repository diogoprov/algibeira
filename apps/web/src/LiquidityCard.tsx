import { type FormEvent, useEffect, useState } from "react";
import { today } from "@finapp/core";
import type { Allocation, AssetClass } from "./allocation";
import { send, useSave } from "./api";
import { LoadError } from "./connection";
import { Empty, type Go } from "./Empty";
import { brl, formatBRL } from "./format";
import type { BudgetResponse } from "./grid";
import { bandRows, byLiquidity, liquidityRows, type LiquidityRow, type LiquidityTerm, termText } from "./liquidity";
import type { AccountBalance, AccountPosition } from "./netWorth";
import { type ReserveOption, reserveOptions } from "./reserve";
import { ReserveCard } from "./ReserveCard";
import { latestInvested } from "./summary";
import { Unsaved } from "./Unsaved";
import { read } from "./WealthCards";

interface Loaded { options: ReserveOption[]; classes: AssetClass[]; locked: string[]; years: BudgetResponse[] }

// Liquidez e reserva de emergência partem dos mesmos saldos, os de hoje, qualquer que seja o ano da tela.
export function LiquidityAndReserve({ version, classesVersion, onGo }: { version: unknown; classesVersion: number; onGo: Go }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [terms, setTerms] = useState<LiquidityTerm[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const year = Number(today().slice(0, 4));
    Promise.all([
      read<AccountBalance[]>("/accounts"), read<AccountPosition[]>("/positions"), read<BudgetResponse>(`/budget/${year - 1}`), read<BudgetResponse>(`/budget/${year}`),
      read<Allocation>("/allocation"), read<LiquidityTerm[]>("/liquidity"),
    ]).then(([accounts, positions, before, current, allocation, saved]) => {
      const invested = latestInvested([before, current]);
      const locked = current.categories.filter((c) => c.kind === "investBalance" && c.locked).map((c) => c.name);
      setLoaded({ options: reserveOptions(accounts, positions, invested), classes: allocation.classes, locked, years: [before, current] });
      setTerms(saved);
      setFailed(false);
    }, () => setFailed(true));
  }, [version, classesVersion]);
  if (!loaded) return failed ? <LoadError>Não consegui ler a liquidez dos investimentos.</LoadError> : null;
  if (loaded.options.length === 0) {
    return (
      <Empty title="Nenhum saldo ainda" actions={[["Digitar saldo", () => onGo("contas")], ["Importar extrato", () => onGo("importar")]]}>
        Com o saldo das contas e dos investimentos, o app mostra em quanto tempo cada parte chega a você e quantos meses de despesa a sua reserva paga.
      </Empty>
    );
  }
  const rows = liquidityRows(loaded.options, loaded.classes, loaded.locked, terms).sort(byLiquidity);
  return (
    <>
      <LiquidityCard rows={rows} terms={terms} onSaved={setTerms} />
      <ReserveCard options={rows} years={loaded.years} version={version} />
    </>
  );
}

type Draft = { kind: string; days: string }; // kind: "" = padrão, "c", "u", "maturity" ou "locked"
const toDraft = (term: string | null): Draft => (term === null ? { kind: "", days: "" } : /^\d/.test(term) ? { kind: term.slice(-1), days: term.slice(0, -1) } : { kind: term, days: "" });
const keyOf = (r: { account: string; asset: string | null }) => JSON.stringify([r.account, r.asset]);

function LiquidityCard({ rows, terms, onSaved }: { rows: LiquidityRow[]; terms: LiquidityTerm[]; onSaved: (terms: LiquidityTerm[]) => void }) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({}); // só o que mudou
  const [saved, setSaved] = useState(false);
  const { busy, error, setError, save } = useSave();
  const bands = bandRows(rows);
  const assets = rows.filter((r) => r.asset !== null);
  const unknown = assets.filter((r) => r.term === null).length;
  const edit = (r: LiquidityRow, draft: Draft) => {
    setSaved(false);
    setError(null);
    setDrafts({ ...drafts, [keyOf(r)]: draft });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    const changed = assets.filter((r) => drafts[keyOf(r)] !== undefined).map((r) => ({ r, d: drafts[keyOf(r)]! }));
    const wrong = changed.find(({ d }) => (d.kind === "c" || d.kind === "u") && !/^\d{1,4}$/.test(d.days.trim()));
    if (wrong) return setError(`${wrong.r.asset}: digite o número de dias, como 30.`);
    const next = [
      ...terms.filter((t) => drafts[keyOf(t)] === undefined),
      ...changed.flatMap(({ r, d }) => (d.kind === "" ? [] : [{ account: r.account, asset: r.asset!, term: d.kind === "c" || d.kind === "u" ? `${Number(d.days)}${d.kind}` : d.kind }])),
    ];
    void save(async () => {
      onSaved((await send("/liquidity", { terms: next })) as LiquidityTerm[]);
      setDrafts({});
      setSaved(true);
    });
  };
  return (
    <section className="card">
      <h2>Liquidez</h2>
      <p className="card-sub">Em quanto tempo cada parte do seu dinheiro chega à conta, contado do pedido de resgate ou da venda.</p>
      <div className="scroll-x">
        <table className="mini">
          <thead><tr><th scope="col">Prazo</th><th scope="col" className="num">Valor (R$)</th><th scope="col" className="num">Somando os mais rápidos (R$)</th></tr></thead>
          <tbody>
            {bands.map((b) => (
              <tr key={b.name}>
                <th scope="row">{b.name}</th><td className="num">{formatBRL(b.value.toFixed(2))}</td><td className="num">{b.upTo === null ? "—" : formatBRL(b.upTo.toFixed(2))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {unknown > 0 && <p><strong>{unknown === 1 ? "Falta o prazo de 1 investimento." : `Falta o prazo de ${unknown} investimentos.`}</strong> O prazo de um fundo está na lâmina dele; o de previdência, com a seguradora.</p>}
      <p className="card-sub">Rápido não quer dizer sem perda: ações, fundos imobiliários, ETFs e Tesouro Direto são vendidos pelo preço do dia. Imposto não é descontado aqui, e dinheiro no exterior ainda precisa do câmbio.</p>
      <form onSubmit={submit}>
        <details>
          <summary>Prazo de cada investimento{unknown > 0 && ` (${unknown} sem prazo)`}</summary>
          <p className="card-sub">O padrão vem da classe do ativo. CDB e outros títulos ficam no vencimento, porque o arquivo da corretora não diz se há resgate antes: se o seu tiver liquidez diária, corrija aqui.</p>
          <div className="scroll-x">
            <table className="mini">
              <thead><tr><th scope="col">Investimento</th><th scope="col">Conta</th><th scope="col" className="num">Valor (R$)</th><th scope="col">Prazo</th></tr></thead>
              <tbody>
                {assets.map((r) => {
                  const d = drafts[keyOf(r)] ?? toDraft(r.own);
                  return (
                    <tr key={keyOf(r)}>
                      <th scope="row">{r.asset}</th>
                      <td>{r.account}</td>
                      <td className="num">{formatBRL(r.value.toFixed(2))}</td>
                      <td>
                        {(d.kind === "c" || d.kind === "u") && <><input aria-label={`Dias até receber: ${r.asset}`} inputMode="numeric" size={4} maxLength={4} value={d.days} onChange={(e) => edit(r, { ...d, days: e.target.value })} />{" "}</>}
                        <select aria-label={`Prazo de ${r.asset}`} value={d.kind} onChange={(e) => edit(r, { ...d, kind: e.target.value })}>
                          <option value="">{r.standard === null ? "falta informar" : `padrão: ${termText(r.standard, r.asset)}`}</option>
                          <option value="c">dias corridos</option><option value="u">dias úteis</option>
                          <option value="maturity">no vencimento</option><option value="locked">sem resgate agora</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="actions"><button className="primary" disabled={busy || Object.keys(drafts).length === 0}>Gravar prazos</button><Unsaved card="Liquidez" when={Object.keys(drafts).length > 0} /></div>
        </details>
        {error && <p role="alert">{error}</p>}
        {saved && <p role="status">Prazos gravados.</p>}
      </form>
      <p className="card-sub">{brl(rows.reduce((s, r) => s.plus(r.value), rows[0]!.value.times(0)).toFixed(2))} no total: último saldo de cada conta de banco e última posição importada de cada investimento.</p>
    </section>
  );
}
