import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/*/test/**/*.test.ts"],
    // Só mede com --coverage. Conta todo o código, inclusive as telas que nenhum teste abre.
    coverage: {
      include: ["packages/*/src/**", "apps/*/src/**"],
      reporter: ["text-summary", "lcovonly"],
    },
  },
});
