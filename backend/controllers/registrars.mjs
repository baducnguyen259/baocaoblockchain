import { getAddress, isAddress, ZeroAddress } from "ethers";
import { fail, readJson, send } from "../middlewares/http.mjs";
import { hashPassword, OFFICE_USER } from "../services/password.mjs";

/**
 * Chỉ quản trị viên của sổ được gọi /office/registrars để xem danh sách giáo vụ (GET)
 * hoặc tạo tài khoản gắn với ví riêng (POST). Sau khi tạo tài khoản, quản trị viên
 * còn phải cấp quyền phát hành cho ví trên hợp đồng thì giáo vụ mới đăng nhập được.
 */
export async function registrars(request, response, { store, registry, demoCookie }, staff) {
  const administrator = await registry.administrator();
  if (staff.wallet !== administrator) throw fail(403, "Chỉ Phòng đào tạo được cấp tài khoản giáo vụ.");
  if (request.method === "GET") return send(response, 200, await store.registrars(administrator));
  const data = await readJson(request);
  const username = typeof data?.username === "string" ? data.username.trim().toLowerCase() : "";
  if (!OFFICE_USER.test(username)) throw fail(400, "Tên đăng nhập cần 3–64 ký tự gồm chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.");
  if (typeof data.password !== "string" || data.password.length < 12 || data.password.length > 256) {
    throw fail(400, "Mật khẩu cần từ 12 đến 256 ký tự.");
  }
  let wallet;
  // Bản demo tự chọn ví thử nghiệm còn trống. Trên Sepolia, quản trị viên phải cung cấp địa chỉ ví.
  if (!demoCookie) {
    if (typeof data.wallet !== "string" || !isAddress(data.wallet.trim())) throw fail(400, "Địa chỉ ví không hợp lệ.");
    wallet = getAddress(data.wallet.trim());
    if (wallet === administrator || wallet === ZeroAddress) throw fail(400, "Hãy nhập ví riêng của giáo vụ.");
  }
  const created = await store.createRegistrar(username, await hashPassword(data.password), wallet);
  if (!created) {
    throw fail(409, "Tên đăng nhập hoặc ví đã được sử dụng.");
  }
  return send(response, 201, created);
}
