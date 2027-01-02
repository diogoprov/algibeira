import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { type Address, fromHash, toHash } from "./address";
import { BackupNotice } from "./BackupNotice";
import { hasFailedCards, LoadError, useOffline } from "./connection";
import { Debts } from "./Debts";
import { addMonths, MONTH_ABBR, projectionYears, today } from "@finapp/core";
import { Categories } from "./Categories";
import { CellEditor } from "./CellEditor";
import { formatBRL, list } from "./format";
import { buildGrid } from "./grid";
import { Empty } from "./Empty";
import { type Goto, Home } from "./Home";
import { Icon } from "./icons";
import { Import } from "./Import";
import { Investments } from "./Investments";
import { groupOf, OLD_VIEWS, SCREENS, titleOf, type View, VIEWS } from "./menu";
import { MonthSelect } from "./MonthSelect";
import { Plan } from "./Plan";
import { Report } from "./Report";
import { ProtectionCard } from "./ProtectionCard";
import { RetirementCard } from "./RetirementCard";
import { Statements } from "./Statements";
import { Tags } from "./Tags";
import { defaultMonth, monthSummaries } from "./summary";
import { ThemeCard } from "./theme";
import { Transactions } from "./Transactions";
import { tellWindow, unsavedCards } from "./Unsaved";
import { loadYear, type YearData } from "./yearData";

const MONTHS = MONTH_ABBR;
const THIS_YEAR = Number(today().slice(0, 4));
const LAST_YEAR = projectionYears(today().slice(0, 7))[1];

const HOME: Address<View> = { view: "inicio", year: THIS_YEAR, month: null };
const here = () => fromHash(location.hash, VIEWS, HOME, LAST_YEAR, OLD_VIEWS);
// Telas que só abrem com os dados do ano. As de um ano só também têm os botões para trocá-lo.
const BY_YEAR: View[] = ["planilha", "carteira", "rentabilidade", "ano", "mes", "ir"];
const NEEDS_DATA: View[] = [...BY_YEAR, "inicio", "liquidez", "fundos", "acoes", "aposentadoria", "objetivos", "ciclo", "riscos"];

tellWindow(); // ao recarregar, a janela esquece os nomes da página anterior
window.addEventListener("beforeunload", (e) => {
  if (unsavedCards().length > 0) e.preventDefault();
});

