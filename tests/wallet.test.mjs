import assert from "node:assert/strict";
import { test } from "node:test";
import { connectMetaMask } from "../frontend/src/services/chain.js";
import { SEPOLIA_CHAIN_ID } from "#shared/sepolia.js";

test("choosing a different MetaMask account requests account permissions and reads the new address", async () => {
  const current = "0x" + "11".repeat(20);
  const other = "0x" + "22".repeat(20);
  let selected = current;
  const wallet = {
    // Mô phỏng MetaMask đổi tài khoản khi ứng dụng yêu cầu cấp lại quyền truy cập.
    async request({ method, params }) {
      if (method === "wallet_requestPermissions") {
        assert.deepEqual(params, [{ eth_accounts: {} }]);
        selected = other;
        return [];
      }
      if (method === "eth_chainId") return SEPOLIA_CHAIN_ID;
      if (method === "eth_accounts" || method === "eth_requestAccounts") return [selected];
      assert.fail(method);
    }
  };
  assert.equal(await connectMetaMask(wallet), current);
  assert.equal(await connectMetaMask(wallet, true), other);
});
