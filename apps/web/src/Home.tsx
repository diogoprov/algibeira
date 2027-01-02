import { useEffect, useState } from "react";
import { Decimal } from "decimal.js";
import { MONTH_NAME, reviewSpending, type SameDay, sameDay, today } from "@finapp/core";
import { categoryById } from "./categoryList";
import { LoadError } from "./connection";
import { Empty, Welcome } from "./Empty";
import { Card, ColumnChart, GroupItems, NegativeNote, partsTotal, projNote, px, share } from "./figures";
import { brl, comma, formatBRL, list } from "./format";
import { gaugePoint, gaugeTone, goalLabel, type GoalStatus, goalStatus, NEAR_GOAL, type SpendingGoal } from "./goals";
import type { BudgetResponse } from "./grid";
import { useWidth } from "./chart";
import { useInbox } from "./inbox";
import type { View } from "./menu";
import { ownedAndOwed } from "./netWorth";
import { baseProjection, loadPlan, type MonthlySurplus, TO } from "./projection";
import { doneInMonth, expenseAlerts, groupDetail, lastBalanceMonth, monthResult, monthSummaries, type MonthSummary, type Part, parts, yearSummary } from "./summary";
import { priceRises } from "./Spending";
import { evened } from "./spreads";
import { treemap } from "./treemap";
import { dayMonth, UpcomingCard } from "./Upcoming";
import { formatDate, reviewReason, type Txn } from "./transactionList";
import { read, useNetWorth } from "./WealthCards";

// Tela Início: quanto sobrou no mês, o que está pendente, para onde foi o dinheiro e como estão
// o patrimônio e a projeção. Os detalhes ficam nos Relatórios, em Investimentos e em Planejar.

// Para onde um cartão manda: uma tela, ou a fila de revisão dos Lançamentos.
export type Goto = View | "revisar";
const thousands = (v: string) => new Decimal(v).div(1000).toFixed(0);

function Result({ s, prior, done }: { s: MonthSummary; prior: MonthSummary | undefined; done: { income: string; expense: string } }) {
  const r = monthResult(s, prior);
  const change = r.change === null ? null : new Decimal(r.change);
  const { income, expense } = s;
  // No mês aberto, a barra e a frase separam o que já aconteceu do que é previsão.
  const partial = s.net.projected && !(new Decimal(done.income).isZero() && new Decimal(done.expense).isZero());
  const spent = Math.min(100, r.spent ?? 0);
  const spentSoFar = !expense.projected ? spent : income.amount === null || new Decimal(income.amount).lte(0) ? 0 : Math.max(0, Math.min(spent, new Decimal(done.expense).div(income.amount).times(100).toNumber()));
  return (
    <section className="card hero" aria-label="Resultado do mês">
      <h2>{r.title}</h2>
      <div className={`hero-value${r.amount === null ? " empty" : ""}`}>{brl(r.amount)}</div>
      <p>
        {change && !change.isZero() && (
          <><strong className={change.gt(0) ? "good" : "bad"}>{change.gt(0) ? "▲" : "▼"} {brl(change.abs().toString())} {change.gt(0) ? "acima" : "abaixo"} de {MONTH_NAME[s.month - 2]}.</strong>{" "}</>
        )}
        {income.amount === null ? "Nenhuma receita lançada" : `${allIn(income.projected)} ${brl(income.amount)}`} e{" "}
        {expense.amount === null ? "nenhuma despesa lançada" : `${allOut(expense.projected)} ${brl(expense.amount)}`}.
        {partial && ` Até agora: ${brl(done.income)} recebidos e ${brl(done.expense)} gastos. O resto é previsão.`}
      </p>
      {r.spent !== null && (
        <>
          <div className="meter" aria-hidden="true">
            {spentSoFar > 0 && <span className="fill-expense" style={{ width: `${spentSoFar}%` }} />}
            {spent > spentSoFar && <span className="fill-expense is-projected" style={{ width: `${spent - spentSoFar}%` }} />}
            {r.spent < 100 && <span className="fill-income" style={{ flex: 1 }} />}
          </div>
          <div className="meter-labels"><span>Gastos: {r.spent}% da renda</span>{r.spent < 100 && <span>Sobra: {100 - r.spent}%</span>}</div>
        </>
      )}
    </section>
  );
}
const allIn = (projected: boolean) => (projected ? "Devem entrar" : "Entraram");
const allOut = (projected: boolean) => (projected ? "devem sair" : "saíram");

