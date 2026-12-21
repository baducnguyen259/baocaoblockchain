import { Wallet } from "ethers";
import { deployRegistry } from "./deploy.mjs";
import { openSepoliaProvider, requireNewDeployment, saveSepoliaDeployment } from "./sepolia-deployment.mjs";

requireNewDeployment();
const privateKey = process.env.DEPLOYER_PRIVATE_KEY;
if (!privateKey || privateKey === "0x") {
  throw new Error("Chưa có khóa ví testnet trong .env. Để ký trong MetaMask, chạy npm run deploy:sepolia:wallet.");
}

let wallet;
try {
  wallet = new Wallet(privateKey);
} catch {
  throw new Error("DEPLOYER_PRIVATE_KEY không đúng định dạng.");
}

const provider = await openSepoliaProvider();
try {
  if (await provider.getBalance(wallet.address) === 0n) {
    throw new Error("Ví " + wallet.address + " chưa có SepoliaETH để trả gas.");
  }
  const { registry, deployment } = await deployRegistry(wallet.connect(provider));
  await saveSepoliaDeployment(deployment, registry.deploymentTransaction().hash);
} finally {
  provider.destroy();
}
