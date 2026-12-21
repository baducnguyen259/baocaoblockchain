import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { reactPage } from "./frontend/page.mjs";
import { transcriptSharing } from "./backend/routes/transcript-sharing.mjs";

export default defineConfig({
  root: "frontend",
  envDir: "..",
  server: {
    fs: {
      allow: ["frontend", "shared", "node_modules"]
        .map((path) => fileURLToPath(new URL(path, import.meta.url)))
    }
  },
  optimizeDeps: { entries: ["src/main.jsx"] },
  plugins: [
    react(), tailwindcss(), transcriptSharing(),
    reactPage({ title: "Sổ bảng điểm | Blockchain", entry: "/src/main.jsx" })
  ],
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    rollupOptions: { output: { manualChunks: { ethers: ["ethers"] } } }
  }
});
