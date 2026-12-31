import { useLayoutEffect, useRef, useState } from "react";
import { MONTH_ABBR, MONTH_NAME } from "@finapp/core";
import type { Series } from "./netWorth";

// Peças comuns aos gráficos em SVG.
export function niceTicks(min: number, max: number, count = 4): number[] {
  const span = max - min || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const ticks: number[] = [];
  for (let t = Math.floor(min / step) * step; t <= max + step * 0.001; t += step) ticks.push(t);
  // Uma marca só (sem dados ou todos iguais) deixaria a escala com altura zero.
  if (ticks.length < 2 || ticks.at(-1)! < max) ticks.push(ticks.at(-1)! + step);
  return ticks;
}

export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(600);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => e!.contentRect.width > 0 && setWidth(e!.contentRect.width)); // 0 = tela escondida: fica a última largura
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

export interface Tip {
  x: number;
  y: number;
  title: string;
  rows: { key: string; label: string; value: string; note?: string }[]; // key = classe key-… do CSS
}

// Abre à direita do ponto na metade esquerda do gráfico; à esquerda na metade direita.
export function Tooltip({ tip, width }: { tip: Tip | null; width: number }) {
  if (!tip) return null;
  const style = tip.x < width / 2 ? { left: tip.x + 12, top: tip.y } : { right: width - tip.x + 12, top: tip.y };
  return (
    <div className="tooltip" style={style} role="status">
      <div className="tooltip-title">{tip.title}</div>
      {tip.rows.map((r) => (
        <div key={r.label} className="tooltip-row">
          <span className={`key key-${r.key}`} />
          <strong>{r.value}</strong>
          <span className="muted">
            {r.label}
            {r.note ? ` · ${r.note}` : ""}
          </span>
        </div>
      ))}
    </div>
  );
}

export const PAD = { top: 12, right: 12, bottom: 26, left: 52 };
export const HEIGHT = 220;

// Cor de cada série (paleta validada). As de nome fixo têm a sua; as contas, em ordem alfabética, usam as outras.
const COLOR: Record<string, string> = { "No ano": "1", "No mês": "2", Base: "1", Cenário: "2", CDI: "1", IPCA: "2", Dólar: "1", Patrimônio: "1", Renda: "3", Despesa: "2" };
const ACCOUNT_COLORS = ["3", "7", "4", "5", "6", "8"];
export function seriesColor(series: readonly Series[], shown: string): string {
  const name = series.find((s) => s.name === shown)?.goalOf ?? shown;
  const accounts = [...new Set(series.filter((x) => !COLOR[x.name]).map((x) => x.goalOf ?? x.name))].sort();
  return COLOR[name] ?? ACCOUNT_COLORS[accounts.indexOf(name) % ACCOUNT_COLORS.length]!;
}
const LABEL_GAP = 15;
const CHAR = 7; // largura de uma letra do nome na ponta, com folga

