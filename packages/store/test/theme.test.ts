import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { openStore } from "../src/schema.js";
import { loadTheme, saveTheme } from "../src/theme.js";

it("aparência: começa seguindo o sistema, guarda a última escolha; banco v21 ganha a tabela", () => {
  const dir = mkdtempSync(join(tmpdir(), "finapp-theme-"));
  try {
    const path = join(dir, "t.db");
    const old = openStore(path);
    old.exec("DROP TABLE setting; PRAGMA user_version = 21");
    old.close();
    const db = openStore(path);
    expect(loadTheme(db)).toBe("auto");
    saveTheme(db, "dark");
    saveTheme(db, "light");
    db.close();
    const again = openStore(path);
    expect(loadTheme(again)).toBe("light");
    again.close();
  } finally {
    rmSync(dir, { recursive: true });
  }
});
