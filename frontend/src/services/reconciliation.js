import { officeRequest } from "./office.js";

// Chỉ lưu mã giao dịch và mã xác thực, tách hàng đợi theo sổ và ví của phiên.
function prefix(registryId, wallet) {
  return "transcript:sent:" + registryId + ":" + wallet + ":";
}

// Xóa bản tạm sau khi máy chủ đã ghi nhận giao dịch hoặc hồ sơ đã được xử lý.
async function persist(key, data, request) {
  try {
    await request("transactions", data);
  } catch (error) {
    if (![404,409].includes(error.status)) return false;
  }
  try { localStorage.removeItem(key); } catch { /* Trình duyệt có thể chặn lưu trữ. */ }
  return true;
}

// Lưu ngay khi ví trả mã giao dịch để vẫn có thể khôi phục nếu tab bị đóng trước khi có biên nhận.
export function rememberTransaction(files, wallet, txHash, request = officeRequest) {
  const key = prefix(files[0].registryId, wallet) + txHash;
  const data = { txHash, fingerprints:files.map(file => file.fingerprint) };
  try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* Vẫn gửi trực tiếp tới máy chủ. */ }
  return persist(key, data, request);
}

// Gửi lại thông tin giao dịch bị gián đoạn, tuyệt đối không yêu cầu ví ký lại.
export async function restoreTransactions(registryId, wallet, request = officeRequest) {
  const start = prefix(registryId, wallet);
  let keys;
  try { keys = Object.keys(localStorage).filter(key => key.startsWith(start)); } catch { return; }
  for (const key of keys) {
    let data;
    try { data = JSON.parse(localStorage.getItem(key)); } catch { continue; }
    if (data && !await persist(key, data, request)) break;
  }
}
