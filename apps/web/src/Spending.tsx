import { useState } from "react";
import { Decimal } from "decimal.js";
import { type CategorySpending, MONTH_ABBR, type ProjectedMonth, type RecurringRule, type RepeatedCharge, type SpendingReview, type UnusualMonth } from "@finapp/core";
import { categoryById } from "./categoryList";
import { Fold } from "./Fold";
import { send, useSave } from "./api";
import { brl, formatBRL } from "./format";
import { SpreadForm } from "./SpreadForm";
import { leftOut, SPREAD_LABEL, type StoredSpread } from "./spreads";
import { SimilarServicesCheck } from "./SimilarServicesCheck";
import { formatDate } from "./transactionList";

export type Drop = { categoryId: string; amount: string };

const label = (month: string) => `${MONTH_ABBR[Number(month.slice(5)) - 1]}/${month.slice(0, 4)}`;
const categoryName = (id: string) => categoryById(id)?.name ?? id;
const ONE_OFFS = 10;
const CAUSES = 3; // compras mostradas em cada alerta

// O que não aceita corte (regra de cada categoria, em Ajustes) aparece com o custo, mas sem opção de marcar.
const isEssential = (id: string) => categoryById(id)?.cuttable === false;

// Só porcentagem de 0 a 100; vazio = sem corte; null = não dá para entender.
export function cutPercent(text: string): string | null {
  const v = text.trim().replace(",", ".");
  if (v === "") return "0";
  return /^\d{1,3}(\.\d{1,2})?$/.test(v) && new Decimal(v).lte(100) ? v : null;
}

// Categorias em que a projeção e a média recente discordam em mais de 25% e de R$ 50 por mês.
export function baseMismatches(spending: readonly CategorySpending[], month: ProjectedMonth) {
  return spending
    .map((s) => ({ ...s, projected: month.amounts[s.categoryId] ?? "0" }))
    .filter((s) => {
      const gap = new Decimal(s.projected).minus(s.mean).abs();
      return gap.gt(50) && gap.gt(Decimal.max(s.mean, s.projected).times("0.25"));
    })
    .sort((a, b) => new Decimal(b.mean).minus(b.projected).abs().comparedTo(new Decimal(a.mean).minus(a.projected).abs()));
}

// Assinaturas ainda ativas que subiram de preço há pouco.
export const priceRises = (review: SpendingReview) => review.subscriptions.flatMap(({ name, stopped, rise }) => (rise === null || stopped ? [] : [{ name, rise }]));

