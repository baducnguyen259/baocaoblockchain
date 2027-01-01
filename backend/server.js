import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname } from "node:path";
import { createReadStream } from "node:fs";
import { createOfficeApi } from "./routes/office.mjs";
import { createSepoliaRpc } from "./routes/sepolia-rpc.mjs";
import { officeRegistry } from "./services/registry.mjs";
import { openOfficeStore } from "./repositories/office.mjs";
import { shareRoutes } from "./routes/transcript-sharing.mjs";
import { SEPOLIA_CHAIN_ID, SEPOLIA_RPC_URL } from "#shared/sepolia.js";
import { origin } from "./config/origin.mjs";

const dist = new URL("../dist/", import.meta.url);
await stat(new URL("index.html", dist));
const deployment = JSON.parse(await readFile(new URL("deployment.json", dist), "utf8"));
if (deployment.chainId !== SEPOLIA_CHAIN_ID) throw new Error("Bản build cần cấu hình sổ Sepolia.");
const rpcUrl = process.env.SEPOLIA_RPC_URL || SEPOLIA_RPC_URL;
const registry = officeRegistry(deployment, rpcUrl);
const sepoliaRpc = createSepoliaRpc(rpcUrl, deployment.address);
const store = await openOfficeStore(process.env.DATABASE_URL, deployment.registryId);
const officeApi = createOfficeApi({ store, registry, registryId: deployment.registryId, origin: origin.origin });

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".png": "image/png"
};

/**
 * Chuyển yêu cầu đến API phòng đào tạo hoặc API chia sẻ sau khi bỏ tiền tố đường dẫn.
 * Ví dụ, bộ xử lý của phòng đào tạo nhận /login khi trình duyệt gọi /office/login.
 * Với các đường dẫn còn lại, máy chủ chỉ phục vụ những tệp giao diện được phép.
 */
async function serve(request, response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Frame-Options", "DENY");
  const pathname = new URL(request.url, origin).pathname;
  if (pathname === "/sepolia-rpc") return sepoliaRpc(request, response);
  if (pathname.startsWith("/office/")) {
    request.url = request.url.slice("/office".length);
    return officeApi(request, response);
  }
  if (pathname.startsWith("/transcript-sharing/")) {
    request.url = pathname.slice("/transcript-sharing".length);
    return shareRoutes(request, response, store.shares);
  }
  const path = pathname === "/" ? "index.html" : pathname.slice(1);
  if (!["index.html", "deployment.json", "favicon.png"].includes(path) &&
      !/^assets\/[A-Za-z0-9_.-]+\.(?:css|js|woff2?|svg)$/u.test(path)) {
    response.writeHead(404).end();
    return;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405).end();
    return;
  }
  const file = new URL(path, dist);
  const info = await stat(file);
  // Để CI phân biệt bản vừa triển khai với bản cũ vẫn đang phục vụ.
  if (path === "index.html" && process.env.RENDER_GIT_COMMIT) {
    response.setHeader("X-Release-Commit", process.env.RENDER_GIT_COMMIT);
  }
  response.writeHead(200, {
    "Content-Type": types[extname(path)],
    "Content-Length": info.size,
    "Cache-Control": path.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-cache"
  });
  if (request.method === "HEAD") response.end();
  else createReadStream(file).on("error", () => response.destroy()).pipe(response);
}

// Chuyển yêu cầu cho hàm serve và xử lý lỗi chưa được bắt khi phục vụ yêu cầu.
const server = createServer((request, response) => {
  serve(request, response).catch((error) => {
    if (response.headersSent) response.destroy();
    else response.writeHead(error.code === "ENOENT" ? 404 : 500).end();
  });
});
server.listen(Number(process.env.PORT || 8080), process.env.BIND_HOST || "127.0.0.1", () => {
  console.log(`Khu vực phòng đào tạo phục vụ tại ${origin.origin}`);
});
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => {
    registry.close();
    server.close(() => void store.close());
  });
}
