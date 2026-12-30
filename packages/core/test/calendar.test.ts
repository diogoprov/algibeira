import { describe, expect, it } from "vitest";
import { calendarFile } from "../src/calendar.js";

// ⚠️ DADOS FICTÍCIOS (ano 2099).
const now = new Date("2099-01-05T12:34:56.789Z");

describe("calendarFile", () => {
  it("um evento de dia inteiro por vencimento, com aviso às 9h da véspera", () => {
    expect(calendarFile([{ uid: "2099-01-aluguel", date: "2099-01-10", title: "Pagar Aluguel" }], now).split("\r\n")).toEqual([
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//FinApp//Vencimentos//PT-BR",
      "BEGIN:VEVENT", "UID:2099-01-aluguel@finapp", "DTSTAMP:20990105T123456Z", "DTSTART;VALUE=DATE:20990110", "SUMMARY:Pagar Aluguel", "TRANSP:TRANSPARENT",
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Pagar Aluguel", "TRIGGER:-PT15H", "END:VALARM",
      "END:VEVENT", "END:VCALENDAR", "",
    ]);
  });
  it("lembrete semanal: 9h no horário local, repetido, com aviso na hora", () => {
    const lines = calendarFile([{ uid: "importar", date: "2099-01-05", title: "Importar", weekly: true }], now).split("\r\n");
    expect(lines).toEqual(expect.arrayContaining(["DTSTART:20990105T090000", "DURATION:PT15M", "RRULE:FREQ=WEEKLY", "TRIGGER:PT0S"]));
    expect(lines.some((l) => l.includes("VALUE=DATE"))).toBe(false);
  });
  it("protege vírgula, ponto e vírgula, barra e quebra de linha", () => {
    expect(calendarFile([{ uid: "a", date: "2099-01-10", title: "Luz; R$ 1.234,56 \\ x\ny" }], now)).toContain("SUMMARY:Luz\\; R$ 1.234\\,56 \\\\ x\\ny\r\n");
  });
  it("linha longa é dobrada em até 75 bytes, sem partir letra com acento", () => {
    const title = "Pagar " + "ção".repeat(40);
    const text = calendarFile([{ uid: "a", date: "2099-01-10", title }], now);
    expect(text.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
    expect(text.replaceAll("\r\n ", "")).toContain(`SUMMARY:${title}\r\n`);
  });
});
