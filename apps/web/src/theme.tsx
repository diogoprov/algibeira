import { useState } from "react";
import { send, useSave } from "./api";
import { read } from "./WealthCards";

type Theme = "auto" | "light" | "dark";
const CHOICES: [Theme, string][] = [["auto", "Auto"], ["light", "Claro"], ["dark", "Escuro"]];
const system = window.matchMedia("(prefers-color-scheme: dark)");
let chosen: Theme = "auto";

// O CSS só olha data-theme; aqui "auto" vira o modo do sistema, e acompanha se ele mudar.
function apply() {
  document.documentElement.dataset.theme = chosen === "auto" ? (system.matches ? "dark" : "light") : chosen;
}
system.addEventListener("change", apply);
apply();

// Antes de desenhar as telas, para não piscar no modo errado. Sem resposta, segue o sistema.
export async function loadTheme(): Promise<void> {
  chosen = await read<{ theme: Theme }>("/theme").then((r) => r.theme, () => "auto" as const);
  apply();
}

export function ThemeCard() {
  const [theme, setTheme] = useState(chosen);
  const { error, save } = useSave();
  const choose = (next: Theme) => {
    chosen = next;
    apply();
    setTheme(next);
    void save(async () => void (await send("/theme", { theme: next })));
  };
  return (
    <section className="card">
      <h2>Cores</h2>
      <p className="card-sub">Auto segue o modo claro ou escuro do sistema. Na impressão, as cores são sempre as claras.</p>
      <div className="actions" role="group" aria-label="Cores">
      {CHOICES.map(([value, label]) => (
        <button key={value} aria-pressed={value === theme} onClick={() => choose(value)}>{label}</button>
      ))}
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
