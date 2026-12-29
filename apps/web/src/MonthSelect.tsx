import { addMonths, MONTH_NAME } from "@finapp/core";

// Lista de meses (AAAA-MM), e não <input type="month">: o WebKit do app do Mac pode mostrá-lo como texto livre.
export function MonthSelect({ value, from, to, onChange }: { value: string; from: string; to: string; onChange: (v: string) => void }) {
  const months: string[] = value !== "" && value < from ? [value] : [];
  for (let m = from; m <= to; m = addMonths(m, 1)) months.push(m);
  if (value > to) months.push(value);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {months.map((m) => <option key={m} value={m}>{MONTH_NAME[Number(m.slice(5)) - 1]} de {m.slice(0, 4)}</option>)}
    </select>
  );
}
