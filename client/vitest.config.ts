import path from "node:path";
import { defineConfig } from "vitest/config";

// Same `@/` alias as tsconfig.json. Tests run in Node by default; a component test opts into jsdom per file.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname) } },
  // The feature-module tests (lib/features) build synthetic traces and take a few seconds
  // on a cold machine, past Vitest's 5 s default.
  test: { testTimeout: 20_000 },
});
