import { useEffect, useState } from "react";
import { Decimal } from "decimal.js";
import { addMonths, type Debt, debtBalance, formatBRL, impliedRate, payoffRate, payoffValue, simulatePrepayment, today } from "@finapp/core";
import { Assets } from "./Assets";
import { DeleteDebt, NewDebtForm, PaymentForm, QuoteForm } from "./DebtForms";
import { Fold } from "./Fold";
import type { View } from "./menu";
import { accumulated, type AccountReturn, assetTotal, type AssetValue, type MonthRates, nextInstalment } from "./netWorth";
import { read } from "./WealthCards";

const brl = (v: string | Decimal) => `R$ ${formatBRL(v)}`;
export const comma = (v: string) => v.replace(".", ",");
const day = (iso: string) => iso.split("-").reverse().join("/");
// Texto digitado ("6.000,00", "14,5", "14.5") → decimal; null se não for um valor positivo. O ponto
// separa milhar só em grupos de três; fora disso, é decimal.
export const typed = (text: string) => {
  const s = text.trim();
  const v = (/^[1-9]\d{0,2}(\.\d{3})+(,\d{1,2})?$/.test(s) ? s.replaceAll(".", "") : s).replace(",", ".");
  return /^\d+(\.\d{1,2})?$/.test(v) && new Decimal(v).gt(0) ? v : null;
};

// CDI dos meses fechados mais recentes (até 12), levado a 12 meses.
export function yearlyCdi(rates: readonly MonthRates[], on: string): { percent: string; months: number } | null {
  const closed = rates.filter((r) => r.cdi !== null && r.month < on.slice(0, 7)).sort((a, b) => a.month.localeCompare(b.month)).slice(-12);
  const total = accumulated(closed.map((r) => r.cdi!));
  if (total === null) return null;
  const yearly = new Decimal(total).div(100).plus(1).pow(new Decimal(12).div(closed.length)).minus(1).times(100);
  return { percent: yearly.toFixed(2), months: closed.length };
}

// Rendimento medido de cada conta que dá para resgatar e tem rentabilidade mensal, nos meses fechados
// e seguidos mais recentes (até 12), levado a 12 meses. `real` = acima do IPCA.
export interface PortfolioYield {
  account: string;
  percent: string;
  real: string | null; // null se faltar o IPCA de algum mês
  from: string;
  to: string;
  months: number;
}
export function yearlyPortfolios(returns: readonly AccountReturn[], rates: readonly MonthRates[], on: string): PortfolioYield[] {
  const accounts = [...new Set(returns.filter((r) => !r.locked).map((r) => r.account))];
  return accounts.flatMap((a) => yearlyPortfolio(a, returns.filter((r) => r.account === a), rates, on) ?? []);
}
function yearlyPortfolio(account: string, returns: readonly AccountReturn[], rates: readonly MonthRates[], on: string): PortfolioYield | null {
  // O servidor manda o acumulado no ano; o fator do mês é a razão entre dois acumulados.
  const factors = new Map(returns.flatMap((r) => {
    const total = r.months.map((m) => new Decimal(m.percent).div(100).plus(1));
    return r.months.map((m, i) => [m.month, i === 0 ? total[i]! : total[i]!.div(total[i - 1]!)] as const);
  }));
  const to = [...factors.keys()].filter((m) => m < on.slice(0, 7)).sort().at(-1);
  if (to === undefined) return null;
  const months: string[] = [];
  for (let m = to; factors.has(m) && months.length < 12; m = addMonths(m, -1)) months.unshift(m);
  const growth = months.reduce((f, m) => f.times(factors.get(m)!), new Decimal(1));
  const ipca = months.map((m) => rates.find((r) => r.month === m)?.ipca ?? null);
  const prices = ipca.includes(null) ? null : ipca.reduce<Decimal>((f, p) => f.times(new Decimal(p!).div(100).plus(1)), new Decimal(1));
  const yearly = (f: Decimal) => f.pow(new Decimal(12).div(months.length)).minus(1).times(100).toFixed(2);
  return { account, percent: yearly(growth), real: prices && yearly(growth.div(prices)), from: months[0]!, to, months: months.length };
}

