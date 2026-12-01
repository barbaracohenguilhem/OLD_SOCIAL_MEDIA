// Vitest configuration — kept deliberately small.
//
// `npm test` runs every *.test.ts file once (no watch mode). The `@/*` alias
// mirrors the one in tsconfig.json so tests import app modules the same way the
// app does (e.g. `@/lib/createPost`).

import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["**/*.test.ts"],
  },
});
