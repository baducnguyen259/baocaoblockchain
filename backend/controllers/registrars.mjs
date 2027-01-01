import { createHash } from "node:crypto";
import { getAddress, isAddress, verifyMessage, ZeroAddress } from "ethers";
import { fail, readJson, send } from "../middlewares/http.mjs";
import { hashPassword, OFFICE_USER } from "../services/password.mjs";

/** Cho phép Phòng đào tạo xem, tạo tài khoản giảng viên và gán hoặc gỡ khoa. */
export async function registrars(request, response, { store, registry, demoCookie }, staff, campus, pathname) {
  const administrator = await registry.administrator();
  if (staff.wallet !== administrator) throw fail(403, "Chỉ Phòng đào tạo được cấp tài khoản giảng viên.");
  if (request.method === "GET") {
    const accounts = await store.registrars();
    const admin = accounts.find(user => user.wallet?.toLowerCase() === administrator.toLowerCase());
    return send(response, 200, { users: accounts.filter(user => user !== admin), admin, faculties: await campus.faculties() });
  }
  const data = await readJson(request);
  const username = typeof data?.username === "string" ? data.username.trim().toLowerCase() : "";
  if (!OFFICE_USER.test(username)) throw fail(400, "Tên đăng nhập cần 3–64 ký tự gồm chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.");
  if (pathname === "/registrars/issuer") {
    const { wallet, fullName, position } = data;
    if (!isAddress(wallet) || [fullName, position].some(value =>
      typeof value !== "string" || !value.trim() || value.length > 120)) {
      throw fail(400, "Cần ví hợp lệ, họ tên và chức vụ tối đa 120 ký tự mỗi trường.");
    }
    if (!await store.saveIssuer(username, wallet, fullName.trim(), position.trim())) {
      throw fail(409, "Ví không khớp với tài khoản người cấp.");
    }
    return send(response, 200, null);
  }
  const assign = pathname === "/registrars/faculty";
  const faculties = await campus.faculties();
  const faculty = data.faculty;
  const removing = assign && faculty === null;
  if (removing) {
    if (typeof data.previousFaculty !== "string" || !data.previousFaculty.trim()) throw fail(400, "Thiếu khoa cần gỡ.");
  } else if (!faculties.includes(faculty)) throw fail(400, "Hãy chọn khoa có trong danh sách sinh viên.");
  if (assign) {
    if (!await store.assignFaculty(username, faculty, administrator, removing ? data.previousFaculty : null)) {
      throw fail(409, "Không thể cập nhật khoa. Hãy làm mới danh sách giảng viên.");
    }
    return send(response, 200, null);
  }
  if (typeof data.password !== "string" || data.password.length < 8 || data.password.length > 256) {
    throw fail(400, "Mật khẩu cần từ 8 đến 256 ký tự.");
  }
  if (!demoCookie && data.wallet != null) throw fail(400, "Giảng viên tự liên kết ví sau khi đăng nhập.");
  const created = await store.createRegistrar(username, await hashPassword(data.password), faculty);
  if (!created) {
    throw fail(409, "Tên đăng nhập đã được sử dụng.");
  }
  return send(response, 201, created);
}

/** Tạo thông điệp gắn với phiên đăng nhập rồi kiểm tra chữ ký trước khi liên kết ví. */
export async function linkWallet(request, response, { store, registry, origin, registryId }, staff, token) {
  if (staff.wallet) throw fail(409, "Tài khoản đã liên kết ví.");
  const { wallet, signature } = await readJson(request) ?? {};
  if (typeof wallet !== "string" || !isAddress(wallet)) throw fail(400, "Địa chỉ ví không hợp lệ.");
  const address = getAddress(wallet);
  if (address === ZeroAddress || address === await registry.administrator()) {
    throw fail(400, "Hãy chọn ví riêng của giảng viên.");
  }
  // Ràng buộc chữ ký với phiên hiện tại mà không gửi mã phiên cho trình duyệt.
  const nonce = createHash("sha256").update(token).digest("hex");
  const message = [
    "Liên kết ví giảng viên trên Sepolia", origin, "Tài khoản: " + staff.username,
    "Ví: " + address, "Sổ: " + registryId, "Mã xác nhận: " + nonce
  ].join("\n");
  if (signature === undefined) return send(response, 200, { message });
  let signer;
  try { signer = verifyMessage(message, signature); } catch { throw fail(400, "Chữ ký không hợp lệ."); }
  if (signer !== address) throw fail(400, "Chữ ký không khớp với ví đã chọn.");
  if (await registry.canIssue(address) || !await store.linkWallet(staff.username, address)) {
    throw fail(409, "Ví hoặc tài khoản đã được sử dụng. Hãy kiểm tra lại.");
  }
  return send(response, 200, { username: staff.username, wallet: address, pending: true });
}
