import { useState } from "react";
import { MONTH_ABBR, MONTH_NAME } from "@finapp/core";
import { Empty, type Go } from "./Empty";
import { AllocationCard } from "./AllocationCard";
import { FiiCard } from "./FiiCard";
import { ConcentrationCard } from "./ConcentrationCard";
import { StockCard } from "./StockCard";
import { UsStockCard } from "./UsStockCard";
import { BalanceChart, Card, ColumnChart, Donut, partsTotal, projNote, RankedBars } from "./figures";
import { brl, formatBRL, list } from "./format";
import type { BudgetResponse } from "./grid";
import { LiquidityAndReserve } from "./LiquidityCard";
import type { View } from "./menu";
import { lastBalanceMonth, monthSummaries, parts } from "./summary";
import { FreedomCard, NetWorthCard, PositionsCard, RatesCard } from "./WealthCards";

// As telas de Investimentos ficam montadas juntas: a classe escolhida na Carteira muda o prazo padrão da Liquidez.
export function Investments({ view, year, data, onRates, onGo }: { view: View; year: number; data: BudgetResponse; onRates: () => void; onGo: Go }) {
  const [classesVersion, setClassesVersion] = useState(0); // a classe muda o prazo padrão da liquidez
  const [stocksVersion, setStocksVersion] = useState(0); // número novo da SEC ou setor novo muda a concentração
  const onStocks = () => setStocksVersion((n) => n + 1);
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
      <div hidden={view !== "carteira"}>
      {latest && (
        <div className="cards-2">
          <NetWorthCard invested={latest.balance.amount!} year={year} month={latest.month} version={data} />
          <Card title="Carteira por instituição" sub={`Último saldo lançado: ${MONTH_NAME[latest.month - 1]} de ${year}`}>
            <Donut parts={parts(data, "investBalance", "name", latest.month)} order={accounts} label="Saldo por instituição" />
          </Card>
        </div>
      )}
      <AllocationCard version={data} onSaved={() => setClassesVersion((n) => n + 1)} balances={latest ? parts(data, "investBalance", "name", latest.month) : []} />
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
              {summaries.filter((m) => m.balanceMissing.length > 0).map((m) => `${MONTH_NAME[m.month - 1]} (${list(m.balanceMissing)})`).join("; ")}.
            </p>
          )}
        </Card>
      ) : (
        <Empty title={`Nenhum saldo de investimento em ${year}`} actions={[["Digitar saldo", () => onGo("contas")], ["Importar extrato", () => onGo("importar")]]}>
          Digite o saldo do mês de cada conta, em Contas, ou importe o extrato da corretora.
        </Empty>
      )}
      <PositionsCard version={data} />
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
      </div>
      <div hidden={view !== "rentabilidade"}>
        <RatesCard year={year} version={data} onRefresh={onRates} />
        <FreedomCard data={data} />
      </div>
      <div hidden={view !== "liquidez"}><LiquidityAndReserve version={data} classesVersion={classesVersion} onGo={onGo} /></div>
      <div hidden={view !== "fundos"}><FiiCard version={data} /></div>
      <div hidden={view !== "acoes"}>
        <StockCard version={data} onSaved={onStocks} />
        <UsStockCard version={data} onSaved={onStocks} />
        <ConcentrationCard version={data} saved={stocksVersion} />
      </div>
    </>
  );
}
