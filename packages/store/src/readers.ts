import type { SheetGrid } from "@finapp/core";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import readXlsxFile, { readSheet } from "read-excel-file/node";

// Lê a primeira aba de um .xlsx. Números chegam como o texto cru do XML (parseNumber),
// para o Decimal nunca passar por float. Fórmulas trazem o valor já calculado pelo Excel.
export async function readXlsxGrid(input: string | Buffer): Promise<SheetGrid> {
  return readSheet<string>(input, { parseNumber: (s) => s });
}

// Todas as abas, pelo nome, com a mesma regra de números.
export async function readXlsxSheets(input: string | Buffer): Promise<Map<string, SheetGrid>> {
  const sheets = await readXlsxFile<string>(input, { parseNumber: (s) => s });
  return new Map(sheets.map((s) => [s.sheet, s.data]));
}

// Linhas de texto de um PDF: junta os pedaços que estão na mesma altura, da esquerda para a direita.
// Um pedaço colado no anterior (ex.: a ligadura "fi") continua a palavra; com vão, vira espaço.
export async function readPdfLines(input: Buffer): Promise<string[]> {
  const task = getDocument({ data: new Uint8Array(input), verbosity: 0 });
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    if ((e as Error).name === "PasswordException") throw new Error("PDF protegido por senha: salve uma cópia sem senha", { cause: e });
    throw new Error("PDF ilegível", { cause: e });
  }
  const lines: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const { items } = await (await doc.getPage(p)).getTextContent();
    const rows: { y: number; parts: { x: number; end: number; text: string }[] }[] = [];
    for (const i of items) {
      if (!("str" in i) || i.str.trim() === "") continue;
      const [x, y] = [i.transform[4] as number, i.transform[5] as number];
      let row = rows.find((r) => Math.abs(r.y - y) < 1);
      if (!row) rows.push((row = { y, parts: [] }));
      row.parts.push({ x, end: x + i.width, text: i.str });
    }
    for (const { parts } of rows.sort((a, b) => b.y - a.y)) {
      parts.sort((a, b) => a.x - b.x);
      const text = parts.map((c, k) => (k > 0 && c.x - parts[k - 1]!.end > 1 ? " " : "") + c.text).join("");
      lines.push(text.replace(/\s+/g, " ").trim());
    }
  }
  await task.destroy();
  return lines;
}
