import { expect, it } from "vitest";
import { readPdfLines } from "../src/readers.js";
import { at, pdf } from "./pdf.js";

it("PDF: junta o que está na mesma altura, de cima para baixo; arquivo que não é PDF dá erro", async () => {
  const lines = await readPdfLines(pdf([at(20, 100, "Total"), at(200, 150, "1,00"), at(20, 150, "Compra Exemplo"), at(200, 100, "1,00")].join("\n")));
  expect(lines).toEqual(["Compra Exemplo 1,00", "Total 1,00"]);
  await expect(readPdfLines(Buffer.from("oi"))).rejects.toThrow("PDF ilegível");
});