export function App() {
  const [initial] = useState(here);
  const [view, setView] = useState(initial.view);
  const [target, setTarget] = useState<Goto | null>(null); // de onde o Início mandou: a fila de revisão
  const [menuOpen, setMenuOpen] = useState(false); // só em janela estreita
  const [openGroup, setOpenGroup] = useState<string | null>(groupOf(initial.view));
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

  // Cada tela é um passo no histórico, para o Voltar funcionar; trocar o ano ou o mês só corrige o endereço.
  const recorded = useRef(view); // a tela que já está no histórico
  useEffect(() => {
    const url = toHash({ view, year, month: picked }, HOME) || location.pathname;
    if (recorded.current === view) history.replaceState(null, "", url);
    else history.pushState(null, "", url);
    recorded.current = view;
  }, [view, year, picked]);
  const title = useRef<HTMLHeadingElement>(null);
  const focused = useRef(initial.view); // a última tela que recebeu o foco
  useEffect(() => {
    document.title = `${titleOf(view)} · No Fim das Contas`;
    if (focused.current !== view) title.current?.focus({ preventScroll: true }); // na troca de tela, o teclado segue do título, não do menu
    focused.current = view;
  }, [view]);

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
      () => active && setError("Não consegui ler os dados do ano."),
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

  const byYear = BY_YEAR.includes(view);
  const group = groupOf(view);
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
  // Telas do mesmo grupo ficam montadas juntas: passar de uma para outra não perde nada.
  const go = (next: View, to: Goto | null = null) => (groupOf(next) === group ? show(next, to) : leave(() => show(next, to)));
  const show = (next: View, to: Goto | null) => {
    setView(next);
    setTarget(to);
    setOpenGroup(groupOf(next));
    setMenuOpen(false);
    window.scrollTo(0, 0);
  };
  const follow = (to: Goto) => (to === "revisar" ? go("lancamentos", to) : go(to));
  // Voltar e Avançar. O navegador já trocou o endereço: para perguntar antes, o da tela aberta volta ao histórico.
  const sure = useRef(false);
  useEffect(() => {
    const onPop = () => {
      const to = here();
      const cards = groupOf(to.view) === group && to.year === year ? [] : unsavedCards();
      if (cards.length > 0 && !sure.current) {
        history.pushState(null, "", toHash({ view, year, month: picked }, HOME) || location.pathname);
        return setLeaving({ cards, action: () => { sure.current = true; history.back(); } });
      }
      sure.current = false;
      recorded.current = to.view;
      setLeaving(null);
      setYear(to.year);
      setPicked(to.month);
      if (to.view !== view) show(to.view, null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  });
  // O servidor parou: um aviso só. Quando volta, os dados são relidos, e o que não abriu é montado de novo,
  // a não ser que isso apague algo ainda não gravado.
  const offline = useOffline();
  const [attempt, setAttempt] = useState(0);
  const wasOffline = useRef(false);
  useEffect(() => {
    if (wasOffline.current && !offline) {
      if (hasFailedCards() && unsavedCards().length === 0) setAttempt((n) => n + 1);
      if (error) onChanged();
      else refresh(); // sem passar por "sem dados", que desmontaria a tela
    }
    wasOffline.current = offline;
  }, [offline, error, onChanged, refresh]);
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
      <a className="skip" href="#conteudo" onClick={(e) => { e.preventDefault(); title.current?.focus(); }}>Pular para o conteúdo</a>
      <aside className="sidebar">
        <div className="brand">
          No Fim das Contas
          <button className="menu-button" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>Menu</button>
        </div>
        <nav aria-label="Tela" className={menuOpen ? "menu is-open" : "menu"}>
          {SCREENS.map(({ group: name, icon, screens }) => (
            <div key={name}>
              <button className={name === group ? "menu-group is-current" : "menu-group"} aria-expanded={name === openGroup} onClick={() => setOpenGroup(name === openGroup ? null : name)}>
                <Icon name={icon} /> {name}
              </button>
              <div hidden={name !== openGroup}>
                {screens.map(([v, label]) => (
                  <button key={v} aria-current={v === view ? "page" : undefined} onClick={() => go(v)}>{label}</button>
                ))}
              </div>
            </div>
          ))}
        </nav>
      </aside>
      {leaving && (
        <div className="leaving" role="alertdialog" aria-label="Mudanças não gravadas" aria-describedby="leaving-text" onKeyDown={(e) => e.key === "Escape" && setLeaving(null)}>
          <p id="leaving-text"><strong>Há mudanças não gravadas</strong> em {list(leaving.cards)}. Se você sair, elas se perdem.</p>
          <div className="actions">
            <button autoFocus className="primary" onClick={() => setLeaving(null)}>Continuar aqui</button>
            <button onClick={() => { setLeaving(null); leaving.action(); }}>Sair sem gravar</button>
          </div>
        </div>
      )}
      <main className={view === "planilha" ? "wide" : undefined}>
      <header>
        <h1 ref={title} tabIndex={-1}>{titleOf(view)}</h1>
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
      {offline && (
        <div className="card notice" role="alert">
          <span><strong>O servidor local não respondeu.</strong> O que está na tela pode estar desatualizado, e nada pode ser gravado.</span>
          <button onClick={refresh}>Tentar de novo</button>
        </div>
      )}
      <Fragment key={attempt}>
      {view === "importar" && (
        <Import onImported={onChanged} />
      )}
      {ready && (view === "contas" || view === "categorias") && <Categories view={view} onChanged={onChanged} />}
      {view === "aparencia" && <ThemeCard />}
      {ready && view === "lancamentos" && <Transactions key={String(target)} onChanged={onChanged} review={target === "revisar"} onGo={follow} />}
      {group === "Patrimônio" && <Debts view={view} />}
      {ready && group === "Planejar" && <Plan view={view} onChanged={onChanged} onGo={follow} />}
      {ready && view === "extratos" && <Statements onChanged={onChanged} onGo={follow} />}
      {(NEEDS_DATA.includes(view) || !ready) && error && <LoadError>{error}</LoadError>}
      {view === "inicio" && <BackupNotice />}
      {view === "inicio" && data && <Home year={year} month={month} data={data.expected} onMonth={setPicked} onGo={follow} firstUse={year === THIS_YEAR && firstYear === THIS_YEAR} />}
      {group === "Investimentos" && data && <Investments view={view} year={year} data={data.expected} onRates={refresh} onGo={follow} />}
      {group === "Vida" && data && <RetirementCard view={view} version={data} onGo={follow} />}
      {group === "Vida" && data && <ProtectionCard shown={view === "riscos"} version={data} onGo={follow} />}
      {ready && view === "marcadores" && <Tags onGo={follow} />}
      {group === "Relatórios" && view !== "marcadores" && data && <Report view={view} data={data.grid} expected={data.expected} month={month} onMonth={setPicked} onGo={follow} />}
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
                          spreads={data!.grid.spreads ?? []} onSpread={refresh}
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
      </Fragment>
      </main>
    </div>
  );
}
