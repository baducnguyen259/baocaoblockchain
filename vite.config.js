import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { reactPage } from "./frontend/page.mjs";
import { transcriptSharing } from "./backend/routes/transcript-sharing.mjs";
import { createSepoliaRpc } from "./backend/routes/sepolia-rpc.mjs";
import { SEPOLIA_RPC_URL } from "./shared/sepolia.js";

/** Gắn đường dẫn RPC Sepolia vào Vite khi có cấu hình triển khai và đang chạy ngoài chế độ demo. */
function installSepoliaRpc(server) {
  if (server.config.mode === "demo") return;
  const file = new URL("./frontend/public/deployment.json", import.meta.url);
  if (!existsSync(file)) return;
  const { address } = JSON.parse(readFileSync(file, "utf8"));
  const env = loadEnv(server.config.mode, server.config.envDir, "SEPOLIA_RPC_URL");
  server.middlewares.use("/sepolia-rpc", createSepoliaRpc(env.SEPOLIA_RPC_URL || SEPOLIA_RPC_URL, address));
}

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
    { name: "sepolia-rpc", configureServer: installSepoliaRpc, configurePreviewServer: installSepoliaRpc },
    reactPage({ title: "Sổ bảng điểm | Blockchain", entry: "/src/main.jsx" })
  ],
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    rollupOptions: { output: { manualChunks: { ethers: ["ethers"] } } }
  }
});
