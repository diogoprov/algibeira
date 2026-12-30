import { useState } from "react";
import { formatBRL, MONTH_ABBR, MONTH_NAME } from "@finapp/core";
import { Empty, type Go } from "./Empty";
import { AllocationCard } from "./AllocationCard";
import { FiiCard } from "./FiiCard";
import { BalanceChart, brl, Card, ColumnChart, Donut, partsTotal, projNote, RankedBars } from "./figures";
import type { BudgetResponse } from "./grid";
import { LiquidityAndReserve } from "./LiquidityCard";
import { lastBalanceMonth, monthSummaries, parts } from "./summary";
import { RetirementCard } from "./RetirementCard";
import { FreedomCard, NetWorthCard, PositionsCard, RatesCard } from "./WealthCards";

// Tela Investimentos: carteira, patrimônio, rentabilidade e aplicações do ano.
export function Investments({ year, data, onRates, onGo }: { year: number; data: BudgetResponse; onRates: () => void; onGo: Go }) {
  const [classesVersion, setClassesVersion] = useState(0); // a classe muda o prazo padrão da liquidez
  const [reserveVersion, setReserveVersion] = useState(0); // os objetivos conferem o que já está na reserva
  const summaries = monthSummaries(data);
  // A carteira é uma foto: mostra o último saldo do ano.
  const latest = lastBalanceMonth(summaries, 12);
  const accounts = data.categories.filter((c) => c.kind === "investBalance").map((c) => c.name);
  const contributions = parts(data, "investContribution", "name");
  const kinds = new Map(data.categories.map((c) => [c.id, c.kind]));
  const columns = MONTH_ABBR.map((_, i) => {
    const cells = data.cells.filter((c) => c.month === i + 1 && kinds.get(c.categoryId) === "investContribution");
    const amount = cells.length === 0 ? null : partsTotal(cells.map((c) => c.amount));
    const label = amount === null ? "sem dado" : amount.startsWith("-") ? "resgate líquido" : "aporte líquido";
    return { amount, projected: cells.some((c) => c.status === "projected"), rows: [{ key: amount?.startsWith("-") ? "expense" : "income", label, value: brl(amount) }] };
  });
  return (
    <>
      {latest && (
        <div className="cards-2">
          <NetWorthCard invested={latest.balance.amount!} year={year} month={latest.month} version={data} />
          <Card title="Carteira por instituição" sub={`Último saldo lançado: ${MONTH_NAME[latest.month - 1]} de ${year}`}>
            <Donut parts={parts(data, "investBalance", "name", latest.month)} order={accounts} label="Saldo por instituição" />
          </Card>
        </div>
      )}
      <AllocationCard version={data} onSaved={() => setClassesVersion((n) => n + 1)} balances={latest ? parts(data, "investBalance", "name", latest.month) : []} />
      <LiquidityAndReserve version={data} classesVersion={classesVersion} onReserve={() => setReserveVersion((n) => n + 1)} />
      {summaries.some((m) => m.balance.amount !== null) ? (
        <Card
          title="Saldo investido"
          sub={`Soma das contas no fim de cada mês, ${year}`}
          table={
            <table className="mini">
              <thead><tr><th>Mês</th><th className="num">Saldo</th></tr></thead>
              <tbody>
                {summaries.map((m) => (
                  <tr key={m.month}>
                    <th scope="row">{MONTH_ABBR[m.month - 1]}</th>
                    <td className={`num${m.balance.amount === null ? " empty" : m.balance.projected ? " projected" : ""}`} title={projNote(m.balance) || undefined}>
                      {m.balance.amount === null ? "—" : formatBRL(m.balance.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          }
        >
          <BalanceChart summaries={summaries} year={year} />
          {summaries.some((m) => m.balanceMissing.length > 0) && (
            <p className="card-sub">
              Meses sem o saldo de todas as contas ficam vazios. Faltam:{" "}
              {summaries.filter((m) => m.balanceMissing.length > 0).map((m) => `${MONTH_NAME[m.month - 1]} (${m.balanceMissing.join(", ")})`).join("; ")}.
            </p>
          )}
        </Card>
      ) : (
        <Empty title={`Nenhum saldo de investimento em ${year}`} actions={[["Digitar saldo", () => onGo("ajustes")], ["Importar extrato", () => onGo("importar")]]}>
          Digite o saldo do mês de cada conta, em Ajustes, ou importe o extrato da corretora.
        </Empty>
      )}
      <RatesCard year={year} version={data} onRefresh={onRates} />
      <FreedomCard data={data} />
      <RetirementCard version={data} reserveVersion={reserveVersion} />
      <PositionsCard version={data} />
      <FiiCard version={data} />
      {contributions.length > 0 && (
        <div className="cards-2">
          <Card title="Aplicações por mês" sub={`Aporte (+) ou resgate (−) líquido, ${year}`}>
            <ColumnChart columns={columns} year={year} label={`Aportes e resgates por mês em ${year}`} />
          </Card>
          <Card title="Aplicações por conta" sub={`Soma no ano, ${year}`}>
            <RankedBars parts={contributions} label="Aplicações por conta no ano" />
          </Card>
        </div>
      )}
    </>
  );
}
