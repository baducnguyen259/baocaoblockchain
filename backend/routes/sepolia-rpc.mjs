import { readJson, send } from "../middlewares/http.mjs";

/** Tạo bộ chuyển tiếp các yêu cầu đọc dữ liệu Sepolia cho hợp đồng đã cấu hình. */
export function createSepoliaRpc(url, address) {
  const registry = address.toLowerCase();
  // Kiểm tra phương thức RPC, tham số và địa chỉ hợp đồng khi gọi hàm hoặc đọc nhật ký.
  function allowed(call) {
    if (call?.jsonrpc !== "2.0" || !Array.isArray(call.params)) return false;
    const [first, second] = call.params;
    switch (call.method) {
      case "eth_chainId":
      case "eth_blockNumber":
        return !call.params.length;
      case "eth_call":
        return typeof first?.to === "string" && first.to.toLowerCase() === registry;
      case "eth_getLogs":
        return typeof first?.address === "string" && first.address.toLowerCase() === registry;
      case "eth_getBlockByNumber":
        return second === false;
      case "eth_getTransactionReceipt":
      case "eth_getTransactionByHash":
        return typeof first === "string" && /^0x[0-9a-f]{64}$/iu.test(first);
      default:
        return false;
    }
  }

  // Chỉ chuyển tiếp lô từ 1 đến 100 lệnh hợp lệ và giới hạn thời gian chờ ở 20 giây.
  return async function sepoliaRpc(request, response) {
    if (request.method !== "POST") return send(response, 405, null);
    try {
      const payload = await readJson(request, 256 * 1024);
      const calls = Array.isArray(payload) ? payload : [payload];
      if (!calls.length || calls.length > 100 || !calls.every(allowed)) return send(response, 403, null);
      const upstream = await fetch(url, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(20000)
      });
      if (!upstream.ok) return send(response, 502, { message: "RPC Sepolia tạm thời không phản hồi." });
      return send(response, 200, await upstream.json());
    } catch (error) {
      return send(response, error.status ?? 502, { message: error.status ? error.message : "Không đọc được dữ liệu Sepolia." });
    }
  };
}
