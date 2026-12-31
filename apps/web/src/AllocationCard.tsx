import { type FormEvent, useEffect, useState } from "react";
import { Decimal } from "decimal.js";
import { type Allocation, allocationRows, type AssetClass, classedAssets, classSlices, classSlots, defaultClass, furthestBelow, KNOWN_CLASSES } from "./allocation";
import { send, useSave } from "./api";
import { LoadError } from "./connection";
import { typed } from "./Debts";
import { NegativeNote, Pie } from "./figures";
import { brl, comma, formatBRL, list } from "./format";
import type { AccountPosition } from "./netWorth";
import type { Part } from "./summary";
import { Unsaved } from "./Unsaved";
import { read } from "./WealthCards";

const day = (d: string) => d.split("-").reverse().join("/");

// Quanto há em cada classe de ativo e a distância até a divisão que o usuário escolheu.
export function AllocationCard({ version, balances, onSaved }: { version: unknown; balances: Part[]; onSaved: () => void }) {
  const [positions, setPositions] = useState<AccountPosition[] | null>(null);
  const [classes, setClasses] = useState<AssetClass[]>([]);
  const [goals, setGoals] = useState<Record<string, string>>({}); // texto digitado, por classe
  const [added, setAdded] = useState<string[]>([]);
  const [fresh, setFresh] = useState("");
  const [edited, setEdited] = useState(false);
  const [saved, setSaved] = useState(false);
  const { busy, error, setError, save } = useSave();
  const show = (a: Allocation) => {
    setClasses(a.classes);
    setEdited(false);
    setGoals(Object.fromEntries(a.goals.map((g) => [g.className, comma(g.percent)])));
  };
  useEffect(() => {
    Promise.all([read<AccountPosition[]>("/positions"), read<Allocation>("/allocation")]).then(([p, a]) => {
      setPositions(p);
      show(a);
    }, () => setError("Não consegui ler a divisão da carteira."));
  }, [version]);
  if (!positions) return error ? <LoadError>{error}</LoadError> : null;
  if (positions.length === 0) return null;

  const { assets: all, noRate } = classedAssets(positions, classes);
  const assets = all.filter((a) => !a.value.isZero());
  const used = [...new Set([...assets.flatMap((a) => a.className ?? []), ...Object.keys(goals), ...added])];
  const options = [...new Set([...KNOWN_CLASSES, ...used])].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const sum = used.reduce((s, c) => s.plus(typed(goals[c] ?? "") ?? 0), new Decimal(0));
  const complete = sum.eq(100);
  // Toda classe em uso entra com meta, mesmo zero, para ter a sua linha.
  const rows = allocationRows(assets, used.map((c) => ({ className: c, percent: typed(goals[c] ?? "") ?? "0" })));
  const slots = classSlots(rows);
  const named = rows.map((r) => ({ name: r.className ?? "Sem classe", amount: r.value }));
  const slices = classSlices(rows, slots);
  const below = complete ? furthestBelow(rows) : null;
  const unclassed = assets.filter((a) => a.className === null).length;
  // Conta com saldo digitado e sem posição importada: o app não sabe os ativos dela.
  const outside = balances.filter((b) => !new Decimal(b.amount).isZero() && !positions.some((p) => p.account === b.name)).map((b) => b.name);
  const dates = [...new Set(positions.filter((p) => p.brl !== null).map((p) => p.asOf))].sort().map(day);

  const edit = (change: () => void) => {
    setEdited(true);
    setSaved(false);
    setError(null);
    change();
  };
  const setClass = (account: string, asset: string, className: string) =>
    edit(() => setClasses([...classes.filter((c) => c.account !== account || c.asset !== asset), ...(className === "" ? [] : [{ account, asset, className }])]));
  const addClass = () => {
    const name = fresh.trim();
    if (name === "") return;
    const same = options.find((o) => o.toLocaleLowerCase("pt-BR") === name.toLocaleLowerCase("pt-BR"));
    edit(() => {
      setAdded([...added, same ?? name]);
      setFresh("");
    });
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSaved(false);
    // Zero ou vazio = sem meta, que vale 0%.
    const filled = used.filter((c) => !/^\s*(0+(,0+)?)?\s*$/.test(goals[c] ?? ""));
    const wrong = filled.find((c) => typed(goals[c]!) === null);
    if (wrong !== undefined) return setError(`${wrong}: use uma porcentagem como 12,5, ou deixe vazio.`);
    void save(async () => {
      show((await send("/allocation", { classes, goals: filled.map((className) => ({ className, percent: typed(goals[className]!)! })) })) as Allocation);
      setSaved(true);
      onSaved();
    });
  };

  return (
    <section className="card">
      <h2>Divisão por classe</h2>
      <p className="card-sub">
        Digite quanto da carteira você quer em cada classe, e o app calcula a distância até lá. É só a conta da sua meta, não uma recomendação de investimento.
      </p>
      {below && <p><strong>Mais longe da sua meta: {below.className}.</strong> {brl(below.gap)} abaixo.</p>}
      <form onSubmit={submit}>
        <div className="pie-row">
        <Pie slices={slices} label="Divisão da carteira por classe, hoje" />
        <div className="scroll-x">
          <table className="mini goals">
            <thead>
              <tr>
                <th scope="col">Classe</th><th scope="col" className="num">Hoje (R$)</th><th scope="col" className="num">Hoje</th>
                <th scope="col">Sua meta (%)</th><th scope="col" className="num">Distância (R$)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ className: c, value, percent, gap }) => (
                <tr key={c ?? ""}>
                  <th scope="row"><span className="swatch" style={{ background: slots.has(c) ? (slots.get(c) ? `var(--series-${slots.get(c)})` : "var(--rest)") : "transparent" }} /> {c ?? "Sem classe"}</th>
                  <td className="num">{formatBRL(value)}</td>
                  <td className="num">{comma(percent)}%</td>
                  <td>{c !== null && <input aria-label={`Meta: ${c}`} inputMode="decimal" size={6} value={goals[c] ?? ""} onChange={(e) => edit(() => setGoals({ ...goals, [c]: e.target.value }))} />}</td>
                  <td className="num">{!complete || gap === null ? "—" : new Decimal(gap).isZero() ? "na meta" : `${gap.startsWith("-") ? "passa" : "falta"} ${formatBRL(gap.replace("-", ""))}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </div>
        {slices.some((s) => s.name.startsWith("Outras (")) && <p className="card-sub">Em cinza, as classes menores, somadas numa fatia só no gráfico.</p>}
        <NegativeNote parts={named} />
        {!sum.isZero() && !complete && <p className="card-sub">As metas somam {comma(sum.toString())}%. Para ver a distância, precisam somar 100%.</p>}
        {complete && rows.some((r) => r.className !== null && r.goal === "0") && <p className="card-sub">Classe com a meta vazia conta como 0%.</p>}
        {complete && unclassed > 0 && <p className="card-sub">Os ativos sem classe contam no total: classifique-os para a distância ficar certa.</p>}
        <details>
          <summary>Classe de cada ativo{unclassed > 0 && ` (${unclassed} sem classe)`}</summary>
          <div className="scroll-x">
            <table className="mini">
              <thead><tr><th scope="col">Ativo</th><th scope="col">Conta</th><th scope="col" className="num">Valor (R$)</th><th scope="col">Classe</th></tr></thead>
              <tbody>
                {[...assets].sort((a, b) => Number(a.className !== null) - Number(b.className !== null) || b.value.comparedTo(a.value)).map((a) => (
                  <tr key={`${a.account}|${a.asset}`}>
                    <th scope="row">{a.asset}</th>
                    <td>{a.account}</td>
                    <td className="num">{formatBRL(a.value.toFixed(2))}</td>
                    <td>
                      <select aria-label={`Classe de ${a.asset}`} value={a.className ?? ""} onChange={(e) => setClass(a.account, a.asset, e.target.value)}>
                        {defaultClass(a.asset) === null && <option value="">sem classe</option>}
                        {options.map((o) => <option key={o}>{o}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
        <div className="actions">
          <input aria-label="Nova classe" placeholder="Nova classe" maxLength={60} value={fresh} onChange={(e) => setFresh(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              addClass();
            }} />
          <button type="button" onClick={addClass}>Adicionar classe</button>
        </div>
        {error && <p role="alert">{error}</p>}
        {saved && fresh.trim() === "" && <p role="status">Divisão gravada.</p>}
        <div className="actions"><button className="primary" disabled={busy}>Gravar divisão</button><Unsaved card="Divisão por classe" when={edited || fresh.trim() !== ""} /></div>
      </form>
      <details>
        <summary>De onde vêm os valores</summary>
        <p className="card-sub">Última posição importada de cada conta ({list(dates)}). Saldo digitado depois disso não entra, porque não diz o valor de cada ativo.</p>
      </details>
      <p className="card-sub">
        {outside.length > 0 && ` Fora da conta, por não ter posição importada: ${list(outside)}.`}
        {noRate.length > 0 && ` Fora da conta, por faltar o dólar do mês: ${list(noRate)}.`}
      </p>
    </section>
  );
}
