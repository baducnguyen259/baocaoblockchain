import { createCampus } from "../controllers/campus.mjs";
import { digestDocument } from "#shared/transcript.js";
import { documents } from "../controllers/documents.mjs";
import { linkWallet, registrars } from "../controllers/registrars.mjs";
import { fail, send } from "../middlewares/http.mjs";
import { createSession, sessionToken } from "../middlewares/session.mjs";

/** Kiểm tra nguồn gửi yêu cầu và cho phép thêm địa chỉ localhost tương ứng trong bản demo. */
export function validOfficeOrigin(headers, origin, demoCookie) {
  if (headers.origin === origin) return true;
  if (!demoCookie) return false;
  const local = new URL(origin);
  local.hostname = "localhost";
  return headers.host === local.host && headers.origin === local.origin;
}

/**
 * Tạo bộ xử lý cho nhóm API /office, dùng chung cấu hình phiên và bộ đếm
 * đăng nhập giữa các yêu cầu. Bản demo và bản Sepolia cung cấp kho dữ liệu riêng.
 */
export function createOfficeApi(options, campus = createCampus(options)) {
  const { store, origin, demoCookie } = options;
  const { cookie, login, setCookie, sessionInfo } = createSession(options);

  // Kiểm tra nguồn gửi, phân quyền theo phiên và chuyển lỗi thành phản hồi JSON.
  return async function officeApi(request, response) {
    try {
      const url = new URL(request.url, origin);
      const { pathname } = url;
      const method = request.method;
      // Chỉ công khai trường và hồ sơ người cấp khi tệp khớp với mã QR.
      if (method === "GET" && pathname === "/issuer") {
        const fp = url.searchParams.get("fingerprint");
        if (!/^0x[0-9a-f]{64}$/u.test(fp)) throw fail(400, "Mã xác thực không hợp lệ.");
        const profile = await store.issuerProfile(options.registryId, fp);
        if (!profile || profile.file.registryId !== options.registryId || digestDocument(profile.file) !== fp) {
          return send(response, 200, null);
        }
        const { wallet, fullName, position, file } = profile;
        return send(response, 200, { wallet, fullName, position, institution: file.transcript.institution });
      }
      if (method !== "GET" && !validOfficeOrigin(request.headers, origin, demoCookie)) {
        throw fail(403, "Nguồn gửi yêu cầu không hợp lệ.");
      }
      // Đăng nhập và đăng xuất vẫn xử lý được khi người dùng chưa có phiên hoặc phiên đã hết hạn.
      if (method === "POST" && pathname === "/login") return await login(request, response);
      const token = sessionToken(request, cookie);
      if (method === "POST" && pathname === "/logout") {
        if (token) await store.logout(token);
        setCookie(response, "", 0);
        return send(response, 200, null);
      }
      // Các API bên dưới lấy danh tính và ví từ phiên trên máy chủ.
      const staff = token ? await store.session(token) : null;
      if (pathname.startsWith("/campus/")) return await campus.handle(request, response, staff, pathname.slice(8));
      if (!staff) throw fail(401, "Hãy đăng nhập vào khu vực phòng đào tạo.");
      // Phiên vừa được đọc thành công từ PostgreSQL. Kiểm tra riêng RPC để phân biệt lỗi kết nối.
      if (!demoCookie && method === "GET" && pathname === "/health") {
        try {
          await options.registry.administrator();
          return send(response,200,{ database:true, blockchain:true });
        } catch {
          return send(response,200,{ database:true, blockchain:false });
        }
      }
      if (method === "GET" && pathname === "/session") return send(response, 200, await sessionInfo(staff));
      if (!demoCookie && method === "POST" && pathname === "/wallet") {
        return await linkWallet(request, response, options, staff, token);
      }
      if (!demoCookie && (await sessionInfo(staff)).pending) throw fail(403, "Cần quyền phát hành.");

      if ((method === "POST" && ["/registrars/faculty", "/registrars/issuer", "/registrars"].includes(pathname)) ||
          (method === "GET" && pathname === "/registrars")) {
        return await registrars(request, response, options, staff, campus, pathname);
      }
      // Bản demo dùng /demo-documents để lưu và đọc bảng điểm trong bộ nhớ.
      if (demoCookie) throw fail(404, "Đường dẫn không tồn tại.");
      return await documents(request, response, options, staff, url, campus);
    } catch (error) {
      if (!error.status) console.error("API phòng đào tạo gặp lỗi:", error.code ?? error.name);
      return send(response, error.status ?? 503, { message: error.status ? error.message : "Dịch vụ tạm thời gián đoạn." });
    }
  };
}
