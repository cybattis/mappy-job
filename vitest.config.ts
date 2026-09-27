import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  test: {
    environmentMatchGlobs: [
      ["src/client/**", "jsdom"],
      ["src/server/**", "node"],
      ["src/modules/**", "node"],
    ],
  },
});
