import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { JsonRpcProvider } from "ethers";
import { SEPOLIA_CHAIN_ID, SEPOLIA_RPC_URL } from "#shared/sepolia.js";

export const deploymentFile = new URL("../../frontend/public/deployment.json", import.meta.url);

export function requireNewDeployment() {
  if (existsSync(deploymentFile)) {
    throw new Error("frontend/public/deployment.json đã có. Hãy chạy npm run dev để dùng sổ hiện tại.");
  }
}

export async function openSepoliaProvider() {
  const provider = new JsonRpcProvider(process.env.SEPOLIA_RPC_URL || SEPOLIA_RPC_URL);
  try {
    const { chainId } = await provider.getNetwork();
    if (Number(chainId) !== SEPOLIA_CHAIN_ID) {
      throw new Error("RPC trả về chain ID " + chainId + ". Cần dùng mạng Sepolia.");
    }
    return provider;
  } catch (error) {
    provider.destroy();
    throw error;
  }
}

export async function saveSepoliaDeployment(deployment, transactionHash) {
  console.log("Giao dịch " + transactionHash + " · Hợp đồng " + deployment.address);
  await writeFile(deploymentFile, JSON.stringify({
    ...deployment, chainId: SEPOLIA_CHAIN_ID, transactionHash
  }, null, 2) + "\n", { flag: "wx" });
  console.log("Đã lưu cấu hình vào frontend/public/deployment.json.");
}