// Itens com valor no mês; os outros ficam recolhidos.
function GroupDetail({ data, group, month }: { data: BudgetResponse; group: string; month: number }) {
  const items = groupDetail(data, group, month, evened(data, today().slice(0, 7)));
  const spent = items.filter((i) => i.amount !== null && !new Decimal(i.amount).isZero());
  const idle = items.filter((i) => !spent.includes(i));
  const label = MONTH_NAME[month - 1]!;
  return (
    <div className="group-detail">
      <h3>{group} em {label}</h3>
      <p className="card-sub"><span className="legend-bar" /> valor no mês · <span className="legend-mean" /> média dos meses realizados do ano</p>
      <GroupItems items={spent} monthLabel={label} />
      {idle.length > 0 && (
        <details>
          <summary>{idle.length === 1 ? "1 item sem gasto no mês" : `${idle.length} itens sem gasto no mês`}</summary>
          <GroupItems items={idle} monthLabel={label} />
        </details>
      )}
    </div>
  );
}

const TREEMAP_HEIGHT = 300;

// Partes de um todo por área. A cor é do grupo (posição em `order`), igual em todos os meses; o nome
// escrito no bloco ou na linha abaixo identifica sem depender dela. Cada bloco abre o detalhe.
function Treemap({
  parts,
  order,
  label,
  selected,
  onSelect,
}: {
  parts: Part[];
  order: string[];
  label: string;
  selected: string | null;
  onSelect: (name: string) => void;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const shown = parts.filter((p) => new Decimal(p.amount).gt(0));
  const total = partsTotal(shown.map((p) => p.amount));
  const tiles = treemap(shown.map((p) => px(p.amount)), width, TREEMAP_HEIGHT);
  // O nome quebra entre palavras; se nem a maior palavra cabe (~7px por letra), vai na linha abaixo.
  const fits = tiles.map((t, i) => {
    const words = shown[i]!.name.split(" ");
    return t.w >= Math.max(...words.map((w) => w.length)) * 7 + 18 && t.h >= 18 * words.length + 10;
  });
  const small = shown.filter((_, i) => !fits[i]);
  return (
    <>
      {shown.length === 0 && <p className="muted">Sem despesa neste mês.</p>}
      <div className="treemap" ref={ref} role="group" aria-label={label} style={{ height: shown.length === 0 ? 0 : TREEMAP_HEIGHT }}>
        {tiles.map((t, i) => {
          const p = shown[i]!;
          const pct = share(p.amount, total);
          return (
            <button
              key={p.name}
              className={`block slot-${order.indexOf(p.name) + 1}${selected === p.name ? " is-selected" : ""}`}
              style={{ left: t.x, top: t.y, width: Math.max(t.w - 2, 1), height: Math.max(t.h - 2, 1) }}
              title={`${p.name}: ${brl(p.amount)} (${pct})`}
              aria-label={`${p.name}: ${brl(p.amount)}, ${pct}`}
              aria-expanded={selected === p.name}
              onClick={() => onSelect(p.name)}
            >
              {fits[i] && <span className="block-name">{p.name}</span>}
              {fits[i] && t.w >= 84 && t.h >= 62 && <span className="block-value">{formatBRL(p.amount)}</span>}
              {fits[i] && t.w >= 84 && t.h >= 80 && <span className="block-value">{pct}</span>}
            </button>
          );
        })}
      </div>
      {small.length > 0 && (
        <p className="card-sub block-note">
          Blocos sem nome:
          {small.map((p) => (
            <span key={p.name}>
              <span className={`swatch slot-${order.indexOf(p.name) + 1}`} />
              {p.name} ({brl(p.amount)})
            </span>
          ))}
        </p>
      )}
      <NegativeNote parts={parts} />
    </>
  );
}

// Mosaico dos grupos do mês. A cor é do grupo, não do tamanho. Clicar abre os itens do grupo.
function Groups({ data, groups, month }: { data: BudgetResponse; groups: Part[]; month: number }) {
  const [open, setOpen] = useState<string | null>(null);
  const order = [...new Set(data.categories.filter((c) => c.kind === "expense").map((c) => c.group))];
  return (
    <>
      <Treemap parts={groups} order={order} label={`Despesa por grupo em ${MONTH_NAME[month - 1]}`} selected={open} onSelect={(g) => setOpen(open === g ? null : g)} />
      {open && (
        <div className={`bars-${order.indexOf(open) + 1}`}>
          <GroupDetail data={data} group={open} month={month} />
        </div>
      )}
    </>
  );
}

// Arco de `from` a `to` (% da meta) e ponteiro no gasto do mês. Mais claro = previsão, como nos outros gráficos.
const RADIUS = 46;
const xy = (percent: number, r = RADIUS) => gaugePoint(percent, r).map((v) => v.toFixed(2)).join(" ");
const arc = (from: number, to: number) => `M ${xy(from)} A ${RADIUS} ${RADIUS} 0 0 1 ${xy(to)}`;
function Gauge({ g }: { g: GoalStatus }) {
  const [now, realized] = [g.percent ?? 0, Math.max(0, g.realizedPercent ?? 0)];
  return (
    <svg className={`gauge ${gaugeTone(g)}`} viewBox="-60 -62 120 68" aria-hidden="true">
      <path className="gauge-track" d={arc(0, 150)} />
      {now > realized && <path className="gauge-fill is-projected" d={arc(realized, now)} />}
      {realized > 0 && <path className="gauge-fill" d={arc(0, Math.min(realized, Math.max(now, 0)))} />}
      <path className="gauge-goal" d={`M ${xy(100, RADIUS - 9)} L ${xy(100, RADIUS + 9)}`} />
      <text x={30} y={-53}>meta</text>
      {g.percent !== null && <path className="gauge-needle" d={`M 0 0 L ${xy(now, RADIUS - 10)}`} />}
      <circle r={4} />
    </svg>
  );
}

// Metas do mês, um velocímetro por meta. O texto diz quanto falta ou passou, não só a cor.
function GoalsCard({ list, month, onEdit }: { list: GoalStatus[]; month: number; onEdit: () => void }) {
  const projected = list.some((g) => g.percent !== g.realizedPercent);
  return (
    <Card
      title="Metas de custos fixos"
      sub={list.length > 0 ? `Gasto de ${MONTH_NAME[month - 1]} contra a sua meta${projected ? ", com as previsões (mais claro)" : ""}. Amarelo a partir de ${NEAR_GOAL}% da meta; vermelho depois dela.` : "Defina um limite por mês, e o app avisa quando você passar dele."}
    >
      <ul className="gauges">
        {list.map((g) => (
          <li key={g.target}>
            <strong>{goalLabel(g.target)}</strong>
            <Gauge g={g} />
            <span className="gauge-value">{g.percent === null ? "—" : `${g.percent}%`}</span>
            <span className={g.over ? "bad" : undefined}>
              {g.percent === null ? "nada lançado no mês" : g.over ? `${g.over} em ${brl(g.excess)}` : `${g.percent === g.realizedPercent ? "restam" : "devem restar"} ${brl(g.left)}`}
            </span>
            <span className="muted">{g.spent !== null && `${formatBRL(g.spent)} `}de {formatBRL(g.goal)}</span>
            {g.yearly && <span className="muted">inclui {brl(g.yearly)} de gasto anual</span>}
            {g.spent !== null && g.percent !== g.realizedPercent && <span className="muted">já gasto: {formatBRL(g.done)}</span>}
          </li>
        ))}
      </ul>
      <div className="actions"><button onClick={onEdit}>{list.length > 0 ? "Ajustar metas" : "Definir metas"}</button></div>
    </Card>
  );
}

// Compras do mês corrente até a última importada, ao lado das feitas até o mesmo dia do mês anterior. `r` null = nenhuma compra no app.
function PurchasesCard({ r, month, onImport }: { r: SameDay | null; month: number; onImport: () => void }) {
  const [name, previous] = [MONTH_NAME[month - 1]!, MONTH_NAME[(month + 10) % 12]!];
  if (r === null) {
    return (
      <Card title="Compras no cartão" sub={`Nenhuma compra de ${name} no app ainda. Importe a fatura parcial para comparar com ${previous} até o mesmo dia.`}>
        <div className="actions"><button onClick={onImport}>Importar fatura</button></div>
      </Card>
    );
  }
  const day = Number(r.until.slice(8));
  const change = r.before === null ? null : new Decimal(r.total).minus(r.before);
  const spread = [[r.spread, name], [r.spreadBefore ?? "0", previous]].filter(([v]) => !new Decimal(v!).isZero());
  const cardName = (account: string) => account.replace("Cartão ", "");
  return (
    <Card title="Compras no cartão" sub={`De 1º a ${day} de ${name}, pela data da compra. A maior parte só é paga na próxima fatura. De cada compra parcelada, conta a primeira parcela.`}>
      <div className="stat-value">{brl(r.total)}</div>
      <p>
        {change === null ? `Não há um mês inteiro de compras em ${previous} para comparar.`
          : change.isZero() ? `O mesmo que em ${previous} até esse dia.`
          : <><strong>{brl(change.abs().toFixed(2))} {change.gt(0) ? "a mais" : "a menos"}</strong> que em {previous} até esse dia.</>}
      </p>
      <table className="mini">
        <tbody>
          {r.before !== null && <tr><th scope="row">{previous[0]!.toUpperCase() + previous.slice(1)}, até o mesmo dia</th><td className="num">{formatBRL(r.before)}</td></tr>}
          {r.usual !== null && <tr><th scope="row">Normal até esse dia, mediana de {r.usualMonths} meses</th><td className="num">{formatBRL(r.usual)}</td></tr>}
        </tbody>
      </table>
      {r.rose.length > 0 && (
        <>
          <p className="muted small">Onde mais subiu:</p>
          <ul className="queue">
            {r.rose.map((c) => <li key={c.categoryId}>{categoryById(c.categoryId)?.name ?? c.categoryId}: de {brl(c.before)} para {brl(c.now)}</li>)}
          </ul>
        </>
      )}
      {spread.length > 0 && <p className="muted small">Fora da conta, por serem gastos diluídos: {list(spread.map(([v, m]) => `${brl(v!)} em ${m}`))}.</p>}
      {r.newCards.length > 0 && <p className="muted small">Sem compras no app antes de {previous}: {list(r.newCards.map(cardName))}. Parte da diferença pode vir só disso.</p>}
      <p className="muted small">Última compra no app: {r.cards.map((c) => `${cardName(c.account)}, ${c.last === null ? `nenhuma em ${name}` : dayMonth(c.last)}`).join("; ")}.</p>
    </Card>
  );
}

const monthOf = (m: string) => `${MONTH_NAME[Number(m.slice(5)) - 1]} de ${m.slice(0, 4)}`;
function SurplusCard({ m }: { m: MonthlySurplus }) {
  const short = m.surplus.startsWith("-");
  return (
    <Card title={`${short ? "Falta" : "Sobra"} estimada por mês, depois das contas`} sub={`Média de ${monthOf(m.from)} a ${monthOf(m.to)}, com os valores esperados do Planejar.`}>
      <div className="stat-value">{brl(m.surplus.replace("-", ""))}</div>
      <table className="mini">
        <tbody>
          <tr><th scope="row">Entram, em média</th><td className="num">{formatBRL(m.income)}</td></tr>
          <tr><th scope="row">Saem, em média</th><td className="num">{formatBRL(m.expense)}</td></tr>
          <tr><th scope="row">Sobra em um mês típico</th><td className="num">{formatBRL(m.typical)}</td></tr>
          <tr><th scope="row">Mês mais apertado, {monthOf(m.lowest.month)}</th><td className="num">{formatBRL(m.lowest.surplus)}</td></tr>
        </tbody>
      </table>
      <p className="card-sub">O mês típico não é puxado pelo 13º nem pelas contas anuais: metade dos meses fica abaixo dele.</p>
    </Card>
  );
}

// Resposta de GET /closing/:mes. missingFrom: primeiro dia sem extrato, ou dia 1º; null = nada falta.
interface ClosingItem {
  kind: "invoice" | "statement" | "balance";
  account: string;
  missingFrom: string | null;
}
const CLOSING_KIND = { invoice: "Fatura", statement: "Extrato", balance: "Saldo de investimento" };

// O que falta importar ou preencher para o mês fechar.
function ClosingCard({ list, month, onImport }: { list: ClosingItem[]; month: number; onImport: () => void }) {
  const missing = list.filter((i) => i.missingFrom !== null);
  const done = list.filter((i) => i.missingFrom === null);
  const name = MONTH_NAME[month - 1]!;
  const label = (i: ClosingItem) => `${CLOSING_KIND[i.kind]}: ${i.account}`;
  if (list.length === 0) return null;
  if (missing.length === 0) return <p className="muted small">Arquivos e saldos de {name}: nada falta.</p>;
  return (
    <Card title={`Falta para fechar ${name}`} sub="O app espera o que cada conta teve nos três meses anteriores. Se um cartão não teve fatura, não é preciso fazer nada.">
      <ul className="queue">
        {missing.map((i) => (
          <li key={label(i)}>
            {label(i)}
            {i.missingFrom!.endsWith("-01") ? "" : <span className="muted"> · falta a partir de {i.missingFrom!.split("-").reverse().slice(0, 2).join("/")}</span>}
          </li>
        ))}
      </ul>
      {done.length > 0 && (
        <details>
          <summary>Já no app ({done.length})</summary>
          <ul className="queue">{done.map((i) => <li key={label(i)}>{label(i)}</li>)}</ul>
        </details>
      )}
      <div className="actions"><button onClick={onImport}>Importar arquivos</button></div>
    </Card>
  );
}

function NetWorthTile({ onOpen, ...props }: { invested: string; year: number; month: number; version: unknown; onOpen: () => void }) {
  const { n, error } = useNetWorth(props);
  if (error) return <LoadError>Não consegui ler o patrimônio.</LoadError>;
  if (!n) return null;
  const { owned, owed } = ownedAndOwed(n.parts);
  return (
    <button className="card tile" onClick={onOpen}>
      <span className="stat-label">Patrimônio em {MONTH_NAME[props.month - 1]}</span>
      <span className={`stat-value${n.total === null ? " empty" : ""}`}>{brl(n.total)}</span>
      <span className="stat-sub">
        {n.total !== null ? `Tem ${brl(owned)}, deve ${brl(owed)}` : `Falta o extrato do mês: ${list(n.missing) || "nenhuma conta importada"}`}
      </span>
    </button>
  );
}

export function Home({ year, month, data, onMonth, onGo, firstUse }: { year: number; month: number; data: BudgetResponse; firstUse: boolean; onMonth: (month: number) => void; onGo: (to: Goto) => void }) {
  const inboxCount = useInbox(data).inbox?.files.length ?? 0;
  const [pending, setPending] = useState(0);
  const [rises, setRises] = useState<ReturnType<typeof priceRises>>([]);
  const [plan, setPlan] = useState<ReturnType<typeof baseProjection> | null>(null);
  const [purchases, setPurchases] = useState<{ r: SameDay | null } | null>(null);
  const [goals, setGoals] = useState<SpendingGoal[] | null>(null);
  const [closing, setClosing] = useState<{ period: string; list: ClosingItem[] } | null>(null);
  const [error, setError] = useState(false);
  // Só mês encerrado: no mês em curso, faltar arquivo é o normal.
  const period = `${year}-${String(month).padStart(2, "0")}`;
  const ended = period < today().slice(0, 7);
  useEffect(() => {
    if (!ended) return;
    let active = true;
    read<ClosingItem[]>(`/closing/${period}`).then((list) => active && setClosing({ period, list }), () => active && setError(true));
    return () => {
      active = false;
    };
  }, [data, period, ended]);
  useEffect(() => {
    let active = true;
    Promise.all([read<Txn[]>("/transactions"), loadPlan(), read<SpendingGoal[]>("/goals")]).then(([txns, loaded, saved]) => {
      if (!active) return;
      setPending(txns.filter((t) => reviewReason(t) !== null).length);
      setRises(priceRises(reviewSpending(loaded.txns, today())));
      setPurchases({ r: sameDay(loaded.txns, new Set(loaded.spreads.flatMap((s) => s.txnId ?? [])), today()) });
      setPlan(loaded.rules.length > 0 ? baseProjection(loaded, today().slice(0, 7)) : null);
      setGoals(saved);
      setError(false);
    }, () => active && setError(true));
    return () => {
      active = false;
    };
  }, [data]);

  if (data.cells.length === 0) {
    return firstUse ? <Welcome onGo={onGo} /> : (
      <Empty title={`Nada em ${year} ainda`} actions={[["Importar", () => onGo("importar")], ["Preencher renda e gastos", () => onGo("esperados")]]}>
        Importe uma fatura ou um extrato, ou preencha o que espera receber e gastar.
      </Empty>
    );
  }
  const summaries = monthSummaries(data);
  const s = summaries[month - 1]!;
  const even = evened(data, today().slice(0, 7));
  const alert = expenseAlerts(even, monthSummaries(even)).find((a) => a.month === month);
  // O cartão das metas mostra o mês na tela. No mês corrente ainda dá tempo de segurar o gasto: se for outro, um aviso.
  const now = today().slice(0, 7);
  const current = now.startsWith(`${year}-`) ? Number(now.slice(5)) : month;
  const overNow = current === month ? [] : goalStatus(data, goals ?? [], current).filter((g) => g.over !== null);
  const latest = lastBalanceMonth(summaries, 12);
  const ytd = yearSummary(summaries);
  const columns = summaries.map((m) => ({
    amount: m.net.amount,
    projected: m.net.projected,
    rows: [
      { key: "income", label: "receita", value: brl(m.income.amount), note: projNote(m.income) },
      { key: "expense", label: "despesa", value: brl(m.expense.amount), note: projNote(m.expense) },
      { key: "none", label: "receita − despesa", value: brl(m.net.amount) },
    ],
  }));
  return (
    <>
      {error && <LoadError>Não consegui ler os lançamentos, as metas, a projeção ou o que falta no mês.</LoadError>}
      {inboxCount > 0 && (
        <button className="card notice" onClick={() => onGo("importar")}>
          <span>{inboxCount} {inboxCount === 1 ? "arquivo" : "arquivos"} na pasta de entrada para revisar</span>
          <span className="go">Revisar</span>
        </button>
      )}
      {pending > 0 && (
        <button className="card notice" onClick={() => onGo("revisar")}>
          <span>{pending} {pending === 1 ? "lançamento" : "lançamentos"} para revisar</span>
          <span className="go">Revisar</span>
        </button>
      )}
      <section className="when-group">
        <h2 className="when">{MONTH_NAME[month - 1]} de {year}</h2>
        <Result s={s} prior={summaries[month - 2]} done={{ income: doneInMonth(data, month, "income"), expense: doneInMonth(data, month, "expense") }} />
        {purchases && period === today().slice(0, 7) && <PurchasesCard r={purchases.r} month={month} onImport={() => onGo("importar")} />}
        {goals && <GoalsCard list={goalStatus(data, goals, month)} month={month} onEdit={() => onGo("metas")} />}
        {alert && (
          <button className="card notice" onClick={() => onGo("ano")}>
            <span>
              Mês fora do normal: a despesa foi {comma(alert.ratio)}× a de um mês típico. Maior item: {alert.topItem.name} ({brl(alert.topItem.amount)}).
            </span>
            <span className="go">Ver relatório</span>
          </button>
        )}
        {ended && closing?.period === period && <ClosingCard list={closing.list} month={month} onImport={() => onGo("importar")} />}
        <div className="cards-2">
          <Card title="Onde foi o dinheiro" sub={`Despesas de ${MONTH_NAME[month - 1]}. Quanto maior o bloco, maior o gasto. Clique para ver os itens.`}>
            <Groups key={`${year}-${month}`} data={data} groups={parts(data, "expense", "group", month)} month={month} />
          </Card>
          <Card
            title="Sobra em cada mês"
            sub={
              (ytd.months.length > 0 ? `Nos meses fechados de ${year}: ${brl(ytd.net)}${ytd.savingsRate === null ? "" : `, ${comma(ytd.savingsRate)}% da renda`}. ` : "") +
              `Clique em um mês para abrir.${columns.some((c) => c.projected) ? " Mais claro = previsão." : ""}`
            }
          >
            <ColumnChart columns={columns} year={year} label={`Receita menos despesa por mês em ${year}`} selected={month} onSelect={onMonth} />
          </Card>
        </div>
      </section>
      <section className="when-group">
        <h2 className="when">De hoje em diante</h2>
        {overNow.length > 0 && (
          <button className="card notice" onClick={() => onMonth(current)}>
            <span>
              <strong>Gastos de {MONTH_NAME[current - 1]} {overNow.some((g) => g.over === "passou") ? "acima da meta" : "devem passar da meta"}.</strong> {overNow.map((g) => `${goalLabel(g.target)}: ${g.over} em ${brl(g.excess)}`).join("; ")}.
            </span>
            <span className="go">Ver {MONTH_NAME[current - 1]}</span>
          </button>
        )}
        {rises.length > 0 && (
          <button className="card notice" onClick={() => onGo("metas")}>
            <span>
              <strong>{rises.length === 1 ? "Uma assinatura subiu" : `${rises.length} assinaturas subiram`} de preço.</strong>{" "}
              {rises.map(({ name, rise }) => `${name}: de ${brl(rise.before)} para ${brl(rise.after)} desde ${formatDate(rise.date)}`).join("; ")}.
            </span>
            <span className="go">Ver em Metas e cortes</span>
          </button>
        )}
        <UpcomingCard version={data} />
      </section>
      <section className="when-group">
        <h2 className="when">Patrimônio e previsão</h2>
        <div className="stats">
          {latest && `${year}-01-01` <= today() && (
            <NetWorthTile invested={latest.balance.amount!} year={year} month={latest.month} version={data} onOpen={() => onGo("carteira")} />
          )}
          {latest && (
            <button className="card tile" onClick={() => onGo("carteira")}>
              <span className="stat-label">Investido em {MONTH_NAME[latest.month - 1]}</span>
              <span className="stat-value">{brl(latest.balance.amount)}</span>
              <span className="stat-sub">Soma de todas as contas de investimento</span>
            </button>
          )}
          {plan && (
            <button className="card tile" onClick={() => onGo("projecao")}>
              <span className="stat-label">Sobra prevista até dez/{TO.slice(0, 4)}</span>
              <span className="stat-value">{brl(plan.surplus)}</span>
              <span className="stat-sub">
                {plan.low !== null && plan.high !== null ? `Provável: de ${thousands(plan.low)} a ${thousands(plan.high)} mil` : "Sem contar rendimentos"}
                {plan.missing.length > 0 && `. Sem inflação esperada para ${list(plan.missing.map(String))}`}
              </span>
            </button>
          )}
        </div>
        {plan?.monthly && <SurplusCard m={plan.monthly} />}
      </section>
    </>
  );
}
