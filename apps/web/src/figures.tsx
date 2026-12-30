import { useState, type ReactNode } from "react";
import { Decimal } from "decimal.js";
import { formatBRL, MONTH_ABBR, MONTH_NAME } from "@finapp/core";
import { HEIGHT, niceTicks, PAD, type Tip, Tooltip, useWidth } from "./chart";
import { allProjected, type ItemDetail, type MonthSummary, type MonthTotal, type Part } from "./summary";

// Gráficos e cartões das telas Início, Investimentos e Relatório. SVG próprio (sem biblioteca),
// seguindo as regras do guia de visualização: marcas finas, uma escala só, mês sem dado = lacuna
// (nunca zero), projetado mais claro/tracejado, valores também em texto ou tabela.

const MONTHS = MONTH_ABBR;
const MONTHS_LONG = MONTH_NAME;

// Texto decimal → número, só para posição de pixel. Os valores exibidos vêm de formatBRL.
export const px = (v: string) => Number(v);
const compact = new Intl.NumberFormat("pt-BR", { notation: "compact", maximumFractionDigits: 1 });
// Rótulo curto de valor ("312,5 mil") calculado em Decimal: valor exibido nunca passa por float.
export function compactBRL(v: string): string {
  const d = new Decimal(v);
  if (d.abs().lt(1000)) return formatBRL(d);
  const [div, unit] = d.abs().gte(1_000_000) ? [1_000_000, "mi"] : [1000, "mil"];
  return `${d.div(div).toFixed(1, Decimal.ROUND_HALF_UP).replace(".", ",")} ${unit}`;
}
export const brl = (v: string | null) => (v === null ? "—" : `R$ ${formatBRL(v)}`);
// "projetado" se todo o valor é projeção; "R$ x projetado" se só parte.
export function projNote(t: MonthTotal): string {
  if (!t.projected || t.amount === null) return "";
  return allProjected(t) ? "projetado" : `${brl(t.projectedAmount)} projetado`;
}

export function FlowLegend() {
  return (
    <div className="legend">
      <span>
        <span className="swatch fill-income" /> Receita
      </span>
      <span>
        <span className="swatch fill-expense" /> Despesa
      </span>
      <span>
        <span className="swatch fill-income is-projected" /> Parte mais clara = projetada
      </span>
    </div>
  );
}

