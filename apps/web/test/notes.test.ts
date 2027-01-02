// @vitest-environment jsdom
import { existsSync, readdirSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { configure, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { money } from "@finapp/core";
import { importInvoice, loadNotes, setNoteText } from "@finapp/store";
import { putTransactions } from "../../../packages/store/test/helpers.js";
import { unsavedCards } from "../src/Unsaved";
import { card, click, E, open, opened, shows, start, stop, WAIT } from "./demo";

// Nota e anexo pela tela, com o servidor de verdade. ⚠️ DADOS FICTÍCIOS.

configure({ defaultHidden: true });
let db: DatabaseSync;
let attachments: string;
beforeEach(async () => void ({ db, attachments } = await start()));
afterEach(stop);

const until = (check: () => void) => waitFor(check, WAIT);
const button = (name: string | RegExp) => screen.findByRole("button", { name }, WAIT);
const write = (value: string) => fireEvent.change(screen.getByLabelText("Nota"), { target: { value } });
const pdf = (name: string, text = "%PDF-1.4 teste") => new File([text], name);
const attach = (...files: File[]) => fireEvent.change(screen.getByLabelText(/^Anexar/), { target: { files } });
const fridge = (n: number) => ({
  account: "Cartão Exemplo", date: `2026-1${n - 1}-03`, cashDate: `2026-1${n}-10`, amount: money("300.00", "BRL"), description: `Geladeira Teste 0${n}/02`, categoryId: E("Supermercado"), installment: { n, of: 2 },
});

describe("Lançamentos", () => {
  it("fechar a nota ou filtrar não perde o texto, e sair da tela pergunta", async () => {
    putTransactions(db, [fridge(1)]);
    await open("#lancamentos/2026");
    fireEvent.click(await button("Anotar Geladeira Teste 01/02"));
    write("ainda escrevendo");
    fireEvent.click(await button("Nota não gravada de Geladeira Teste 01/02"));
    expect(screen.queryByLabelText("Nota")).toBeNull();
    fireEvent.change(screen.getByLabelText("Buscar"), { target: { value: "geladeira" } });
    fireEvent.click(await button("Nota não gravada de Geladeira Teste 01/02"));
    expect((screen.getByLabelText("Nota") as HTMLTextAreaElement).value).toBe("ainda escrevendo");
    expect(unsavedCards()).toEqual(["Notas"]);
    click("Descartar mudanças");
    await button("Anotar Geladeira Teste 01/02");
    expect(unsavedCards()).toEqual([]);
  });

  it("sem conseguir ler as notas, avisa e não deixa anotar", async () => {
    db.exec("ALTER TABLE note RENAME TO note_fora");
    await open("#lancamentos/2026");
    await shows("Não consegui ler as notas.");
    expect(screen.queryByRole("button", { name: /^Anotar/ })).toBeNull();
  });

  it("anota uma parcela, mostra nas duas, acha pela busca e desfaz", async () => {
    putTransactions(db, [fridge(1), fridge(2)]);
    await open("#lancamentos/2026");
    fireEvent.click(await button("Anotar Geladeira Teste 01/02"));
    await shows("Vale para todas as parcelas desta compra.");
    write("garantia até março");
    await shows("Há mudanças ainda não gravadas.");
    click("Gravar nota");
    await button("Nota de Geladeira Teste 01/02: garantia até março");
    await button("Nota de Geladeira Teste 02/02: garantia até março");
    fireEvent.change(screen.getByLabelText("Buscar"), { target: { value: "marco" } });
    await shows("2 lançamentos · R$ 600,00");
    click("Desfazer");
    await until(() => expect(loadNotes(db)).toEqual([]));
  });

  it("anexa dois arquivos, filtra, abre e remove só depois de confirmar", async () => {
    putTransactions(db, [fridge(1)]);
    await open("#lancamentos/2026");
    fireEvent.click(await button("Anotar Geladeira Teste 01/02"));
    write("ainda não gravei");
    attach(pdf("nota.pdf"), pdf("recibo.pdf", "%PDF-1.4 outro"));
    await button("Abrir recibo.pdf");
    expect((screen.getByLabelText("Nota") as HTMLTextAreaElement).value).toBe("ainda não gravei");
    click("Descartar mudanças");
    fireEvent.click(screen.getByLabelText("Com anexo"));
    await shows("1 lançamento · R$ 300,00");
    fireEvent.click(await button("Nota de Geladeira Teste 01/02: 2 anexos")); // o filtro remonta a lista
    fireEvent.click(await button("Abrir nota.pdf"));
    await until(() => expect(opened).toEqual([expect.stringMatching(/nota-[0-9a-f]{12}\.pdf$/)]));
    click("Remover recibo.pdf");
    await shows("O arquivo vai para a pasta anexos/removidos.");
    click("Manter");
    expect(loadNotes(db)[0]!.files).toHaveLength(2);
    click("Remover recibo.pdf");
    click("Remover");
    await button("Nota de Geladeira Teste 01/02: 1 anexo");
    expect(readdirSync(`${attachments}/removidos`)).toEqual([expect.stringMatching(/^recibo-/)]);
  });

  it("recusa arquivo de outro tipo ou grande demais, e diz qual", async () => {
    await open("#lancamentos/2026");
    fireEvent.click((await screen.findAllByRole("button", { name: "Anotar Mercado Teste" }, WAIT))[0]!);
    attach(pdf("programa.pdf", "MZ"));
    expect((await screen.findByRole("alert", {}, WAIT)).textContent).toBe("programa.pdf: Anexe um PDF, JPG, PNG ou HEIC.");
    attach(pdf("filme.pdf", "%PDF-".padEnd(10 * 1024 * 1024 + 1)));
    await until(() => expect(screen.getByRole("alert").textContent).toBe("filme.pdf: o anexo pode ter até 10 MB."));
    expect(existsSync(attachments)).toBe(false);
  });

  it("nota de compra que a fatura tirou aparece solta e pode ser removida", async () => {
    putTransactions(db, [{ ...fridge(1), account: "Cartão XP", installment: null, description: "Loja Antiga" }]);
    const { id } = db.prepare("SELECT id FROM txn WHERE description = 'Loja Antiga'").get() as { id: number };
    setNoteText(db, { txnId: id }, "guardar");
    importInvoice(db, { fileHash: "x", invoice: { account: "Cartão XP", dueDate: "2026-11-10", ignoredPayments: [], lines: [{ date: "2026-10-04", description: "OUTRA", amount: money("7", "BRL"), installment: null }] } } as never, true, { accepted: true });
    await open("#lancamentos/2026");
    const box = await card("Notas sem compra", "Loja Antiga, 03/10/2026, R$ 300,00: guardar");
    fireEvent.click(within(box).getByRole("button", { name: "remover a nota" }));
    fireEvent.click(within(box).getByRole("button", { name: "Remover" }));
    await until(() => expect(screen.queryByText("Notas sem compra")).toBeNull());
  });
});

it("Conferir extratos: anota uma linha", async () => {
  await open("#extratos/2026");
  fireEvent.click(await button("Anotar Pix Desconhecido Teste"));
  write("recibo no e-mail");
  click("Gravar nota");
  await button("Nota de Pix Desconhecido Teste: recibo no e-mail");
  expect(loadNotes(db)).toMatchObject([{ txns: [], lines: [expect.any(Number)] }]);
});
