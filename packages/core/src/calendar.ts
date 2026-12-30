// Arquivo de calendário (iCalendar, RFC 5545): um evento de dia inteiro por vencimento, ou um lembrete toda semana.
export interface CalendarEvent {
  uid: string; // o mesmo a cada exportação: o calendário atualiza o evento em vez de repetir
  date: string; // AAAA-MM-DD
  title: string;
  weekly?: true; // repete toda semana a partir da data, às 9h, em vez de ocupar um dia
}

const escape = (s: string) => s.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");

// Linha com mais de 75 bytes continua na seguinte, depois de um espaço. Não corta no meio de um acento.
function fold(line: string): string {
  const size = (s: string) => new TextEncoder().encode(s).length;
  const lines = [""];
  for (const char of line) {
    if (size(lines.at(-1)! + char) > 75) lines.push(" ");
    lines[lines.length - 1] += char;
  }
  return lines.join("\r\n");
}

// Sem fuso no horário: vale 9h onde a pessoa estiver. No de dia inteiro, o aviso sai 15 horas antes da meia-noite: 9h da véspera.
const when = ({ date, weekly }: CalendarEvent) => {
  const day = date.replaceAll("-", "");
  return weekly ? [`DTSTART:${day}T090000`, "DURATION:PT15M", "RRULE:FREQ=WEEKLY"] : [`DTSTART;VALUE=DATE:${day}`];
};

export function calendarFile(events: readonly CalendarEvent[], now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, "");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//FinApp//Vencimentos//PT-BR",
    ...events.flatMap((e) => [
      "BEGIN:VEVENT", `UID:${escape(e.uid)}@finapp`, `DTSTAMP:${stamp}`, ...when(e), `SUMMARY:${escape(e.title)}`, "TRANSP:TRANSPARENT",
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${escape(e.title)}`, `TRIGGER:${e.weekly ? "PT0S" : "-PT15H"}`, "END:VALARM",
      "END:VEVENT",
    ]),
    "END:VCALENDAR", "",
  ].map(fold).join("\r\n");
}