export function Spending({ review, unusual, repeated, spending, months, spreads, onSpread, rules, base, saved, until, onChange }: {
  review: SpendingReview;
  unusual: UnusualMonth[];
  repeated: RepeatedCharge[];
  spending: CategorySpending[];
  months: string[]; // meses fechados usados nas médias
  spreads: StoredSpread[];
  onSpread: () => Promise<void>; // relê depois de diluir
  rules: RecurringRule[];
  base: ProjectedMonth; // mês típico da projeção
  saved: string; // quanto os itens marcados mudam a sobra
  until: string;
  onChange: (drops: Drop[]) => void;
}) {
  const [marked, setMarked] = useState<number[]>([]);
  const [cuts, setCuts] = useState<Record<string, string>>({});
  const [spreading, setSpreading] = useState<number | null>(null); // compra com a escolha aberta
  const spread = useSave();
  const applySpread = (txnId: number, kind: "yearly" | "once" | null) => void spread.save(async () => {
    await send("/spreads", { txnId, kind });
    await onSpread();
    setSpreading(null);
  });
  const variable = [...new Set(rules.filter((r) => r.variable).map((r) => r.categoryId))]
    .map((id) => ({
      id,
      expected: rules.filter((r) => r.variable && r.categoryId === id && r.from <= base.month && r.to >= base.month).reduce((s, r) => s.plus(r.amount), new Decimal(0)),
      recent: spending.find((s) => s.categoryId === id),
    }))
    .filter((v) => v.expected.gt(0))
    .sort((a, b) => b.expected.comparedTo(a.expected));

  function change(nextMarked: number[], nextCuts: Record<string, string>) {
    setMarked(nextMarked);
    setCuts(nextCuts);
    onChange([
      ...nextMarked.map((i) => ({ categoryId: review.subscriptions[i]!.categoryId, amount: review.subscriptions[i]!.amount })),
      ...variable.flatMap((v) => {
        const p = cutPercent(nextCuts[v.id] ?? "");
        return p === null || p === "0" ? [] : [{ categoryId: v.id, amount: v.expected.times(p).div(100).toFixed(2) }];
      }),
    ]);
  }

  const invalid = Object.values(cuts).some((t) => cutPercent(t) === null);
  const mismatches = baseMismatches(spending, base);
  const rises = priceRises(review);
  const active = marked.length > 0 || Object.values(cuts).some((t) => !["0", null].includes(cutPercent(t)));
  return (
    <section className="card">
      <h2>Onde dá para cortar</h2>
      <p className="card-sub">
        O app vê a cobrança, não o uso: quem decide é você. Marque um item ou digite uma redução para ver o efeito na sobra, aqui e na Projeção. Nada aqui é gravado.
      </p>
      <p aria-live="polite">
        {active ? <>Com o que você marcou, a sobra até {label(until)} aumenta <strong>{brl(saved)}</strong>.</> : "Nada marcado ainda."}
      </p>

      {rises.length > 0 && (
        <Fold title="Assinaturas que subiram de preço" hint={`${rises.length} nos últimos 60 dias`}>
          <div className="scroll-x">
            <table className="mini">
              <thead><tr><th scope="col">Serviço</th><th scope="col">Desde</th><th scope="col" className="num">Antes</th><th scope="col" className="num">Agora</th><th scope="col" className="num">A mais por ano</th></tr></thead>
              <tbody>
                {rises.map(({ name, rise }, i) => (
                  <tr key={i}>
                    <th scope="row">{name}</th>
                    <td>{formatDate(rise.date)}</td>
                    <td className="num">{formatBRL(rise.before)}</td>
                    <td className="num">{formatBRL(rise.after)}</td>
                    <td className="num">{formatBRL(new Decimal(rise.after).minus(rise.before).times(12).toFixed(2))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="card-sub">A cobrança vinha igual e ficou mais cara. Valores sem IOF. O que muda todo mês, como serviço cobrado em dólar, não entra.</p>
        </Fold>
      )}

      {repeated.length > 0 && (
        <Fold title="Possíveis cobranças em dobro" hint={`${repeated.length} para conferir`}>
          <div className="scroll-x">
            <table className="mini">
              <thead><tr><th scope="col">Compra</th><th scope="col">Datas</th><th scope="col" className="num">Valor de cada uma</th></tr></thead>
              <tbody>
                {repeated.map((r, i) => <tr key={i}><th scope="row">{r.name}</th><td>{r.dates.map(formatDate).join(", ")}</td><td className="num">{formatBRL(r.amount)}</td></tr>)}
              </tbody>
            </table>
          </div>
          <p className="card-sub">Mesmo lugar e mesmo valor, com até três dias entre uma e outra. Pode ter sido de propósito: confira na fatura.</p>
        </Fold>
      )}

      {unusual.length > 0 && (
        <Fold title="Meses fora do normal" hint={`${unusual.length} ${unusual.length === 1 ? "categoria" : "categorias"}`}>
          <div className="scroll-x">
            <table className="mini">
              <thead><tr><th scope="col">Categoria</th><th scope="col">Mês</th><th scope="col" className="num">Gasto</th><th scope="col" className="num">Normal</th><th scope="col">Maiores compras do mês</th></tr></thead>
              <tbody>
                {unusual.map((u) => (
                  <tr key={u.categoryId}>
                    <th scope="row">{categoryName(u.categoryId)}</th>
                    <td>{label(u.month)}</td>
                    <td className="num">{formatBRL(u.total)}</td>
                    <td className="num">{formatBRL(u.usual)}</td>
                    <td className="roomy">
                      {u.purchases.slice(0, CAUSES).map((p, i) => <div key={i}>{formatDate(p.date)} · {p.name} · {formatBRL(p.amount)}</div>)}
                      {new Decimal(u.unlisted).gt(0) && <div>Pago fora do cartão ou sem detalhe: {formatBRL(u.unlisted)}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="card-sub">
            O gasto foi pelo menos o dobro do normal e R$ 100 a mais. Normal é o valor do meio dos outros meses, entre {label(months[0]!)} e {label(months.at(-1)!)}.
            O mês é o do pagamento da fatura; a data é a da compra. Só o mês que mais fugiu aparece em cada categoria. {months.length > 0 && leftOut(spreads, months[0]!, months.at(-1)!)}
          </p>
        </Fold>
      )}

      <Fold title="Cobranças que se repetem todo mês" hint={review.subscriptions.length === 0 ? "nenhuma" : `${review.subscriptions.length}`}>
      {review.subscriptions.length === 0 ? (
        <p className="card-sub">Nenhuma encontrada. São precisos três meses seguidos de compras lançadas.</p>
      ) : (
        <div className="scroll-x">
          <table className="mini">
            <thead><tr><th scope="col">Serviço</th><th scope="col" className="num">Por mês</th><th scope="col" className="num">Por ano</th><th scope="col" className="num">Última cobrança</th></tr></thead>
            <tbody>
              {review.subscriptions.map((s, i) => (
                <tr key={i}>
                  <th scope="row">
                    {isEssential(s.categoryId) ? s.name : (
                      <label>
                        <input
                          type="checkbox"
                          checked={marked.includes(i)}
                          onChange={(e) => change(e.target.checked ? [...marked, i] : marked.filter((x) => x !== i), cuts)}
                        />{" "}
                        {s.name}
                      </label>
                    )}
                  </th>
                  <td className="num">{formatBRL(s.amount)}</td>
                  <td className="num">{formatBRL(s.yearly)}</td>
                  <td className="num">{formatDate(s.last)}{s.stopped && " (talvez encerrada)"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="card-sub">
        Mesmo estabelecimento em três meses seguidos ou mais, com até 10% de variação. O valor é o da última cobrança, com IOF. Assinatura anual não aparece
        aqui: uma cobrança só não prova que se repete.
      </p>
      </Fold>

      <SimilarServicesCheck />

      {variable.length > 0 && (
        <Fold title="Gastos que variam" hint={`${variable.length} ${variable.length === 1 ? "categoria" : "categorias"}`}>
          <div className="scroll-x">
            <table className="mini">
              <thead>
                <tr>
                  <th scope="col">Categoria</th><th scope="col" className="num">Na projeção, por mês</th><th scope="col" className="num">Menor mês</th>
                  <th scope="col" className="num">Maior mês</th><th scope="col" className="num">Reduzir (%)</th>
                </tr>
              </thead>
              <tbody>
                {variable.map((v) => (
                  <tr key={v.id}>
                    <th scope="row">{categoryName(v.id)}</th>
                    <td className="num">{formatBRL(v.expected)}</td>
                    <td className="num">{v.recent ? formatBRL(v.recent.low) : "—"}</td>
                    <td className="num">{v.recent ? formatBRL(v.recent.high) : "—"}</td>
                    <td className="num">
                      <input aria-label={`Reduzir ${categoryName(v.id)} em %`} inputMode="decimal" size={4} value={cuts[v.id] ?? ""} onChange={(e) => change(marked, { ...cuts, [v.id]: e.target.value })} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {invalid && <p role="alert">Use uma redução de 0 a 100, como 10 ou 12,5.</p>}
          {months.length > 0 && <p className="card-sub">Menor e maior: {label(months[0]!)} a {label(months.at(-1)!)}, os meses fechados com compras lançadas uma a uma. Valores a preços de hoje.</p>}
        </Fold>
      )}

      {mismatches.length > 0 && (
        <Fold title="Projeção diferente da média recente" hint={`${mismatches.length} ${mismatches.length === 1 ? "categoria" : "categorias"}`}>
          <p className="card-sub">Pode estar certo: gasto anual, compra única e viagem deixam a média diferente de propósito.</p>
          <div className="scroll-x">
            <table className="mini">
              <thead><tr><th scope="col">Categoria</th><th scope="col" className="num">Média recente</th><th scope="col" className="num">Na projeção ({label(base.month)})</th></tr></thead>
              <tbody>
                {mismatches.map((m) => <tr key={m.categoryId}><th scope="row">{categoryName(m.categoryId)}</th><td className="num">{formatBRL(m.mean)}</td><td className="num">{formatBRL(m.projected)}</td></tr>)}
              </tbody>
            </table>
          </div>
        </Fold>
      )}
      {review.instalments.length > 0 && (
        <Fold title="Parcelas em aberto" hint={`${review.instalments.length}`}>
          <div className="scroll-x">
            <table className="mini">
              <thead><tr><th scope="col">Compra</th><th scope="col" className="num">Parcela</th><th scope="col" className="num">Última vista</th><th scope="col" className="num">Acaba em</th></tr></thead>
              <tbody>
                {review.instalments.map((p, i) => <tr key={i}><th scope="row">{p.name}</th><td className="num">{formatBRL(p.amount)}</td><td className="num">{p.n}/{p.of}</td><td className="num">{label(p.end)}</td></tr>)}
              </tbody>
            </table>
          </div>
        </Fold>
      )}
      {review.oneOffs.length > 0 && (
        <Fold title="Maiores compras avulsas" hint={`${Math.min(ONE_OFFS, review.oneOffs.length)}`}>
          <p className="card-sub">Não se repetiram todo mês nos dados. Podem ser anuais: a que volta todo ano pode contar em 12 partes nas médias.</p>
          <div className="scroll-x">
            <table className="mini">
              <thead><tr><th scope="col">Compra</th><th scope="col">Categoria</th><th scope="col" className="num">Data</th><th scope="col" className="num">Valor</th><th scope="col">Nas médias</th></tr></thead>
              <tbody>
                {review.oneOffs.slice(0, ONE_OFFS).map((o, i) => {
                  const kind = spreads.find((s) => s.txnId !== null && s.txnId === o.id)?.kind ?? null;
                  return (
                    <tr key={i}>
                      <th scope="row">{o.name}</th><td>{categoryName(o.categoryId)}</td><td className="num">{formatDate(o.date)}</td><td className="num">{formatBRL(o.amount)}</td>
                      <td className="roomy">
                        {o.id !== undefined && <button className="link" disabled={spread.busy} aria-expanded={spreading === o.id} aria-label={kind ? `${o.name}: ${SPREAD_LABEL[kind]}. Mudar` : `Diluir ${o.name}`} onClick={() => setSpreading(spreading === o.id ? null : o.id!)}>{kind ? SPREAD_LABEL[kind] : "diluir"}</button>}
                        {o.id !== undefined && spreading === o.id && <SpreadForm what={o.name} amount={o.amount} current={kind} busy={spread.busy} onApply={(k) => applySpread(o.id!, k)} onClose={() => setSpreading(null)} />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {spread.error && <p role="alert">{spread.error}</p>}
        </Fold>
      )}
    </section>
  );
}
