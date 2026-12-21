import { randomBytes } from "node:crypto";
import { hashPassword, OFFICE_USER, passwordMatches } from "../services/password.mjs";
import { fail, readJson, send } from "./http.mjs";

const SESSION_SECONDS = 8 * 60 * 60;

/**
 * Lấy mã phiên từ cookie có tên được chỉ định. Trả về null nếu thiếu hoặc sai định dạng.
 * Kho phiên sẽ kiểm tra riêng xem mã này còn hiệu lực hay không.
 */
export function sessionToken(request, cookie) {
  const token = (request.headers.cookie ?? "").split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${cookie}=`))?.slice(cookie.length + 1);
  return typeof token === "string" && /^[\w-]{43}$/u.test(token) ? token : null;
}

/** Chuẩn bị tên cookie, quy tắc đăng nhập và các hàm quản lý phiên cho API phòng đào tạo. */
export function createSession({ store, registry, origin, demoCookie }) {
  const secure = new URL(origin).protocol === "https:";
  const cookie = demoCookie ?? (secure ? "__Host-office_session" : "office_session");
  const dummyHash = hashPassword(randomBytes(32).toString("hex"));
  const attempts = new Map();

  // Đếm riêng theo IP và tên đăng nhập trong từng khoảng 5 phút. Trả lỗi 429 khi vượt giới hạn.
  function countAttempt(address, username) {
    const now = Date.now();
    for (const [key, entry] of attempts) {
      if (entry.until <= now) attempts.delete(key);
    }
    const keys = [`ip:${address}`, `user:${username}`];
    for (const key of keys) {
      const maximum = key.startsWith("ip:") ? 80 : 8;
      if (attempts.get(key)?.count >= maximum || attempts.size >= 10_000) {
        throw fail(429, "Thử đăng nhập quá nhiều lần. Hãy thử lại sau ít phút.");
      }
    }
    for (const key of keys) {
      const entry = attempts.get(key) ?? { count: 0, until: now + 5 * 60 * 1000 };
      entry.count += 1;
      attempts.set(key, entry);
    }
  }

  // Đặt thời hạn cookie theo giây. Khi đăng xuất, maxAge bằng 0 để trình duyệt xóa cookie.
  function setCookie(response, token, maxAge) {
    response.setHeader("Set-Cookie",
      `${cookie}=${token}; Max-Age=${maxAge}; Path=/; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`);
  }

  /**
   * POST /office/login kiểm tra mật khẩu và quyền phát hành của ví trên hợp đồng.
   * Nếu cả hai hợp lệ, máy chủ lưu phiên 8 giờ, gửi mã phiên qua cookie HttpOnly
   * và trả về tên đăng nhập cùng địa chỉ ví cho giao diện.
   */
  async function login(request, response) {
    const data = await readJson(request);
    const username = typeof data?.username === "string" ? data.username.trim().toLowerCase() : "";
    const password = data?.password;
    if (!OFFICE_USER.test(username) || typeof password !== "string" || password.length > 256) {
      throw fail(401, "Tên đăng nhập hoặc mật khẩu không đúng.");
    }
    countAttempt(request.socket.remoteAddress, username);
    const credentials = await store.credentials(username);
    // Vẫn thực hiện phép so khớp khi không tìm thấy tài khoản để giảm chênh lệch thời gian phản hồi.
    const matches = await passwordMatches(password, credentials?.password_hash ?? await dummyHash);
    if (!matches || !credentials) throw fail(401, "Tên đăng nhập hoặc mật khẩu không đúng.");
    if (!await registry.canIssue(credentials.wallet)) throw fail(403, "Tài khoản chưa được cấp quyền phát hành. Hãy liên hệ Phòng đào tạo.");
    const token = randomBytes(32).toString("base64url");
    if (!await store.login(token, credentials, new Date(Date.now() + SESSION_SECONDS * 1000))) {
      throw fail(401, "Tài khoản vừa thay đổi. Hãy đăng nhập lại.");
    }
    attempts.delete(`user:${username}`);
    setCookie(response, token, SESSION_SECONDS);
    return send(response, 200, { username, wallet: credentials.wallet });
  }

  return { cookie, login, setCookie };
}