// "AAAA-MM" (dívida sem dia certo) só atrasa quando o mês acaba.
const overdue = (dueDate: string, on: string) => dueDate < on.slice(0, dueDate.length);
const monthYear = (m: string) => m.split("-").reverse().join("/");

function Simulator({ debt, on, cdi, own }: { debt: Debt; on: string; cdi: { percent: string; months: number } | null; own: PortfolioYield[] }) {
  const [extra, setExtra] = useState("");
  // Começa no rendimento medido; se for negativo, no CDI: o campo só aceita valor positivo.
  const start = own.find((o) => new Decimal(o.percent).gt(0)) ?? cdi;
  const [gross, setGross] = useState(start ? comma(start.percent) : "");
  const [money, rate] = [typed(extra), typed(gross)];
  const s = money && rate ? simulatePrepayment(debt, on, money, rate) : null;
  const difference = s && new Decimal(s.saved).minus(s.earned);
  return (
    <Fold card title="Amortizar ou investir" hint={debt.name}>
      <p className="card-sub">{debt.name}. O valor paga as parcelas mais distantes que couberem nele, onde o desconto é maior.</p>
      <div className="filters">
        <label>
          Valor extra (R$) <input inputMode="decimal" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="ex.: 6.000,00" size={12} />
        </label>
        <label>
          Rendimento bruto da carteira (% ao ano) <input inputMode="decimal" value={gross} onChange={(e) => setGross(e.target.value)} size={6} />
        </label>
      </div>
      {own.map((o) => (
        <p key={o.account} className="card-sub">
          <strong>Sua carteira em {o.account} rendeu {comma(o.percent)}% ao ano</strong>, antes do Imposto de Renda, medido de {monthYear(o.from)} a {monthYear(o.to)}
          {o.months < 12 && " e levado a 12 meses"}{o.real && `. Descontada a inflação, ${comma(o.real)}%`}.
        </p>
      ))}
      {own.length > 0 && <p className="card-sub">Só entram contas com rentabilidade mensal registrada. Ficam fora as que você marcou em Contas como “não dá para resgatar agora”.</p>}
      {cdi && <p className="card-sub">CDI: {comma(cdi.percent)}% ao ano, pelos últimos {cdi.months} meses fechados.</p>}
      {own.length > 0 && cdi && (
        <div className="filters">
          {[...own.map((o) => [`Usar ${o.account}`, o.percent]), ["Usar CDI", cdi.percent]].map(([name, value]) => (
            <button key={name} aria-pressed={gross === comma(value!)} onClick={() => setGross(comma(value!))}>{name}</button>
          ))}
        </div>
      )}
      {(extra !== "" && !money) || (gross !== "" && !rate) ? <p role="alert">Use números como 6.000,00 e 14,5.</p> : null}
      {s && s.numbers.length === 0 && <p>O valor não cobre nenhuma parcela hoje.</p>}
      {s && difference && s.numbers.length > 0 && (
        <>
          <div className="stat-value">
            {difference.isZero() ? "Empate" : `${difference.gt(0) ? "Amortizar" : "Investir"} rende ${brl(difference.abs())} a mais`}
          </div>
          <table className="mini">
            <tbody>
              <tr><th scope="row">Parcelas pagas</th><td className="num">{s.numbers.join(", ")}</td></tr>
              <tr><th scope="row">Custo hoje</th><td className="num">{formatBRL(s.cost)}</td></tr>
              <tr><th scope="row">Desconto ao amortizar</th><td className="num">{formatBRL(s.saved)}</td></tr>
              <tr><th scope="row">Rendimento líquido ao investir</th><td className="num">{formatBRL(s.earned)}</td></tr>
              <tr><th scope="row">Empata com carteira de</th><td className="num">{comma(s.breakEven!)}% ao ano</td></tr>
            </tbody>
          </table>
          <p className="card-sub">
            Investir: o mesmo dinheiro aplicado até o vencimento de cada parcela, menos o Imposto de Renda da renda fixa (22,5% a 15%, pelo
            prazo). O desconto é certo e sem imposto; o rendimento é uma suposição.
          </p>
        </>
      )}
    </Fold>
  );
}