// Receita × despesa por mês: colunas agrupadas, uma escala.
export function FlowChart({ summaries, year, selected }: { summaries: MonthSummary[]; year: number; selected: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const values = summaries.flatMap((s) => [s.income.amount, s.expense.amount]).filter((v): v is string => v !== null).map(px);
  const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values));
  const [lo, hi] = [ticks[0]!, ticks.at(-1)!];
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const y = (v: number) => PAD.top + plotH - ((v - lo) / (hi - lo)) * plotH;
  const band = plotW / 12;
  const barW = Math.min(18, (band - 10) / 2);

  // Coluna com ponta arredondada (4px) e base reta, de `from` a `to` (valores do eixo).
  const column = (from: number, to: number, x: number, cls: string, rounded: boolean) => {
    const top = y(Math.max(from, to));
    const h = Math.abs(y(from) - y(to));
    if (h <= 0) return null;
    const r = rounded ? Math.min(4, h, barW / 2) : 0;
    const d = `M${x},${top + h} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${top + h} Z`;
    return <path d={d} className={cls} />;
  };

  // Parte realizada cheia; parte projetada mais clara, empilhada em cima com 2px de folga.
  const bar = (t: MonthTotal, x: number, cls: string) => {
    if (t.amount === null) return null; // NA: nada desenhado
    const total = px(t.amount);
    const proj = px(t.projectedAmount);
    const real = total - proj;
    if (total < 0 || proj < 0 || real < 0) return column(0, total, x, `${cls}${t.projected ? " is-projected" : ""}`, true);
    const gap = real > 0 && proj > 0 ? ((hi - lo) / plotH) * 2 : 0;
    return (
      <>
        {column(0, real, x, cls, proj === 0)}
        {proj > 0 && column(real + gap, total + gap, x, `${cls} is-projected`, true)}
      </>
    );
  };

  return (
    <div className="chart" ref={ref} onMouseLeave={() => setTip(null)}>
      <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} role="img" aria-label={`Receita e despesa por mês em ${year}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className="grid" />
            <text x={PAD.left - 6} y={y(t)} className="tick" textAnchor="end" dominantBaseline="middle">
              {compact.format(t)}
            </text>
          </g>
        ))}
        {summaries.map((s, i) => {
          const x0 = PAD.left + i * band + (band - (barW * 2 + 2)) / 2;
          return (
            <g key={s.month}>
              {i + 1 === selected && <rect x={PAD.left + i * band} y={PAD.top} width={band} height={plotH} className="selected-band" />}
              {bar(s.income, x0, "fill-income")}
              {bar(s.expense, x0 + barW + 2, "fill-expense")}
              <text x={PAD.left + i * band + band / 2} y={HEIGHT - 8} className="tick" textAnchor="middle">
                {MONTHS[i]}
              </text>
              <rect
                x={PAD.left + i * band}
                y={PAD.top}
                width={band}
                height={plotH + 20}
                fill="transparent"
                tabIndex={0}
                aria-label={`${MONTHS_LONG[i]}: receita ${brl(s.income.amount)}, despesa ${brl(s.expense.amount)}`}
                onMouseEnter={() => show(i, s)}
                onFocus={() => show(i, s)}
                onBlur={() => setTip(null)}
              />
            </g>
          );
        })}
        <line x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} className="axis" />
      </svg>
      <Tooltip tip={tip} width={width} />
    </div>
  );

  function show(i: number, s: MonthSummary) {
    const left = PAD.left + i * band + band / 2;
    setTip({
      x: left,
      y: PAD.top,
      title: `${MONTHS_LONG[i]} de ${year}`,
      rows: [
        { key: "income", label: "receita", value: brl(s.income.amount), note: projNote(s.income) },
        { key: "expense", label: "despesa", value: brl(s.expense.amount), note: projNote(s.expense) },
      ],
    });
  }
}

// Saldo investido no fim de cada mês: linha única, quebrada onde falta dado.
export function BalanceChart({ summaries, year }: { summaries: MonthSummary[]; year: number }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const pts = summaries.filter((s) => s.balance.amount !== null);
  const values = pts.map((s) => px(s.balance.amount!));
  const ticks = niceTicks(Math.min(...values) * 0.95, Math.max(...values));
  const [lo, hi] = [ticks[0]!, ticks.at(-1)!];
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const band = plotW / 12;
  const x = (m: number) => PAD.left + (m - 1) * band + band / 2;
  const y = (v: number) => PAD.top + plotH - ((v - lo) / (hi - lo)) * plotH;

  // Segmentos só entre meses consecutivos com dado; tracejado se uma ponta for projetada.
  const segments = pts.slice(1).flatMap((s, i) => {
    const prev = pts[i]!;
    if (s.month !== prev.month + 1) return [];
    return [{ from: prev, to: s, projected: prev.balance.projected || s.balance.projected }];
  });
  const last = pts.at(-1);

  return (
    <div className="chart" ref={ref} onMouseLeave={() => setTip(null)}>
      <svg width={width} height={HEIGHT} role="img" aria-label={`Saldo investido no fim de cada mês em ${year}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className="grid" />
            <text x={PAD.left - 6} y={y(t)} className="tick" textAnchor="end" dominantBaseline="middle">
              {compact.format(t)}
            </text>
          </g>
        ))}
        {MONTHS.map((m, i) => (
          <text key={m} x={x(i + 1)} y={HEIGHT - 8} className="tick" textAnchor="middle">
            {m}
          </text>
        ))}
        {segments.map(({ from, to, projected }) => (
          <line
            key={from.month}
            x1={x(from.month)}
            y1={y(px(from.balance.amount!))}
            x2={x(to.month)}
            y2={y(px(to.balance.amount!))}
            className={`line-balance${projected ? " is-projected" : ""}`}
          />
        ))}
        {pts.map((s) => (
          <circle key={s.month} cx={x(s.month)} cy={y(px(s.balance.amount!))} r={4} className="dot-balance" />
        ))}
        {last && (
          <text x={x(last.month) + 8} y={y(px(last.balance.amount!)) - 10} className="end-label" textAnchor={last.month > 10 ? "end" : "start"}>
            {compactBRL(last.balance.amount!)}
          </text>
        )}
        {summaries.map((s, i) => (
          <rect
            key={s.month}
            x={PAD.left + i * band}
            y={PAD.top}
            width={band}
            height={plotH}
            fill="transparent"
            tabIndex={s.balance.amount === null ? -1 : 0}
            aria-label={`${MONTHS_LONG[i]}: saldo ${brl(s.balance.amount)}`}
            onMouseEnter={() => show(s)}
            onFocus={() => show(s)}
            onBlur={() => setTip(null)}
          />
        ))}
        {tip && <line x1={tip.x} x2={tip.x} y1={PAD.top} y2={PAD.top + plotH} className="crosshair" />}
      </svg>
      <Tooltip tip={tip} width={width} />
    </div>
  );

  function show(s: MonthSummary) {
    setTip({
      x: x(s.month),
      y: PAD.top,
      title: `fim de ${MONTHS_LONG[s.month - 1]} de ${year}`,
      rows: [{ key: "balance", label: "saldo investido", value: brl(s.balance.amount), note: projNote(s.balance) }],
    });
  }
}

