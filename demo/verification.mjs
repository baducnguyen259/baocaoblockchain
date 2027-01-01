import { once } from "node:events";
import { createServer } from "node:http";
import { ZeroAddress } from "ethers";
import { runnerImport } from "vite";
import { fileURLToPath } from "node:url";
import { buildStandalonePage } from "../frontend/standalone.mjs";
import { digestDocument } from "#shared/transcript.js";
import { orderedFiles, readSetCode } from "#shared/transcriptSet.js";

// Chỉ phục vụ trang xác minh và tài nguyên tĩnh qua Wi-Fi, không mở quyền truy cập Vite hay RPC.
export async function startMobileVerification(host, port, registry, registryId, documents, users = new Map()) {
  const component = fileURLToPath(new URL("../frontend/src/pages/MobileVerification.jsx", import.meta.url));
  const { module: { renderPage } } = await runnerImport(component);
  const { html, serveAsset } = await buildStandalonePage("Xác minh bảng điểm");
  const server = createServer(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; frame-ancestors 'none'");
    response.setHeader("Content-Type", "text/plain; charset=utf-8");
    if (request.method !== "GET") return response.writeHead(405).end();
    if (serveAsset(request, response)) return;
    if (!request.url.startsWith("/?")) return response.writeHead(404).end();
    const query = new URLSearchParams(request.url.slice(2));
    if (query.get("r") !== registryId) {
      return response.writeHead(404).end("Liên kết không thuộc phiên demo này.");
    }
    const hashes = readSetCode(query.get("f") ?? "");
    const files = hashes.map((hash) => documents.get(hash));
    if (!files.length || files.some((file, index) => !file || digestDocument(file) !== hashes[index])) {
      return response.writeHead(404).end("Không tìm thấy đủ bảng điểm khớp với mã QR.");
    }
    let ordered;
    try {
      ordered = orderedFiles(files);
    } catch (error) {
      return response.writeHead(400).end(error.message);
    }
    try {
      const records = await Promise.all(ordered.map((file) => registry.records(file.fingerprint)));
      if (records.some((record) => record.issuer === ZeroAddress)) return response.writeHead(404).end("Thiếu bản ghi phát hành.");
      const issuers = records.map(({ issuer, issuedAt, revokedAt }) => {
        const user = [...users.values()].find(user => user.wallet === issuer);
        return { issuer, issuedAt, revokedAt, fullName: user?.fullName, position: user?.position };
      });
      const page = html.replace('<div id="root"></div>', () => renderPage(ordered, issuers));
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page);
    } catch {
      response.writeHead(503).end("Chưa thể đối chiếu bảng điểm với blockchain.");
    }
  });
  server.listen(port, host);
  await once(server, "listening");
  return server;
}
