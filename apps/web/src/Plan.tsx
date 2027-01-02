import { useEffect, useState } from "react";
import { Decimal } from "decimal.js";
import { addMonths, type BudgetCell, categorySpending, compareInstalments, itemizedMonths, MONTH_ABBR, project, type ProjectedMonth, projectionBand, type RecurringRule, repeatedCharges, reviewSpending, splitParts, today, unusualMonths, variableTotals } from "@finapp/core";
import { type ExpectedInflation, inflationByYear } from "./annualReport";
import { send, useSave } from "./api";
import { LineChart } from "./chart";
import { LoadError } from "./connection";
import { typed, yearlyCdi } from "./Debts";
import { Empty, type Go } from "./Empty";
import { Expected } from "./Expected";
import { Fold } from "./Fold";
import { brl, comma, formatBRL, list, withSymbol } from "./format";
import { GoalsForm } from "./GoalsForm";
import type { View } from "./menu";
import { MonthSelect } from "./MonthSelect";
import type { MonthRates } from "./netWorth";
import { FROM, loadPlan, type PlanData, type SplitTransaction, TO, YEARS } from "./projection";
import { type Drop, Spending } from "./Spending";
import { SpreadCard } from "./SpreadCard";
import { evenedTransactions, type StoredSpread } from "./spreads";
import { read } from "./WealthCards";

const EXTRA_KEY = "finapp-renda-extra"; // o último valor digitado, só neste computador
const day = (iso: string) => iso.split("-").reverse().join("/");
const label = (month: string) => `${MONTH_ABBR[Number(month.slice(5)) - 1]}/${month.slice(0, 4)}`;
const thousands = (v: string) => `${comma(new Decimal(v).div(1000).toDecimalPlaces(1).toString())} mil`;
const percentTyped = (text: string) => {
  const v = typed(text);
  return v && new Decimal(v).lte(100) ? v : null;
};

