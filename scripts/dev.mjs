import { existsSync } from "node:fs";
import { createServer } from "vite";
import { deploymentFile } from "../blockchain/scripts/sepolia-deployment.mjs";

if (existsSync(deploymentFile)) {
  const web = await createServer({
    server: {
      host: "127.0.0.1",
      port: Number(process.env.TRANSCRIPT_WEB_PORT || 5173),
      strictPort: true
    }
  });
  await web.listen();
  web.printUrls();
} else {
  await import("../demo/server.mjs");
}
