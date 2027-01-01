import { JsonRpcProvider } from "ethers";
import { network } from "../blockchain/scripts/network.mjs";
import { createServer } from "vite";
import { demoDocumentRoutes } from "./documents.mjs";
import { createDemoOffice } from "./office.mjs";
import { startMobileVerification } from "./verification.mjs";
import { restoreLedger } from "./ledger.mjs";

const host = "127.0.0.1";
const webPort = Number(process.env.TRANSCRIPT_WEB_PORT || 5173);
const HARDHAT_NETWORK = "node";
const rpc = await network.createServer({ network: HARDHAT_NETWORK }, host, 0);
let client;
let web;
let mobile;

/** Đóng trang xác minh di động, kết nối blockchain và các máy chủ demo. */
async function stop() {
  mobile?.close();
  client?.destroy();
  await Promise.allSettled([web?.close(), rpc.close()]);
}

try {
  const { port } = await rpc.listen();
  const rpcUrl = `http://${host}:${port}`;
  client = new JsonRpcProvider(rpcUrl, undefined, { cacheTimeout: -1 });
  const signers = await client.listAccounts();
  const [office, registrar, visitor] = signers;
  const ledger = await restoreLedger(client, office, registrar);
  const { registry, deployment, documents } = ledger;

  const demo = {
    ...deployment,
    chainId: Number((await client.getNetwork()).chainId),
    accounts: [
      { address: office.address, label: "Phòng đào tạo" },
      { address: registrar.address, label: "Giảng viên" },
      { address: visitor.address, label: "Khách xác minh" }
    ]
  };

  const mobileHost = process.env.TRANSCRIPT_VERIFY_HOST;
  if (mobileHost) {
    mobile = await startMobileVerification(mobileHost, webPort + 1, registry, deployment.registryId, documents, ledger.users);
    demo.verificationOrigin = `http://${mobileHost}:${webPort + 1}`;
    console.log(`Xác minh QR chỉ đọc qua Wi-Fi: ${demo.verificationOrigin}`);
  }

  const officeRoutes = await createDemoOffice({
    verificationOrigin: demo.verificationOrigin, registry, ledger, registryId: deployment.registryId, signers, origin: `http://${host}:${webPort}`, rpcUrl
  });
  web = await createServer({
    mode: "demo",
    server: {
      host, port: webPort, strictPort: true
    },
    plugins: [{
      name: "transcript-demo-deployment",
      // Đăng ký các đường dẫn cho API, RPC, tệp bảng điểm và cấu hình demo trên Vite.
      configureServer(server) {
        server.middlewares.use("/office", officeRoutes.api);
        server.middlewares.use("/rpc", officeRoutes.rpc);
        server.middlewares.use("/demo-documents", demoDocumentRoutes(registry, deployment.registryId, documents, officeRoutes));
        server.middlewares.use("/demo.json", (_request, response) => {
          response.setHeader("Content-Type", "application/json; charset=utf-8");
          response.setHeader("Cache-Control", "no-store");
          response.end(JSON.stringify(demo));
        });
      }
    }]
  });
  await web.listen();
  console.log("DApp đã kết nối blockchain Hardhat.");
  web.printUrls();
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, async () => {
      await stop();
      process.exit(0);
    });
  }
} catch (error) {
  await stop();
  throw error;
}
