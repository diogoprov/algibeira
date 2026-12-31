import { Decimal } from "decimal.js";
import { MONTH_ABBR as MONTHS, MONTH_NAME as MONTHS_LONG } from "@finapp/core";
import { comma, formatBRL } from "./format";
import { MATERIAL_BRL, MATERIAL_PCT, type Statement, type StatementLine } from "./summary";

// Demonstrativo do mês (formato DRE): grupos de receita e despesa, resultado e taxa de poupança,
// contra o mês anterior e o orçado congelado. Variação relevante ganha marcador e texto, não só cor.
function signed(v: string | null, suffix = ""): string {
  if (v === null) return "—";
  const d = new Decimal(v);
  const body = suffix ? comma(d.abs().toFixed(1)) : formatBRL(d.abs());
  return `${d.isNeg() ? "−" : d.isZero() ? "" : "+"}${body}${suffix}`;
}

export function StatementTable({ st, month, year }: { st: Statement; month: number; year: number }) {
  const prior = month > 1 ? MONTHS_LONG[month - 2] : null;
  const row = (l: StatementLine, kind: "income" | "expense" | "net", strong = false) => {
    // Seta = direção (▲ subiu, ▼ caiu). Favorável/desfavorável vai no texto: despesa subir é
    // desfavorável; receita ou resultado cair é desfavorável.
    const worse = l.delta !== null && (kind === "expense" ? new Decimal(l.delta).gt(0) : new Decimal(l.delta).lt(0));
    return (
      <tr key={`${kind}-${l.label}`} className={`${strong ? "total" : ""}${l.material ? " material" : ""}`}>
        <th scope="row">
          {l.material && (
            <span className="flag" title={`variação relevante (${worse ? "desfavorável" : "favorável"})`}>
              {new Decimal(l.delta!).gt(0) ? "▲" : "▼"}
            </span>
          )}
          {l.label}
        </th>
        <td className={`num${l.projected ? " projected" : ""}`}>{l.current === null ? "—" : formatBRL(l.current)}</td>
        <td className={`num${l.priorProjected ? " projected" : ""}`}>{l.prior === null ? "—" : formatBRL(l.prior)}</td>
        <td className="num">{signed(l.delta)}</td>
        <td className="num">{signed(l.deltaPct, "%")}</td>
        {st.hasPlan && (
          <>
            <td className="num">{l.plan === null ? "—" : formatBRL(l.plan)}</td>
            <td className="num">{signed(l.planDelta)}</td>
          </>
        )}
      </tr>
    );
  };
  const rate = (v: string | null) => (v === null ? "—" : `${comma(v)}%`);
  return (
    <section className="card statement" aria-label="Demonstrativo do mês">
      <h2>Demonstrativo de {MONTHS_LONG[month - 1]} de {year}</h2>
      <p className="card-sub">
        Receitas e despesas por grupo, contra {prior ? `${prior}` : "o mês anterior (sem dado em janeiro)"}
        {st.hasPlan ? " e o orçado congelado" : "; sem orçado congelado para este mês"}. ▲▼ = subiu ou caiu pelo menos{" "}
        {MATERIAL_PCT}% e R$ {MATERIAL_BRL}. Valor em cinza e itálico tem parte projetada.
      </p>
      <div className="scroll-x">
        <table className="statement-table">
          <thead>
            <tr>
              <th />
              <th className="num">{MONTHS[month - 1]}</th>
              <th className="num">{prior ? MONTHS[month - 2] : "anterior"}</th>
              <th className="num">Δ R$</th>
              <th className="num">Δ %</th>
              {st.hasPlan && (
                <>
                  <th className="num">Orçado</th>
                  <th className="num">Δ orçado</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            <tr className="section"><th colSpan={7}>Receitas</th></tr>
            {st.income.map((l) => row(l, "income"))}
            {row(st.incomeTotal, "income", true)}
            <tr className="section"><th colSpan={7}>Despesas</th></tr>
            {st.expense.map((l) => row(l, "expense"))}
            {row(st.expenseTotal, "expense", true)}
            <tr className="section"><th colSpan={7}>Resultado</th></tr>
            {row(st.net, "net", true)}
            <tr>
              <th scope="row">Taxa de poupança</th>
              <td className="num">{rate(st.savingsRate.current)}</td>
              <td className="num">{rate(st.savingsRate.prior)}</td>
              <td className="num" colSpan={st.hasPlan ? 4 : 2} />
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