// Linhas mês a mês, com o nome e o último valor na ponta. Mês sem dado quebra a linha.
// `band`: faixa em volta da série de mesmo nome. `axis`: um ponto por posição, com os nomes dados aqui, em vez de meses.
export function LineChart({ series, year, label, format, band: range, axis }: {
  series: Series[]; year: number; label: string; format: (v: string) => string; band?: { name: string; low: string[]; high: string[] } | null; axis?: { tick: (i: number, room: number) => string; title: (i: number) => string };
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<Tip | null>(null);
  const values = [...series.flatMap((s) => s.points.flatMap((p) => (p === null ? [] : Number(p)))), ...[...(range?.low ?? []), ...(range?.high ?? [])].map(Number)]; // só para pixel
  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const [lo, hi] = [ticks[0]!, ticks.at(-1)!];
  // Espaço dos nomes à direita, pelo mais comprido. Em gráfico estreito com várias séries, eles vão para uma legenda embaixo.
  const below = series.length > 1 && width < 480;
  const labels = series.map((s) => `${series.length > 1 ? `${s.name} ` : ""}${format(s.points.findLast((p) => p !== null) ?? "0")}`);
  const plotW = width - PAD.left - 16 - (below ? 0 : CHAR * Math.max(...labels.map((t) => t.length)));
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const n = Math.max(axis ? 1 : 12, ...series.map((s) => s.points.length)); // 12 meses por ano, a partir de janeiro de `year`
  const band = plotW / n;
  const x = (i: number) => PAD.left + i * band + band / 2;
  const y = (v: number | string) => PAD.top + plotH - ((Number(v) - lo) / (hi - lo)) * plotH;

  // Nomes na ponta, de cima para baixo, sem se sobrepor.
  const ends = series
    .map((s, k) => {
      const i = s.points.findLastIndex((p) => p !== null);
      return { name: s.name, i, value: s.points[i]!, top: y(s.points[i]!), text: labels[k]! };
    })
    .sort((a, b) => a.top - b.top);
  for (let k = 1; k < ends.length; k++) ends[k]!.top = Math.max(ends[k]!.top, ends[k - 1]!.top + LABEL_GAP);

  const show = (i: number) =>
    setTip({
      x: x(i),
      y: PAD.top,
      title: axis ? axis.title(i) : `fim de ${MONTH_NAME[i % 12]} de ${year + Math.floor(i / 12)}`,
      rows: series
        .filter((s) => s.points[i] !== null)
        .sort((a, b) => Number(b.points[i]) - Number(a.points[i]))
        .map((s) => ({ key: `s${seriesColor(series, s.name)}`, label: s.name, value: format(s.points[i]!) }))
        .concat(range ? [{ key: `s${seriesColor(series, range.name)}`, label: "Faixa", value: `${format(range.low[i]!)} a ${format(range.high[i]!)}` }] : []),
    });

  return (
    <div className="chart" ref={ref} onMouseLeave={() => setTip(null)}>
      <svg width={width} height={HEIGHT} role="img" aria-label={label}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={PAD.left + plotW} y1={y(t)} y2={y(t)} className="grid" />
            <text x={PAD.left - 6} y={y(t)} className="tick" textAnchor="end" dominantBaseline="middle">
              {format(String(t))}
            </text>
          </g>
        ))}
        {Array.from({ length: n }, (_, i) => MONTH_ABBR[i % 12]!).map((m, i) => (
          <text key={i} x={x(i)} y={HEIGHT - 8} className="tick" textAnchor="middle">
            {axis ? axis.tick(i, band) : n > 12 ? (i % 12 === 0 ? year + i / 12 : i % 6 === 0 && band > 12 ? m : "") : band < 26 ? m[0] : m}
          </text>
        ))}
        {range && (
          <polygon
            points={[...range.high.map((v, i) => `${x(i)},${y(v)}`), ...range.low.map((v, i) => `${x(i)},${y(v)}`).reverse()].join(" ")}
            fill={`var(--series-${seriesColor(series, range.name)})`}
            fillOpacity={0.14}
          />
        )}
        {tip && <line x1={tip.x} x2={tip.x} y1={PAD.top} y2={PAD.top + plotH} className="crosshair" />}
        {series.map((s) => (
          <g key={s.name} style={{ color: `var(--series-${seriesColor(series, s.name)})` }}>
            <path
              d={s.points.map((p, i) => (p === null ? "" : `${(s.points[i - 1] ?? null) === null ? "M" : "L"}${x(i)},${y(p)}`)).join("")}
              className={`line-series${s.goalOf ? " is-goal" : ""}`}
            />
          </g>
        ))}
        {ends.map((e) => (
          <g key={e.name}>
            <circle cx={x(e.i)} cy={y(e.value)} r={4} className="dot-series" style={{ color: `var(--series-${seriesColor(series, e.name)})` }} />
            {!below && <text x={x(e.i) + 10} y={e.top} className="end-label" dominantBaseline="middle">{e.text}</text>}
          </g>
        ))}
        {Array.from({ length: n }, (_, i) => axis ? axis.title(i) : `${MONTH_NAME[i % 12]} de ${year + Math.floor(i / 12)}`).map((m, i) => {
          const has = series.some((s) => (s.points[i] ?? null) !== null);
          return (
            <rect
              key={m}
              x={PAD.left + i * band}
              y={PAD.top}
              width={band}
              height={plotH}
              fill="transparent"
              tabIndex={has ? 0 : -1}
              aria-label={`${m}: ${series.map((s) => `${s.name} ${s.points[i] === null ? "sem dado" : format(s.points[i]!)}`).join(", ")}${range ? `, faixa de ${format(range.low[i]!)} a ${format(range.high[i]!)}` : ""}`}
              onMouseEnter={() => (has ? show(i) : setTip(null))}
              onFocus={() => show(i)}
              onBlur={() => setTip(null)}
            />
          );
        })}
      </svg>
      {below && (
        <div className="legend line-legend">
          {series.map((s, k) => <span key={s.name}><i className={s.goalOf ? "is-goal" : undefined} style={{ color: `var(--series-${seriesColor(series, s.name)})` }} />{labels[k]}</span>)}
        </div>
      )}
      <Tooltip tip={tip} width={width} />
    </div>
  );
}
