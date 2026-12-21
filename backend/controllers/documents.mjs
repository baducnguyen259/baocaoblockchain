import { digestDocument, MAX_FILE_BYTES, parseDocument } from "#shared/transcript.js";
import { fail, readJson, send } from "../middlewares/http.mjs";

const FINGERPRINT = /^0x[0-9a-f]{64}$/u;

/**
 * Kiểm tra cấu trúc, mã sổ và kích thước từng tệp, rồi tính lại mã xác thực từ nội dung.
 * Nếu một tệp sai hoặc hai tệp trùng mã, API từ chối cả lô trước khi ghi vào kho hồ sơ.
 */
export function validFiles(value, registryId) {
  if (!Array.isArray(value) || !value.length) throw fail(400, "Cần ít nhất một bảng điểm.");
  try {
    const files = value.map((input) => {
      const file = parseDocument(input);
      if (file.registryId !== registryId || digestDocument(file) !== file.fingerprint ||
        Buffer.byteLength(JSON.stringify(file)) > MAX_FILE_BYTES) {
        throw new Error("Bảng điểm không hợp lệ.");
      }
      return file;
    });
    if (new Set(files.map(({ fingerprint }) => fingerprint)).size !== files.length) throw new Error("Mã bị trùng.");
    return files;
  } catch {
    throw fail(400, "Có bảng điểm sai định dạng, sai mã xác thực hoặc thuộc sổ khác.");
  }
}

/**
 * Xử lý việc lưu, đối soát và tra cứu hồ sơ trong sổ hiện tại theo ví của cán bộ đăng nhập.
 * Hồ sơ có thể đã được lưu trong cơ sở dữ liệu khi giao dịch phát hành vẫn đang chờ xác nhận.
 */
export async function documents(request, response, { store, registry, registryId }, staff, { pathname, searchParams }) {
  const method = request.method;
  // POST /office/documents lưu các tệp ở trạng thái chờ để có thể đối soát sau khi ký giao dịch.
  if (method === "POST" && pathname === "/documents") {
    const files = validFiles(await readJson(request, 16 * 1024 * 1024), registryId);
    if (!await registry.canIssue(staff.wallet)) throw fail(403, "Ví của tài khoản chưa có quyền phát hành trong sổ này.");
    await store.stage(registryId, staff, files);
    return send(response, 200, null);
  }
  // POST /office/confirm chỉ xác nhận các mã có ví phát hành trên blockchain trùng với ví của phiên.
  if (method === "POST" && pathname === "/confirm") {
    const { fingerprints } = await readJson(request, 1024 * 1024) ?? {};
    if (!Array.isArray(fingerprints) || !fingerprints.length || !fingerprints.every((item) =>
      typeof item === "string" && FINGERPRINT.test(item))) {
      throw fail(400, "Danh sách mã xác thực không hợp lệ.");
    }
    const issued = [];
    for (let start = 0; start < fingerprints.length; start += 40) {
      const matching = await Promise.all(fingerprints.slice(start, start + 40).map(async (fingerprint) =>
        await registry.issuer(fingerprint) === staff.wallet ? fingerprint : null));
      issued.push(...matching.filter(Boolean));
    }
    await store.confirm(registryId, staff.wallet, issued);
    // confirmed đếm số mã khớp ví, kể cả những mã đã được đối soát trước đó.
    return send(response, 200, { confirmed: issued.length });
  }
  // GET /office/documents dùng cả thời điểm tạo và mã xác thực để phân trang khi nhiều hồ sơ cùng thời điểm.
  if (method === "GET" && pathname === "/documents") {
    const createdAt = searchParams.get("before");
    const fingerprint = searchParams.get("cursor");
    if ((createdAt || fingerprint) && (!createdAt || !Number.isFinite(Date.parse(createdAt)) ||
      !FINGERPRINT.test(fingerprint ?? ""))) {
      throw fail(400, "Trang hồ sơ không hợp lệ.");
    }
    const rows = await store.list(registryId, staff.wallet, createdAt ? { createdAt, fingerprint } : null);
    // Dòng thứ 51 cho biết còn trang tiếp theo mà không cần đếm toàn bộ hồ sơ.
    return send(response, 200, { rows: rows.slice(0, 50), hasMore: rows.length > 50 });
  }
  // GET /office/documents/{fingerprint} trả về tệp JSON đầy đủ nếu hồ sơ thuộc ví đang đăng nhập.
  const fingerprint = pathname.slice("/documents/".length);
  if (method === "GET" && pathname.startsWith("/documents/") && FINGERPRINT.test(fingerprint)) {
    const file = await store.document(registryId, staff.wallet, fingerprint);
    if (!file) throw fail(404, "Không tìm thấy hồ sơ trong tài khoản này.");
    return send(response, 200, file);
  }
  return send(response, 404, { message: "Đường dẫn không tồn tại." });
}
