import { Fragment, useCallback, useEffect, useState } from "react";
import { type Address, fromHash, toHash } from "./address";
import { BackupNotice } from "./BackupNotice";
import { Debts } from "./Debts";
import { addMonths, formatBRL, MONTH_ABBR, projectionYears, today } from "@finapp/core";
import { Categories } from "./Categories";
import { CellEditor } from "./CellEditor";
import { buildGrid } from "./grid";
import { Empty } from "./Empty";
import { type Goto, Home } from "./Home";
import { Icon, type IconName } from "./icons";
import { Import } from "./Import";
import { Investments } from "./Investments";
import { MonthSelect } from "./MonthSelect";
import { Plan } from "./Plan";
import { Report } from "./Report";
import { Statements } from "./Statements";
import { defaultMonth, monthSummaries } from "./summary";
import { ThemeChoice } from "./theme";
import { Transactions } from "./Transactions";
import { unsavedCards } from "./Unsaved";
import { loadYear, type YearData } from "./yearData";

const MONTHS = MONTH_ABBR;
const THIS_YEAR = Number(today().slice(0, 4));
const LAST_YEAR = projectionYears(today().slice(0, 7))[1];

// O menu, em grupos: o que se usa sempre primeiro.
const MENU: [string, [IconName, string][]][] = [
  ["Dia a dia", [["inicio", "Início"], ["lancamentos", "Lançamentos"], ["planilha", "Planilha"]]],
  ["Futuro", [["planejar", "Planejar"], ["investimentos", "Investimentos"], ["dividas", "Dívidas e bens"]]],
  ["Fechamento", [["relatorio", "Relatório"], ["extratos", "Extratos"], ["importar", "Importar"], ["ajustes", "Ajustes"]]],
];
const TITLE = Object.fromEntries(MENU.flatMap(([, items]) => items)) as Record<IconName, string>;

const HOME: Address<IconName> = { view: "inicio", year: THIS_YEAR, month: null };

