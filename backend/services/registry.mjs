import { Contract, JsonRpcProvider, ZeroAddress } from "ethers";

export function officeRegistry(deployment, rpcUrl) {
  const provider = new JsonRpcProvider(rpcUrl, undefined, { cacheTimeout: -1 });
  const registry = new Contract(deployment.address, deployment.abi, provider);
  let verified;
  async function verifyRegistry() {
    verified ??= Promise.all([provider.getNetwork(), registry.registryId()]).then(([network, id]) => {
      if (network.chainId !== BigInt(deployment.chainId) || id !== deployment.registryId) {
        throw new Error("Cấu hình sổ bảng điểm không khớp blockchain.");
      }
    }).catch((error) => {
      verified = undefined;
      throw error;
    });
    return verified;
  }
  return {
    async record(fp) {
      await verifyRegistry();
      return registry.records(fp);
    },
    async administrator() {
      await verifyRegistry();
      return registry.administrator();
    },
    async canIssue(wallet) {
      await verifyRegistry();
      return registry.authorizedIssuers(wallet);
    },
    async issuer(fingerprint) {
      await verifyRegistry();
      const { issuer } = await registry.records(fingerprint);
      return issuer === ZeroAddress ? null : issuer;
    },
    close: () => provider.destroy()
  };
}