function DebtCard({ debt, on, onChange }: { debt: Debt; on: string; onChange: (debts: Debt[]) => void }) {
  const [editing, setEditing] = useState<number | null>(null); // parcela com o formulário de pagamento aberto
  const rate = payoffRate(debt);
  const { open, nominal, payoff } = debtBalance(debt, on);
  const paid = debt.installments.filter((i) => !open.includes(i));
  const discount = paid.reduce((s, i) => s.plus(i.amount).minus(i.paid!.amount), new Decimal(0));
  const lastQuote = debt.quotes.map((q) => q.payDate).sort().at(-1);
  return (
    <section className="card">
      <h2>{debt.name}</h2>
      <div className="stat-value">{brl(payoff)}</div>
      {open.length > 0 ? (
        <>
          <div className="goal-track" aria-hidden="true"><span className="fill-income" style={{ width: `${(paid.length / debt.installments.length) * 100}%` }} /></div>
          <p className="card-sub">
            {paid.length} de {debt.installments.length} parcelas pagas. {overdue(open[0]!.dueDate, on) ? "Em atraso desde" : "A próxima vence em"} {day(open[0]!.dueDate)}: {brl(open[0]!.amount)}.
          </p>
        </>
      ) : <p className="card-sub">Quitada: {debt.installments.length} parcelas pagas.</p>}
      <Fold title="Parcelas" hint={`${open.length} em aberto`}>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Nº</th>
                <th scope="col" className="num">Vencimento</th>
                <th scope="col" className="num">Parcela</th>
                {rate && <th scope="col" className="num">Pagar hoje</th>}
                <th scope="col" className="num">Desconto</th>
                <th scope="col" className="num">Situação</th>
                <th scope="col" aria-label="Ação"></th>
              </tr>
            </thead>
            <tbody>
              {debt.installments.map((i) => {
                if (editing === i.number) {
                  return (
                    <tr key={i.number}>
                      <td colSpan={rate ? 7 : 6}>
                        <PaymentForm debt={debt} installment={i} suggested={payoffValue(i, i.dueDate > on ? rate : null, on).toFixed(2)} on={on} onDone={(debts) => { setEditing(null); if (debts) onChange(debts); }} />
                      </td>
                    </tr>
                  );
                }
                const cost = open.includes(i) ? payoffValue(i, rate, on) : new Decimal(i.paid!.amount);
                return (
                  <tr key={i.number}>
                    <th scope="row">{i.number}</th>
                    <td className="num">{day(i.dueDate)}</td>
                    <td className="num">{formatBRL(i.amount)}</td>
                    {rate && <td className="num">{open.includes(i) ? formatBRL(cost) : "—"}</td>}
                    <td className="num">{formatBRL(new Decimal(i.amount).minus(cost))}</td>
                    <td className="num">{open.includes(i) ? "em aberto" : `${formatBRL(cost)} em ${day(i.paid!.date)}`}</td>
                    <td><button className="link" aria-label={`${i.paid ? "Mudar o pagamento da" : "Pagar a"} parcela ${i.number}`} onClick={() => setEditing(i.number)}>{i.paid ? "Mudar" : "Paguei"}</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Fold>
      <Fold title="Detalhes e cotações" hint={rate ? "inclui o desconto do banco" : ""}>
      <p className="card-sub">
        {rate
          ? `Valor para quitar hoje, estimado com o desconto de ${comma(rate.times(100).toFixed(2))}% ao ano das cotações de ${day(lastQuote!)}. Soma das parcelas: ${brl(nominal)}.`
          : "O valor é a soma do que falta pagar, sem juros nem desconto."}
        {discount.gt(0) && ` Desconto já obtido por antecipar: ${brl(discount)}.`}
      </p>
      {debt.quotes.length > 0 && (
        <details>
          <summary>Ver cotações do banco</summary>
          <div className="scroll-x">
          <table className="mini">
            <thead>
              <tr>
                <th scope="col">Parcela</th>
                <th scope="col" className="num">Pagando em</th>
                <th scope="col" className="num">Cotação</th>
                <th scope="col" className="num">Taxa ao ano</th>
              </tr>
            </thead>
            <tbody>
              {debt.quotes.map((q) => {
                const i = debt.installments.find((x) => x.number === q.number)!;
                return (
                  <tr key={`${q.number}${q.payDate}`}>
                    <th scope="row">{q.number}</th>
                    <td className="num">{day(q.payDate)}</td>
                    <td className="num">{formatBRL(q.amount)}</td>
                    <td className="num">{comma(impliedRate(i.amount, q.amount, q.payDate, i.dueDate).times(100).toFixed(2))}%</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </details>
      )}
      {open.length > 0 && debt.installments.every((i) => i.dueDate.length === 10) && <QuoteForm debt={debt} open={open} on={on} onChange={onChange} />}
      <DeleteDebt debt={debt} onChange={onChange} />
      </Fold>
    </section>
  );
}

export function Debts({ view }: { view: View }) {
  const [loaded, setLoaded] = useState<{ debts: Debt[]; assets: AssetValue[]; rates: MonthRates[]; returns: AccountReturn[] } | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const year = Number(today().slice(0, 4));
    Promise.all([read<Debt[]>("/debts"), read<AssetValue[]>("/assets"), read<MonthRates[]>("/rates"), read<AccountReturn[]>(`/returns/${year - 1}`), read<AccountReturn[]>(`/returns/${year}`)]).then(
      ([debts, assets, rates, before, now]) => setLoaded({ debts, assets, rates, returns: [...before, ...now] }),
      () => setError(true),
    );
  }, []);
  const on = today();
  if (error) return <p role="alert">Não consegui ler as dívidas e os bens.</p>;
  if (!loaded) return null;
  const onChange = (debts: Debt[]) => setLoaded({ ...loaded, debts });
  const next = nextInstalment(loaded.debts, on);
  const total = loaded.debts.reduce((s, d) => s.plus(debtBalance(d, on).payoff), new Decimal(0));
  return (
    <>
      <div hidden={view !== "dividas"}>
      <div className="stats">
        <div className="stat">
          <div className="stat-label">Quanto devo</div>
          <div className="stat-value">{brl(total)}</div>
          <div className="stat-sub">{loaded.debts.length === 0 ? "Nenhuma dívida cadastrada" : `Para quitar tudo hoje, ${day(on)}`}</div>
        </div>
        {next && (
          <div className="stat">
            <div className="stat-label">{overdue(next.dueDate, on) ? "Parcela em atraso" : "Próxima parcela"}</div>
            <div className="stat-value">{brl(next.amount)}</div>
            <div className="stat-sub">{next.debt}, {day(next.dueDate)}</div>
          </div>
        )}
      </div>
      {loaded.debts.map((d) => <DebtCard key={d.id} debt={d} on={on} onChange={onChange} />)}
      <NewDebtForm on={on} onChange={onChange} />
      {loaded.debts.filter((d) => payoffRate(d) && debtBalance(d, on).open.length > 0).map((d) => (
        <Simulator key={d.id} debt={d} on={on} cdi={yearlyCdi(loaded.rates, on)} own={yearlyPortfolios(loaded.returns, loaded.rates, on)} />
      ))}
      </div>
      <div hidden={view !== "bens"}>
        <div className="stats">
          <div className="stat">
            <div className="stat-label">Meus bens</div>
            <div className="stat-value">{brl(assetTotal(loaded.assets, on))}</div>
            <div className="stat-sub">{loaded.assets.length === 0 ? "Nenhum bem cadastrado" : "Pelo último valor que você informou"}</div>
          </div>
        </div>
        <Assets values={loaded.assets} on={on} onChange={(assets) => setLoaded({ ...loaded, assets })} />
      </div>
    </>
  );
}