export function App() {
  const [initial] = useState(() => fromHash(location.hash, Object.keys(TITLE) as IconName[], HOME, LAST_YEAR));
  const [view, setView] = useState(initial.view);
  const [target, setTarget] = useState<Goto | null>(null); // de onde o Início mandou: a fila de revisão ou as metas
  const [menuOpen, setMenuOpen] = useState(false); // só em janela estreita
  const [reload, setReload] = useState(0); // muda depois de gravar algo: recarrega os dados
  const onChanged = useCallback(() => setReload((n) => n + 1), []);
  const [year, setYear] = useState(initial.year);
  const [picked, setPicked] = useState(initial.month); // mês escolhido; null = o padrão do ano
  const [data, setData] = useState<YearData | null>(null);
  const [firstYear, setFirstYear] = useState(THIS_YEAR);
  const [editing, setEditing] = useState<{ year: number; categoryId: string; month: number } | null>(null); // célula aberta na Planilha
  const [ready, setReady] = useState(false); // as outras telas precisam da lista de categorias
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<{ cards: string[]; action: () => void } | null>(null); // troca de tela à espera de resposta

  useEffect(() => history.replaceState(null, "", toHash({ view, year, month: picked }, HOME) || location.pathname), [view, year, picked]);

  useEffect(() => {
    let active = true; // resposta de um ano já trocado não pode aparecer sob o botão do outro
    setData(null);
    setError(null);
    loadYear(year).then(
      (next) => {
        setReady(true);
        setFirstYear(next.firstYear);
        if (active) setData(next);
      },
      () => active && setError("Não consegui falar com o servidor local. Ele está rodando?"),
    );
    return () => {
      active = false;
    };
  }, [year, reload]);

  // Ao voltar para a aba, relê os dados: a importação pode ter sido feita em outra janela.
  // Sem mudança, mantém o objeto atual; falha aqui não derruba o que já está na tela.
  // As taxas do Banco Central, atualizadas em Investimentos, também passam por aqui.
  const refresh = useCallback(() => {
    loadYear(year)
      .then((next) => setData((now) => (now?.grid.year === year && JSON.stringify(now) !== JSON.stringify(next) ? next : now)))
      .catch(() => undefined);
  }, [year]);
  useEffect(() => {
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);

  const byYear = view === "planilha" || view === "relatorio" || view === "investimentos"; // telas de um ano só
  const month = picked ?? (data ? defaultMonth(monthSummaries(data.expected)) : null) ?? 1;
  const period = `${year}-${String(month).padStart(2, "0")}`;
  const [first, last] = [`${firstYear}-01`, `${LAST_YEAR}-12`];
  const goMonth = (m: string) => {
    setYear(Number(m.slice(0, 4)));
    setPicked(Number(m.slice(5)));
  };
  // Pergunta antes de uma troca que perderia o que ainda não foi gravado.
  const leave = (action: () => void) => {
    const cards = unsavedCards();
    if (cards.length > 0) setLeaving({ cards, action });
    else action();
  };
  const go = (next: IconName, to: Goto | null = null) => (next === view ? show(next, to) : leave(() => show(next, to)));
  const show = (next: IconName, to: Goto | null) => {
    setView(next);
    setTarget(to);
    setMenuOpen(false);
    window.scrollTo(0, 0);
  };
  const follow = (to: Goto) => go(to === "revisar" ? "lancamentos" : to === "metas" ? "planejar" : to, to);
  const years = Array.from({ length: LAST_YEAR - firstYear + 1 }, (_, i) => firstYear + i);
  const sections = data ? buildGrid(data.grid) : [];
  const cellId = (categoryId: string, m: number) => `${categoryId}|${m}`;
  // Fecha a edição e devolve o foco à célula, para seguir pelo teclado.
  const closeCell = () => {
    if (editing) document.getElementById(cellId(editing.categoryId, editing.month))?.focus();
    setEditing(null);
  };

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          No Fim das Contas
          <button className="menu-button" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>Menu</button>
        </div>
        <nav aria-label="Tela" className={menuOpen ? "menu is-open" : "menu"}>
          {MENU.map(([group, items]) => (
            <div key={group}>
              <div className="menu-group">{group}</div>
              {items.map(([v, label]) => (
                <button key={v} aria-current={v === view ? "page" : undefined} onClick={() => go(v)}>
                  <Icon name={v} /> {label}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <ThemeChoice />
      </aside>
      {leaving && (
        <div className="leaving" role="alertdialog" aria-label="Mudanças não gravadas" aria-describedby="leaving-text" onKeyDown={(e) => e.key === "Escape" && setLeaving(null)}>
          <p id="leaving-text"><strong>Há mudanças não gravadas</strong> em {new Intl.ListFormat("pt-BR").format(leaving.cards)}. Se você sair, elas se perdem.</p>
          <div className="actions">
            <button autoFocus className="primary" onClick={() => setLeaving(null)}>Continuar aqui</button>
            <button onClick={() => { setLeaving(null); leaving.action(); }}>Sair sem gravar</button>
          </div>
        </div>
      )}
      <main className={view === "planilha" ? "wide" : undefined}>
      <header>
        <h1>{TITLE[view]}</h1>
        {view === "inicio" && (data || picked !== null) && (
          <div className="period">
            <button aria-label="Mês anterior" disabled={period <= first} onClick={() => goMonth(addMonths(period, -1))}>‹</button>
            <MonthSelect from={first} to={last} value={period} onChange={goMonth} />
            <button aria-label="Próximo mês" disabled={period >= last} onClick={() => goMonth(addMonths(period, 1))}>›</button>
          </div>
        )}
        <nav aria-label="Ano" hidden={!byYear}>
          {years.map((y) => (
            <button key={y} aria-pressed={y === year} onClick={() => y !== year && leave(() => { setYear(y); setPicked(null); })}>
              {y}
            </button>
          ))}
        </nav>
      </header>
      {view === "importar" && (
        <Import onImported={onChanged} />
      )}
      {ready && view === "ajustes" && <Categories onChanged={onChanged} />}
      {ready && view === "lancamentos" && <Transactions key={String(target)} onChanged={onChanged} review={target === "revisar"} onGo={follow} />}
      {view === "dividas" && <Debts />}
      {ready && view === "planejar" && <Plan onChanged={onChanged} toGoals={target === "metas"} />}
      {ready && view === "extratos" && <Statements onChanged={onChanged} onGo={follow} />}
      {(byYear || view === "inicio" || !ready) && error && <p role="alert">{error}</p>}
      {view === "inicio" && <BackupNotice />}
      {view === "inicio" && data && <Home year={year} month={month} data={data.expected} onMonth={setPicked} onGo={follow} firstUse={year === THIS_YEAR && firstYear === THIS_YEAR} />}
      {view === "investimentos" && data && <Investments year={year} data={data.expected} onRates={refresh} onGo={follow} />}
      {view === "relatorio" && data && <Report data={data.grid} expected={data.expected} month={month} onMonth={setPicked} onGo={follow} />}
      {view === "planilha" && data && sections.length === 0 && (
        <Empty title={`Nada em ${year} ainda`} actions={[["Importar", () => go("importar")]]}>
          A Planilha mostra cada categoria, mês a mês. Ela se preenche com as faturas e os extratos que você importar.
        </Empty>
      )}
      {view === "planilha" && sections.length > 0 && (
        <div className="scroll">
          <table className="year-grid">
            <thead>
              <tr>
                <th scope="col">Categoria</th>
                {MONTHS.map((m) => (
                  <th key={m} scope="col" className="num">
                    {m}
                  </th>
                ))}
              </tr>
            </thead>
            {sections.map((s) => (
              <tbody key={s.kind}>
                <tr className="section">
                  <th colSpan={13} scope="colgroup">
                    <span>{s.label}</span>
                  </th>
                </tr>
                {s.rows.map((r) => (
                  <Fragment key={r.category.id}>
                  <tr>
                    <th scope="row">
                      <span className="group">{r.category.group} › </span>
                      {r.category.name}
                    </th>
                    {r.values.map((v, i) => (
                      <td
                        key={i}
                        className={
                          v === null
                            ? "num empty"
                            : r.projected[i]
                              ? "num projected"
                              : "num"
                        }
                        title={r.projected[i] ? "Projetado" : undefined}
                      >
                        <button
                          id={cellId(r.category.id, i + 1)}
                          aria-label={`${r.category.name}, ${MONTHS[i]}: ${v === null ? "vazio" : formatBRL(v)}. Editar`}
                          onClick={() => setEditing({ year, categoryId: r.category.id, month: i + 1 })}
                        >
                          {v === null ? "—" : formatBRL(v)}
                        </button>
                      </td>
                    ))}
                  </tr>
                  {editing?.year === year && editing.categoryId === r.category.id && (
                    <tr>
                      <td colSpan={13}>
                        <CellEditor
                          key={cellId(editing.categoryId, editing.month)}
                          category={r.category} year={year} month={editing.month}
                          cell={data!.grid.cells.find((c) => c.categoryId === editing.categoryId && c.month === editing.month)}
                          onSaved={() => { closeCell(); refresh(); }}
                          onClose={closeCell}
                        />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                ))}
                <tr className="total">
                  <th scope="row">Total</th>
                  {s.totals.map((v, i) => (
                    <td key={i} className="num">
                      {v === null ? "—" : formatBRL(v)}
                    </td>
                  ))}
                </tr>
              </tbody>
            ))}
          </table>
        </div>
      )}
      {view === "planilha" && (
        <footer>
          Clique num valor para editar. — célula vazia (sem dado), diferente de 0,00.{" "}
          <span className="projected">Itálico</span> = projetado (plano), ainda
          não realizado. Valores em R$.
        </footer>
      )}
      </main>
    </div>
  );
}
