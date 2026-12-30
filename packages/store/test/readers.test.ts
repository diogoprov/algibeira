import { expect, it } from "vitest";
import { readPdfLines } from "../src/readers.js";

// ⚠️ PDF FICTÍCIO, montado aqui: confere a leitura em qualquer sistema, sem arquivo de banco.
function pdf(content: string): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let text = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => {
    const at = text.length;
    text += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return at;
  });
  const xref = text.length;
  text += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(text, "latin1");
}

it("PDF: junta o que está na mesma altura, de cima para baixo; arquivo que não é PDF dá erro", async () => {
  const at = (x: number, y: number, t: string) => `BT /F1 10 Tf ${x} ${y} Td (${t}) Tj ET`;
  const lines = await readPdfLines(pdf([at(20, 100, "Total"), at(200, 150, "1,00"), at(20, 150, "Compra Exemplo"), at(200, 100, "1,00")].join("\n")));
  expect(lines).toEqual(["Compra Exemplo 1,00", "Total 1,00"]);
  await expect(readPdfLines(Buffer.from("oi"))).rejects.toThrow("PDF ilegível");
});
