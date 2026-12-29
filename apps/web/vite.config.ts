import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Só 127.0.0.1, como o servidor. /api vai para o servidor local.
export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:4317",
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
