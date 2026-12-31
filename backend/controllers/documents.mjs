import { digestDocument, MAX_FILE_BYTES, parseDocument } from "#shared/transcript.js";
import { reconcile } from "./reconciliation.mjs";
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
 * Xử lý việc lưu, đối soát và tra cứu hồ sơ trong sổ dùng chung của cán bộ được cấp quyền.
 * Hồ sơ có thể đã được lưu trong cơ sở dữ liệu khi giao dịch phát hành vẫn đang chờ xác nhận.
 */
export async function documents(request, response, { store, registry, registryId }, staff, { pathname, searchParams }, campus) {
  const method = request.method;
  // POST /office/documents lưu các tệp ở trạng thái chờ để có thể đối soát sau khi ký giao dịch.
  if (method === "POST" && pathname === "/documents") {
    const input = await readJson(request, 16 * 1024 * 1024);
    const files = validFiles(Array.isArray(input) ? input : input?.files, registryId);
    const previous = input?.previous;
    if (previous != null && (files.length !== 1 || !FINGERPRINT.test(previous) ||
        await registry.issuer(previous) !== staff.wallet)) throw fail(409,"Bản gốc không thuộc ví này.");
    if (staff.wallet !== await registry.administrator()) await campus.checkStudents(staff, files);
    if (previous) {
      const original = await registry.record(previous);
      if (original.revokedAt || BigInt((await registry.record(files[0].fingerprint)).issuer) !== 0n) {
        throw fail(409,"Bản gốc đã thu hồi hoặc mã mới đã phát hành.");
      }
      if (input.reason !== undefined && (typeof input.reason !== "string" || !input.reason.trim() || input.reason.length > 500)) {
        throw fail(400,"Lý do đính chính cần từ 1 đến 500 ký tự.");
      }
    }
    await store.stage(registryId, staff, files, registry, previous, previous ? input.reason?.trim() : undefined);
    return send(response, 200, null);
  }
  const scope = staff.wallet === await registry.administrator() ? null : await campus.facultyStudents(staff.faculty);
  if (method === "POST" && ["/confirm","/transactions","/cancel","/corrections/revoke"].includes(pathname)) {
    return reconcile(request,response,{store, registry, registryId},staff,pathname,scope);
  }
  // GET /office/documents dùng cả thời điểm tạo và mã xác thực để phân trang khi nhiều hồ sơ cùng thời điểm.
  if (method === "GET" && pathname === "/documents") {
    const createdAt = searchParams.get("before");
    const fingerprint = searchParams.get("cursor");
    if ((createdAt || fingerprint) && (!createdAt || !Number.isFinite(Date.parse(createdAt)) ||
      !FINGERPRINT.test(fingerprint ?? ""))) {
      throw fail(400, "Trang hồ sơ không hợp lệ.");
    }
    const rows = await store.list(registryId, createdAt ? { createdAt, fingerprint } : null, scope);
    // Dòng thứ 51 cho biết còn trang tiếp theo mà không cần đếm toàn bộ hồ sơ.
    return send(response, 200, { rows: rows.slice(0, 50), hasMore: rows.length > 50 });
  }
  // GET /office/documents/{fingerprint} trả về tệp JSON đầy đủ trong cùng sổ.
  const fingerprint = pathname.slice("/documents/".length);
  if (method === "GET" && pathname.startsWith("/documents/") && FINGERPRINT.test(fingerprint)) {
    const file = await store.document(registryId, fingerprint, scope);
    if (!file) throw fail(404, "Không tìm thấy hồ sơ trong sổ này.");
    return send(response, 200, file);
  }
  return send(response, 404, { message: "Đường dẫn không tồn tại." });
}
