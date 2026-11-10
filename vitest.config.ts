import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // Throwaway experiments hit live services; they are git-ignored and never part of the suite.
    exclude: ["**/node_modules/**", "**/*.scratch.*"],
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
});