function Projection({ view, cells, even, spreads, rules, txns, expected, onInflation, onSpread }: {
  view: View; cells: BudgetCell[]; even: BudgetCell[]; spreads: StoredSpread[]; onSpread: () => Promise<void>; rules: RecurringRule[]; txns: SplitTransaction[]; expected: ExpectedInflation[]; onInflation: (list: ExpectedInflation[]) => void;
}) {
  const current = today().slice(0, 7);
  const start = FROM > current ? FROM : addMonths(current, 1); // primeiro mês em que um cenário ainda muda algo
  const [drops, setDrops] = useState<Drop[]>([]);
  const [cutOn, setCutOn] = useState(false);
  const [cut, setCut] = useState("10");
  const [cutFrom, setCutFrom] = useState(start > `${YEARS[0]}-02` ? start : `${YEARS[0]}-02`);
  const [extraOn, setExtraOn] = useState(false);
  const [extra, setExtra] = useState(() => localStorage.getItem(EXTRA_KEY) ?? "");
  const [extraTo, setExtraTo] = useState(`${YEARS[0]}-12`);

  const stored = inflationByYear(expected);
  const [prices, setPrices] = useState<Record<string, string>>({}); // só o que foi digitado aqui
  const { busy, error, save } = useSave();
  const updateRates = () => save(async () => {
    await send("/rates/refresh", {});
    onInflation(await read<ExpectedInflation[]>("/inflation"));
    setPrices({});
  });
  const shownPrices = YEARS.map((y) => [String(y), prices[y] ?? comma(stored[y] ?? "")] as const);
  const missing = shownPrices.filter(([, text]) => text.trim() === "").map(([y]) => y);
  const percents = shownPrices.filter(([, text]) => text.trim() !== "").map(([y, text]) => [y, text.trim() === "0" ? "0" : percentTyped(text)] as const);
  // Os outros anos gravados também contam: um valor antigo é corrigido desde o mês em que foi informado.
  const inflation = { ...stored, ...Object.fromEntries(missing.map((y) => [y, "0"])), ...Object.fromEntries(percents.flatMap(([y, p]) => (p === null ? [] : [[y, p]]))) };
  const asOf = expected.find((i) => i.year === YEARS[0])?.asOf;
  const lastRule = rules.reduce((m, r) => (r.to > m ? r.to : m), "");
  const base = project(cells, rules, current, FROM, TO, undefined, inflation);
  const [cutValue, extraValue] = [percentTyped(cut), typed(extra)];
  const dropped = drops.map((d) => ({ ...d, from: start })); // mês corrente já tem gasto
  const active = drops.length > 0 || (cutOn && cutValue !== null) || (extraOn && extraValue !== null);
  const scenario = project(cells, rules, current, FROM, TO, {
    cut: cutOn && cutValue ? { percent: cutValue, from: cutFrom } : null,
    extra: extraOn && extraValue ? { amount: extraValue, from: FROM, to: extraTo } : null,
    drops: dropped,
  }, inflation);
  const shown = active ? scenario : base;
  const saved = new Decimal(project(cells, rules, current, FROM, TO, { cut: null, extra: null, drops: dropped }, inflation).at(-1)!.accumulated).minus(base.at(-1)!.accumulated);
  const months = itemizedMonths(txns, current);
  const band = projectionBand(shown, rules, variableTotals(even, rules, months), cutOn && cutValue ? { percent: cutValue, from: cutFrom } : null, inflation);
  const june = `${YEARS[`${YEARS[0]}-06` >= start ? 0 : 1]}-06`;
  const typical = base.find((r) => r.month === june)!; // longe das contas de começo e fim de ano
  const yearSum = (rows: ProjectedMonth[], y: number, key: "income" | "expense" | "surplus") =>
    rows.filter((r) => r.month.startsWith(String(y))).reduce((s, r) => s.plus(r[key]), new Decimal(0));
  const lowest = shown.reduce((a, b) => (new Decimal(b.accumulated).lt(a.accumulated) ? b : a));
  const negative = shown.filter((r) => new Decimal(r.surplus).lt(0));
  const variable = rules.filter((r) => r.variable && r.from <= june && r.to >= june).reduce((s, r) => s.plus(r.amount), new Decimal(0));

  return (
    <>
      <div hidden={view !== "projecao"}>
      <section className="card">
        <h2>Sobra acumulada, {YEARS[0]} a {YEARS.at(-1)}</h2>
        <div className="stat-value">{brl(shown.at(-1)!.accumulated)}</div>
        <p className="card-sub">
          Até dezembro de {YEARS.at(-1)}{active ? `, no cenário. Na base: ${brl(base.at(-1)!.accumulated)}.` : ", sem contar rendimentos."}{" "}
          {negative.length === 0 ? "Nenhum mês fica no vermelho." : `${negative.length} ${negative.length === 1 ? "mês gasta" : "meses gastam"} mais do que recebem: ${list(negative.map((r) => label(r.month)))}.`}{" "}
          {new Decimal(lowest.accumulated).lt(0) && `O pior ponto é ${label(lowest.month)}, com ${brl(lowest.accumulated)}: sai das reservas.`}
        </p>
        {lastRule < TO && (
          <p role="alert">Os valores esperados terminam em {label(lastRule)}. Depois disso, a projeção só conta o que já está na Planilha: estenda o período em Renda e gastos esperados.</p>
        )}
        {missing.length > 0 && <p role="alert">Sem inflação esperada para {list(missing)}: a projeção está contando zero. Digite ou busque no Banco Central, em Cenários.</p>}
        {band ? (
          <p>
            Faixa provável: de <strong>{withSymbol("R$", thousands(band.low.at(-1)!))}</strong> a <strong>{withSymbol("R$", thousands(band.high.at(-1)!))}</strong>.
          </p>
        ) : (
          <p className="card-sub">Sem faixa de incerteza: são precisos três meses fechados com compras lançadas uma a uma.</p>
        )}
        <LineChart
          year={YEARS[0]!}
          band={band && { name: active ? "Cenário" : "Base", ...band }}
          label="Sobra acumulada mês a mês, em reais"
          format={thousands}
          series={[{ name: "Base", points: base.map((r) => r.accumulated) }, ...(active ? [{ name: "Cenário", points: scenario.map((r) => r.accumulated) }] : [])]}
        />
        {band && (
          <details>
            <summary>Como ler a faixa</summary>
            <p className="card-sub">
              Se os gastos variáveis continuarem como de {label(months[0]!)} a {label(months.at(-1)!)}, o resultado deve cair na faixa em cerca de 8 de cada 10 casos.
              São {months.length} meses de dados: quanto menos meses, mais larga ela fica.
            </p>
            <p className="card-sub">
              A faixa não inclui imprevistos, compras grandes, mudança de renda nem inflação diferente da esperada. Se meses caros vierem em sequência, ela
              acerta menos. O efeito de um corte é bem mais certo do que o total, porque a variação dos gastos mexe na base e no cenário juntos.
            </p>
          </details>
        )}
        <details>
          <summary>Ver por ano e por mês</summary>
        <div className="scroll-x">
          <table className="mini">
            <thead>
              <tr><th scope="col">Ano</th><th scope="col" className="num">Receita</th><th scope="col" className="num">Despesa</th><th scope="col" className="num">Sobra</th></tr>
            </thead>
            <tbody>
              {YEARS.map((y) => (
                <tr key={y}>
                  <th scope="row">{y}</th>
                  {(["income", "expense", "surplus"] as const).map((k) => <td key={k} className="num">{formatBRL(yearSum(shown, y, k))}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
          <div className="scroll-x">
            <table className="mini">
              <thead>
                <tr>
                  <th scope="col">Mês</th><th scope="col" className="num">Receita</th><th scope="col" className="num">Despesa</th>
                  <th scope="col" className="num">Sobra</th><th scope="col" className="num">Acumulado</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.month}>
                    <th scope="row">{label(r.month)}{r.closed ? " (fechado)" : ""}</th>
                    <td className="num">{formatBRL(r.income)}</td><td className="num">{formatBRL(r.expense)}</td>
                    <td className="num">{formatBRL(r.surplus)}</td><td className="num">{formatBRL(r.accumulated)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
      <Fold card title="Cenários" hint="gastar menos, renda extra, inflação">
        <p className="card-sub">Ligue para comparar com a base. Nada aqui é gravado.</p>
        <p aria-live="polite">{active ? <>Neste cenário, a sobra até {label(TO)} é <strong>{brl(shown.at(-1)!.accumulated)}</strong>. Na base, {brl(base.at(-1)!.accumulated)}.{drops.length > 0 && " Inclui o que você marcou em Metas e cortes."}</> : "Nenhum cenário ligado."}</p>
        <div className="scenario">
          <label><input type="checkbox" checked={cutOn} onChange={(e) => setCutOn(e.target.checked)} /> Reduzir gastos variáveis</label>
          <span>em <input aria-label="Redução em %" inputMode="decimal" size={4} value={cut} onChange={(e) => setCut(e.target.value)} />%</span>
          <span>a partir de <MonthSelect from={start} to={TO} value={cutFrom} onChange={setCutFrom} /></span>
        </div>
        <p className="card-sub">Gastos variáveis na base: {brl(variable)} por mês, antes da inflação.</p>
        <div className="scenario">
          <label><input type="checkbox" checked={extraOn} onChange={(e) => setExtraOn(e.target.checked)} /> Contar com uma renda extra</label>
          <span>R$ <input aria-label="Valor da renda extra em reais" placeholder="ex.: 1.000,00" inputMode="decimal" size={12} value={extra} onChange={(e) => { setExtra(e.target.value); localStorage.setItem(EXTRA_KEY, e.target.value); }} /> por mês</span>
          <span>até <MonthSelect from={start} to={TO} value={extraTo} onChange={setExtraTo} /></span>
        </div>
        <p className="card-sub">Para uma renda que a base não conta, como uma bolsa ou um trabalho temporário. O app lembra o último valor digitado.</p>
        <div className="scenario">
          <span>Inflação esperada:</span>
          {shownPrices.map(([y, text]) => (
            <label key={y}>{y} <input inputMode="decimal" size={5} value={text} onChange={(e) => setPrices({ ...prices, [y]: e.target.value })} />%</label>
          ))}
          <button disabled={busy} onClick={() => void updateRates()}>{busy ? "Buscando…" : "Buscar no Banco Central"}</button>
        </div>
        {error && <p role="alert">{error}</p>}
        <p className="card-sub">
          Corrige os valores marcados com "Sobe com a inflação", na base e nos cenários.{asOf && ` O valor inicial é a mediana do Boletim Focus de ${day(asOf)}.`}{" "}
          O que você digita aqui só vale nesta tela. Buscar usa a internet e não envia nenhum dado seu.
        </p>
        {((cutOn && !cutValue) || (extraOn && !extraValue) || percents.some(([, p]) => p === null)) && <p role="alert">Use números como 10 e 5.168,25.</p>}
      </Fold>
      </div>
      <div hidden={view !== "metas"}>
      <Spending
        review={reviewSpending(txns, today())}
        unusual={unusualMonths(evenedTransactions(txns, spreads).flatMap(splitParts), even, months)}
        repeated={repeatedCharges(txns)}
        spending={categorySpending(even, months)}
        months={months}
        spreads={spreads}
        onSpread={onSpread}
        rules={rules}
        base={typical}
        saved={saved.toFixed(2)}
        until={TO}
        onChange={setDrops}
      />
      </div>
    </>
  );
}

function Instalments({ cdi }: { cdi: { percent: string; months: number } | null }) {
  const [cash, setCash] = useState("");
  const [count, setCount] = useState("12");
  const [amount, setAmount] = useState("");
  const [first, setFirst] = useState(0);
  const [cashback, setCashback] = useState("0");
  const [yearly, setYearly] = useState(cdi ? comma(new Decimal(cdi.percent).times("0.8").toFixed(2)) : "");
  const n = /^\d{1,3}$/.test(count.trim()) && Number(count) > 0 ? Number(count) : null;
  const back = cashback.trim() === "" || cashback.trim() === "0" ? "0" : percentTyped(cashback);
  const [cashValue, amountValue, rate] = [typed(cash), typed(amount), typed(yearly)];
  const r = cashValue && amountValue && rate && n && back !== null
    ? compareInstalments({ cash: cashValue, count: n, amount: amountValue, first, cashback: back, yearly: rate }) : null;
  const difference = r && new Decimal(r.difference);
  return (
    <Fold card title="À vista ou parcelado" hint="calculadora para uma compra">
      <p className="card-sub">Compara o preço à vista com parcelas iguais e mensais, com o dinheiro rendendo enquanto não é usado.</p>
      <div className="fields">
        <label>Preço à vista (R$) <input inputMode="decimal" size={10} value={cash} onChange={(e) => setCash(e.target.value)} /></label>
        <label>Parcelas <input inputMode="numeric" size={3} value={count} onChange={(e) => setCount(e.target.value)} /></label>
        <label>Valor da parcela (R$) <input inputMode="decimal" size={10} value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <label>Primeira parcela <select value={first} onChange={(e) => setFirst(Number(e.target.value))}><option value={0}>hoje</option><option value={1}>em um mês</option></select></label>
        <label>Cashback ao parcelar (%) <input inputMode="decimal" size={4} value={cashback} onChange={(e) => setCashback(e.target.value)} /></label>
        <label>Rendimento líquido (% ao ano) <input inputMode="decimal" size={6} value={yearly} onChange={(e) => setYearly(e.target.value)} /></label>
      </div>
      {cdi && <p className="card-sub">O rendimento começa em 80% do CDI ({comma(cdi.percent)}% ao ano), por causa do Imposto de Renda.</p>}
      {r && difference && (
        <>
          <div className="stat-value sentence">{difference.isZero() ? "Empate" : `${difference.gt(0) ? "À vista" : "Parcelado"} sai ${brl(difference.abs())} mais barato`}</div>
          <div className="scroll-x"><table className="mini assets">
            <tbody>
              <tr><th scope="row">Soma das parcelas</th><td className="num">{formatBRL(r.installments)}</td></tr>
              <tr><th scope="row">Quanto elas custam em dinheiro de hoje</th><td className="num">{formatBRL(r.presentValue)}</td></tr>
              <tr><th scope="row">Empata com rendimento líquido de</th><td className="num">{r.breakEven ? `${comma(r.breakEven)}% ao ano` : "não há empate"}</td></tr>
            </tbody>
          </table></div>
        </>
      )}
    </Fold>
  );
}

// As três telas ficam montadas juntas: um corte marcado em Metas e cortes muda também a Projeção.
export function Plan({ view, onChanged, onGo }: { view: View; onChanged: () => void; onGo: Go }) {
  const [loaded, setLoaded] = useState<(PlanData & { rates: MonthRates[] }) | null>(null);
  const [error, setError] = useState(false);
  const load = async () => {
    const [plan, rates] = await Promise.all([loadPlan(), read<MonthRates[]>("/rates")]);
    setLoaded({ ...plan, rates });
  };
  useEffect(() => void load().catch(() => setError(true)), []);
  const onSpread = async () => {
    await load();
    onChanged();
  };
  if (error) return <LoadError>Não consegui ler os dados da projeção.</LoadError>;
  if (!loaded) return null;
  return (
    <>
      <div hidden={view !== "metas"}><GoalsForm cells={loaded.cells} spreads={loaded.spreads} /><SpreadCard spreads={loaded.spreads} onChanged={onSpread} /></div>
      {loaded.rules.length > 0 ? (
        <Projection view={view} cells={loaded.cells} even={loaded.even} spreads={loaded.spreads} onSpread={onSpread} rules={loaded.rules} txns={loaded.txns} expected={loaded.inflation} onInflation={(inflation) => { setLoaded({ ...loaded, inflation }); onChanged(); }} />
      ) : view !== "esperados" && (
        <Empty title="Ainda não dá para projetar" actions={[["Preencher renda e gastos", () => onGo("esperados")]]}>
          Diga quanto espera receber e gastar por mês. Com isso, o app calcula a sobra dos próximos dois anos e mostra onde dá para cortar.
        </Empty>
      )}
      <div hidden={view !== "projecao"}><Instalments cdi={yearlyCdi(loaded.rates, today())} /></div>
      <div hidden={view !== "esperados"}>
        <Expected cells={loaded.even} rules={loaded.rules} until={TO} onChange={(rules) => { setLoaded({ ...loaded, rules }); onChanged(); }} />
      </div>
    </>
  );
}
