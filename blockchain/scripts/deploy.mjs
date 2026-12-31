import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { ContractFactory, hexlify, randomBytes } from "ethers";
import solc from "solc";

const CACHE_DIR = new URL("../artifacts/", import.meta.url);
const CACHE_FILE = new URL("../artifacts/TranscriptRegistry.cache.json", import.meta.url);

/** Biên dịch hợp đồng để lấy ABI và bytecode, dùng lại kết quả nếu mã nguồn chưa đổi. */
async function compileContract() {
  const file = "TranscriptRegistry.sol";
  const content = await readFile(new URL(`../contracts/${file}`, import.meta.url), "utf8");
  const sourceHash = createHash("sha256").update(content).digest("hex");

  // Dùng cache nếu source chưa thay đổi
  try {
    const cached = JSON.parse(await readFile(CACHE_FILE, "utf8"));
    if (cached.sourceHash === sourceHash) return cached.artifact;
  } catch { /* cache chưa tồn tại hoặc không đọc được — compile lại */ }

  const compilation = JSON.parse(solc.compile(JSON.stringify({
    language: "Solidity",
    sources: { [file]: { content } },
    settings: {
      evmVersion: "cancun",
      optimizer: { enabled: true, runs: 200 },
      outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } }
    }
  })));
  const errors = compilation.errors?.filter(({ severity }) => severity === "error") ?? [];
  if (errors.length) throw new Error(errors.map((e) => e.formattedMessage).join("\n"));

  const artifact = compilation.contracts[file].TranscriptRegistry;
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(CACHE_FILE, JSON.stringify({ sourceHash, artifact }));
  return artifact;
}

/** Tạo mã sổ ngẫu nhiên và chuẩn bị đối tượng triển khai hợp đồng. */
export async function prepareRegistry() {
  const { abi, evm } = await compileContract();
  const registryId = hexlify(randomBytes(32));
  return { registryId, abi, factory: new ContractFactory(abi, evm.bytecode.object) };
}

/** Triển khai bằng ví được cung cấp, chờ xác nhận rồi trả về hợp đồng và cấu hình sổ. */
export async function deployRegistry(signer) {
  const { registryId, abi, factory } = await prepareRegistry();
  const registry = await factory.connect(signer).deploy(registryId);
  const receipt = await registry.deploymentTransaction().wait();
  return {
    registry,
    deployment: {
      registryId,
      address: await registry.getAddress(),
      deploymentBlock: receipt.blockNumber,
      abi
    }
  };
}
