import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    testTimeout: 15000,
    hookTimeout: 15000,
  },
  resolve: {
    alias: {
      "@twiggy/shared": path.resolve(__dirname, "packages/shared/src/index.ts"),
      "@twiggy/database": path.resolve(__dirname, "packages/database/src/index.ts"),
      "@twiggy/mcp-server": path.resolve(__dirname, "packages/mcp-server/src/index.ts"),
      "@twiggy/agent": path.resolve(__dirname, "packages/agent/src/index.ts"),
    },
  },
});
