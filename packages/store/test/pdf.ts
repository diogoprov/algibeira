// ⚠️ PDF FICTÍCIO, montado aqui: confere a leitura em qualquer sistema, sem arquivo de banco.
export function pdf(content: string, height = 200): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 ${height}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>`,
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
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
export const at = (x: number, y: number, t: string) => `BT /F1 10 Tf ${x} ${y} Td (${t.replace(/[()\\]/g, "\\$&")}) Tj ET`;

// Holerite de empresa, com um mês de trabalho.
export const payslipPdf = (date: string, name = "EMPRESA EXEMPLO LTDA"): Buffer => {
  const rows = [
    "Demonstrativo de Pagamento", "EMPRESA CNPJ", `${name} 00.000.000/0000-00`, "DATA DE PAGAMENTO SALÁRIO", `${date} 10.000,00/MÊS`,
    "CONTA QTDE VENCIMENTOS DESCONTOS", "0010 Salário Base 200 10.000,00", "0525 Dif. de Médias 13º Sal 80,00", "5500 IR Retido 1.500,00", "5560 INSS 900,00",
    "----- BASE / OUTROS ----- ----- -------- --------", "8002 Contribuição - Trib. Salário 10.000,00", "VENCIMENTOS DESCONTOS LÍQUIDO", "10.080,00 2.400,00 7.680,00",
  ];
  return pdf(rows.map((r, i) => at(20, 380 - 20 * i, r)).join("\n"), 400);
};
