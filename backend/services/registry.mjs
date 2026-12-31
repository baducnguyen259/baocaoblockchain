import { Contract, JsonRpcProvider, ZeroAddress } from "ethers";

/** Tạo các hàm đọc sổ bảng điểm qua kết nối RPC của Phòng đào tạo. */
export function officeRegistry(deployment, rpcUrl) {
  const provider = new JsonRpcProvider(rpcUrl, undefined, { cacheTimeout: -1 });
  const registry = new Contract(deployment.address, deployment.abi, provider);
  let verified;
  // Đối chiếu mã mạng và mã sổ với cấu hình, cho phép thử lại nếu kiểm tra thất bại.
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
    // Đọc bản ghi phát hành và thu hồi theo mã xác thực.
    async record(fp) {
      await verifyRegistry();
      return registry.records(fp);
    },
    // Lấy địa chỉ ví quản trị của hợp đồng.
    async administrator() {
      await verifyRegistry();
      return registry.administrator();
    },
    // Kiểm tra ví có quyền phát hành bảng điểm hay không.
    async canIssue(wallet) {
      await verifyRegistry();
      return registry.authorizedIssuers(wallet);
    },
    // Trả về ví phát hành hoặc null nếu mã chưa được ghi vào sổ.
    async issuer(fingerprint) {
      await verifyRegistry();
      const { issuer } = await registry.records(fingerprint);
      return issuer === ZeroAddress ? null : issuer;
    },
    // Chờ giao dịch thu hồi đang xử lý, cho phép ký lại nếu giao dịch cũ đã thất bại.
    async revocationPending(hash, wallet, previous) {
      await verifyRegistry();
      const tx = await provider.getTransaction(hash);
      if (!tx || tx.from !== wallet || tx.to?.toLowerCase() !== deployment.address.toLowerCase()) return false;
      const call = registry.interface.parseTransaction({ data:tx.data });
      if (call?.name !== "revoke" || call.args[0] !== previous) return false;
      const receipt = await provider.getTransactionReceipt(hash);
      return receipt?.status !== 0;
    },
    // Chỉ đánh dấu thất bại nếu giao dịch thực sự từ ví này và gọi hàm cấp đúng mã.
    async failedTransaction(hash, wallet) {
      await verifyRegistry();
      const receipt = await provider.getTransactionReceipt(hash);
      if (receipt?.status !== 0 || receipt.from !== wallet ||
          receipt.to?.toLowerCase() !== deployment.address.toLowerCase()) return [];
      const tx = await provider.getTransaction(hash);
      if (!tx) return [];
      const call = registry.interface.parseTransaction({ data:tx.data });
      if (call?.name === "issueBatch") return [...call.args[0]];
      if (call?.name === "replace") return [call.args[1]];
      return call?.name === "issue" ? [call.args[0]] : [];
    },
    // Đóng kết nối RPC và giải phóng tài nguyên của nhà cung cấp.
    close: () => provider.destroy()
  };
}
