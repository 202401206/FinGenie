import { fileURLToPath } from "node:url";
import { defineConfig, searchForWorkspaceRoot } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    fs: {
      allow: [
        searchForWorkspaceRoot(fileURLToPath(new URL(".", import.meta.url))),
        fileURLToPath(new URL("../contracts/examples/ai-v2/", import.meta.url)),
        fileURLToPath(
          new URL("../contracts/examples/bank-statement.json", import.meta.url),
        ),
      ],
    },
  },
});