// Partes de um todo, maior primeiro: barras horizontais de uma cor, valor na ponta.
export function RankedBars({ parts, label }: { parts: Part[]; label: string }) {
  if (parts.length === 0) return <p className="muted">Sem dados neste mês.</p>;
  const max = Math.max(...parts.map((p) => Math.abs(px(p.amount))));
  return (
    <ul className="ranked" aria-label={label}>
      {parts.map((p) => (
        <li key={p.name}>
          <div className="ranked-row">
            <span className="ranked-name">{p.name}</span>
            <span className="ranked-track">
              <span
                className={`ranked-bar${new Decimal(p.amount).isNeg() ? " is-negative" : ""}`}
                style={{ width: `${max === 0 ? 0 : (Math.abs(px(p.amount)) / max) * 100}%` }}
              />
            </span>
            <span className="ranked-value">{formatBRL(p.amount)}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

// Fatia do total com 1 casa ("31,4%"), em Decimal.
export const share = (v: string, total: string) => `${new Decimal(v).div(total).times(100).toFixed(1).replace(".", ",")}%`;

// Total negativo (reembolso maior que o gasto) não tem área nem fatia: vai escrito abaixo do gráfico.
export function NegativeNote({ parts }: { parts: Part[] }) {
  const negative = parts.filter((p) => new Decimal(p.amount).isNeg());
  if (negative.length === 0) return null;
  return (
    <p className="card-sub">Fora do gráfico, por ser negativo: {negative.map((p) => `${p.name} (${brl(p.amount)})`).join(", ")}.</p>
  );
}

// Rosca: a cor é da instituição (posição em `order`), não do tamanho; as fatias seguem `order`, a
// sequência em que as cores vizinhas foram validadas. A lista ao lado traz nome, valor e fatia.
export function Donut({ parts, order, label }: { parts: Part[]; order: string[]; label: string }) {
  const shown = parts.filter((p) => new Decimal(p.amount).gt(0));
  if (shown.length === 0) return <p className="muted">Sem saldo para mostrar.</p>;
  const total = partsTotal(shown.map((p) => p.amount));
  const color = (name: string) => `var(--series-${order.indexOf(name) + 1})`;
  const R = 70;
  const circumference = 2 * Math.PI * R;
  let start = 0;
  const arcs = order.flatMap((name) => {
    const p = shown.find((s) => s.name === name);
    if (!p) return [];
    const length = (px(p.amount) / px(total)) * circumference;
    const arc = { p, start, length };
    start += length;
    return [arc];
  });
  const gap = arcs.length > 1 ? 2 : 0;
  return (
    <>
      <div className="donut">
        <svg viewBox="0 0 180 180" role="img" aria-label={label}>
          <g transform="rotate(-90 90 90)">
            {arcs.map(({ p, start: from, length }) => (
              <circle
                key={p.name}
                cx={90}
                cy={90}
                r={R}
                style={{ stroke: color(p.name) }}
                strokeDasharray={`${Math.max(length - gap, 1)} ${circumference}`}
                strokeDashoffset={-from}
              >
                <title>{`${p.name}: ${brl(p.amount)} (${share(p.amount, total)})`}</title>
              </circle>
            ))}
          </g>
          <text x={90} y={86} className="donut-total" textAnchor="middle">
            {compactBRL(total)}
          </text>
          <text x={90} y={103} className="tick" textAnchor="middle">
            total em R$
          </text>
        </svg>
        <ul>
          {shown.map((p) => (
            <li key={p.name}>
              <span className="swatch" style={{ background: color(p.name) }} />
              <span>{p.name}</span>
              <span className="num">{formatBRL(p.amount)}</span>
              <span className="num muted">{share(p.amount, total)}</span>
            </li>
          ))}
        </ul>
      </div>
      <NegativeNote parts={parts} />
    </>
  );
}

// Pizza: fatias na ordem das cores (a sequência em que as vizinhas foram validadas), sem cor no fim. Nome e valor ficam
// na tabela ao lado; a fatia larga o bastante leva a porcentagem escrita.
export function Pie({ slices, label }: { slices: { name: string; amount: string; slot: number | null }[]; label: string }) {
  const shown = slices.filter((s) => new Decimal(s.amount).gt(0)).sort((a, b) => (a.slot ?? 99) - (b.slot ?? 99));
  if (shown.length === 0) return null;
  const total = partsTotal(shown.map((s) => s.amount));
  const at = (turn: number, r: number) => `${90 + r * Math.sin(2 * Math.PI * turn)} ${90 - r * Math.cos(2 * Math.PI * turn)}`;
  let start = 0;
  return (
    <svg className="pie" viewBox="0 0 180 180" role="img" aria-label={label}>
      {shown.map((s) => {
        const part = px(s.amount) / px(total);
        const from = start;
        start += part;
        const [x, y] = at(from + part / 2, part > 0.99 ? 0 : 58).split(" ");
        return (
          <g key={s.name} className={s.slot === null ? "slice" : `slice slice-${s.slot}`}>
            <title>{`${s.name}: ${brl(s.amount)} (${share(s.amount, total)})`}</title>
            {part > 0.99 ? <circle cx={90} cy={90} r={86} /> : <path d={`M 90 90 L ${at(from, 86)} A 86 86 0 ${part > 0.5 ? 1 : 0} 1 ${at(start, 86)} Z`} />}
            {part >= 0.07 && <text x={x} y={y} textAnchor="middle" dominantBaseline="central">{`${Math.round(part * 100)}%`}</text>}
          </g>
        );
      })}
    </svg>
  );
}

// Itens de um grupo: barra = valor no mês; risco = média dos meses com valor realizado.
export function GroupItems({ items, monthLabel }: { items: ItemDetail[]; monthLabel: string }) {
  const max = Math.max(...items.flatMap((i) => [Math.abs(px(i.amount ?? "0")), Math.abs(px(i.mean ?? "0"))]));
  const pct = (v: string) => `${max === 0 ? 0 : (Math.abs(px(v)) / max) * 100}%`;
  return (
    <ul className="ranked detail" aria-label={`Itens do grupo em ${monthLabel}`}>
      {items.map((i) => (
        <li key={i.name}>
          <div className="ranked-row">
            <span className="ranked-name">{i.name}</span>
            <span className="ranked-track">
              {i.amount !== null && <span className="ranked-bar" style={{ width: pct(i.amount) }} />}
              {i.mean !== null && (
                <span className="mean-mark" style={{ left: pct(i.mean) }} title={`média ${formatBRL(i.mean)}`} />
              )}
            </span>
            <span className="ranked-value">
              {i.amount === null ? (
                <span className="empty">—</span>
              ) : (
                <span className={i.projected ? "projected" : undefined}>{formatBRL(i.amount)}</span>
              )}
              <span className="mean-text">
                {i.mean === null
                  ? "sem mês realizado"
                  : `média realizada ${formatBRL(i.mean)} · ${i.n} ${i.n === 1 ? "mês" : "meses"}`}
              </span>
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

// Colunas de uma série com zero no meio: positivo para cima, negativo para baixo. Com `onSelect`, o mês é clicável.
export interface Column { amount: string | null; projected: boolean; rows: Tip["rows"] }
export function ColumnChart({ columns, year, label, selected, onSelect }: {
  columns: Column[]; year: number; label: string; selected?: number; onSelect?: (month: number) => void;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const values = columns.flatMap((c) => (c.amount === null ? [] : [px(c.amount)]));
  const ticks = niceTicks(Math.min(0, ...values), Math.max(0, ...values));
  const [lo, hi] = [ticks[0]!, ticks.at(-1)!];
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const y = (v: number) => PAD.top + plotH - ((v - lo) / (hi - lo)) * plotH;
  const band = plotW / 12;
  const barW = Math.min(24, band * 0.7);
  const show = (i: number) => setTip({ x: PAD.left + i * band + band / 2, y: PAD.top, title: `${MONTHS_LONG[i]} de ${year}`, rows: columns[i]!.rows });
  return (
    <div className="chart" ref={ref} onMouseLeave={() => setTip(null)}>
      <svg width={width} height={HEIGHT} role="group" aria-label={label}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className="grid" />
            <text x={PAD.left - 6} y={y(t)} className="tick" textAnchor="end" dominantBaseline="middle">
              {compact.format(t)}
            </text>
          </g>
        ))}
        {columns.map((c, i) => {
          const x0 = PAD.left + i * band + (band - barW) / 2;
          let path = null;
          if (c.amount !== null && !new Decimal(c.amount).isZero()) {
            const n = px(c.amount);
            const [top, bottom] = n > 0 ? [y(n), y(0)] : [y(0), y(n)];
            const h = bottom - top;
            const r = Math.min(4, h, barW / 2);
            // Ponta arredondada no lado do valor; base reta no zero.
            const d =
              n > 0
                ? `M${x0},${bottom} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x0 + barW - r} Q${x0 + barW},${top} ${x0 + barW},${top + r} V${bottom} Z`
                : `M${x0},${top} V${bottom - r} Q${x0},${bottom} ${x0 + r},${bottom} H${x0 + barW - r} Q${x0 + barW},${bottom} ${x0 + barW},${bottom - r} V${top} Z`;
            path = <path d={d} className={`${n > 0 ? "fill-income" : "fill-expense"}${c.projected ? " is-projected" : ""}`} />;
          }
          const text = `${MONTHS_LONG[i]}: ${c.rows.map((r) => `${r.label} ${r.value}`).join(", ")}`;
          return (
            <g key={i}>
              {selected === i + 1 && <rect x={PAD.left + i * band} y={PAD.top} width={band} height={plotH + 22} rx={4} className="selected-band" />}
              {path}
              <text x={PAD.left + i * band + band / 2} y={HEIGHT - 8} className={selected === i + 1 ? "tick is-selected" : "tick"} textAnchor="middle">
                {band < 26 ? MONTHS[i]![0] : MONTHS[i]}
              </text>
              <rect
                x={PAD.left + i * band}
                y={PAD.top}
                width={band}
                height={plotH + 22}
                fill="transparent"
                tabIndex={c.amount === null && !onSelect ? -1 : 0}
                aria-label={text}
                {...(onSelect && {
                  role: "button",
                  "aria-pressed": selected === i + 1,
                  style: { cursor: "pointer" },
                  onClick: () => onSelect(i + 1),
                  onKeyDown: (e: React.KeyboardEvent) => {
                    if (e.key !== "Enter" && e.key !== " ") return;
                    e.preventDefault();
                    onSelect(i + 1);
                  },
                })}
                onMouseEnter={() => show(i)}
                onFocus={() => show(i)}
                onBlur={() => setTip(null)}
              />
            </g>
          );
        })}
        <line x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} className="axis" pointerEvents="none" />
      </svg>
      <Tooltip tip={tip} width={width} />
    </div>
  );
}

// Soma decimal de textos (para totais pequenos dentro de componentes).
export function partsTotal(values: string[]): string {
  return values.reduce((s, v) => s.plus(v), new Decimal(0)).toString();
}

export function Card({ title, sub, children, table }: { title: string; sub?: string; children: ReactNode; table?: ReactNode }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {sub && <p className="card-sub">{sub}</p>}
      {children}
      {table && (
        <details>
          <summary>Ver como tabela</summary>
          {table}
        </details>
      )}
    </section>
  );
}
