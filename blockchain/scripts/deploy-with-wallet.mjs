import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { buildStandalonePage } from "../../frontend/standalone.mjs";
import { isHexString } from "ethers";
import { SEPOLIA_CHAIN_ID } from "#shared/sepolia.js";
import { prepareRegistry } from "./deploy.mjs";
import { openSepoliaProvider, requireNewDeployment, saveSepoliaDeployment } from "./sepolia-deployment.mjs";

requireNewDeployment();
const { html, serveAsset } = await buildStandalonePage("Triển khai sổ bảng điểm lên Sepolia", "/src/pages/DeployWallet.jsx");
const { registryId, abi, factory } = await prepareRegistry();
const { data } = await factory.getDeployTransaction(registryId);
const provider = await openSepoliaProvider();
const path = "/" + randomUUID();
let saving = false;

// Phục vụ trang ký bằng ví và kiểm tra giao dịch triển khai trước khi lưu cấu hình Sepolia.
const server = createServer(async (request, response) => {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Referrer-Policy", "no-referrer");
  if (serveAsset(request, response)) return;
  let status = 404;
  if (request.url === path && request.method === "GET") {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(html);
    return;
  }
  if (request.url === path + "/transaction" && request.method === "GET") {
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({ data, chainId: "0x" + SEPOLIA_CHAIN_ID.toString(16) }));
    return;
  }
  const match = request.url?.match(/\/confirm\/(0x[\da-f]{64})$/i);
  if (request.method === "POST" && match && request.url === path + match[0] && isHexString(match[1], 32)) {
    if (saving) {
      response.writeHead(409).end("Đang kiểm tra giao dịch.");
      return;
    }
    saving = true;
    const [, hash] = match;
    try {
      const receipt = await provider.waitForTransaction(hash, 1, 180_000);
      const transaction = await provider.getTransaction(hash);
      if (receipt?.status !== 1 || !receipt.contractAddress || transaction?.to !== null ||
          transaction.data.toLowerCase() !== data.toLowerCase()) {
        throw new Error("Giao dịch không khớp với hợp đồng đang chuẩn bị.");
      }
      await saveSepoliaDeployment({
        registryId, abi, address: receipt.contractAddress, deploymentBlock: receipt.blockNumber
      }, hash);
      response.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" }).end(receipt.contractAddress);
      server.close();
      return;
    } catch (error) {
      console.error(error.shortMessage ?? error.message);
      status = 422;
    } finally {
      saving = false;
    }
  }
  response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" }).end(
    status === 422 ? "Chưa lưu được cấu hình. Kiểm tra terminal rồi bấm kiểm tra lại giao dịch." : "Không tìm thấy."
  );
});

server.on("close", () => provider.destroy());
server.on("error", (error) => {
  console.error(error.message);
  provider.destroy();
  process.exitCode = 1;
});
server.listen(0, "127.0.0.1", () => {
  const { port } = server.address();
  console.log("Mở URL trong Chrome có MetaMask để ký triển khai Sepolia:");
  console.log("http://127.0.0.1:" + port + path);
});
