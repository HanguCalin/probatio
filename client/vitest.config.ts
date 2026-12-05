import path from "node:path";
import { defineConfig } from "vitest/config";

// Same `@/` alias as tsconfig.json. Tests run in Node by default; a component test opts into jsdom per file.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname) } },
});
