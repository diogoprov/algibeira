import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    testTimeout: 20_000, // o disco das máquinas Windows do GitHub às vezes demora segundos para gravar um banco
    include: ["packages/*/test/**/*.test.ts", "apps/*/test/**/*.test.ts"],
    // Só mede com --coverage. Conta todo o código, inclusive as telas que nenhum teste abre.
    coverage: {
      include: ["packages/*/src/**", "apps/*/src/**"],
      reporter: ["text-summary", "lcovonly"],
    },
  },
});
