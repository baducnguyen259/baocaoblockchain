import { createCampus } from "../backend/controllers/campus.mjs";
import { randomBytes } from "node:crypto";
import { createOfficeApi, validOfficeOrigin } from "../backend/routes/office.mjs";
import { readJson } from "../backend/middlewares/http.mjs";
import { sessionToken } from "../backend/middlewares/session.mjs";
import { hashPassword } from "../backend/services/password.mjs";

const readMethods = new Set([
  "eth_accounts", "eth_blockNumber", "eth_call", "eth_chainId", "eth_estimateGas", "eth_feeHistory",
  "eth_gasPrice", "eth_getBalance", "eth_getBlockByHash", "eth_getBlockByNumber", "eth_getCode",
  "eth_getLogs", "eth_getTransactionByHash", "eth_getTransactionCount", "eth_getTransactionReceipt",
  "eth_maxPriorityFeePerGas", "net_version"
]);

/** Khởi tạo tài khoản, phiên đăng nhập và các API dùng sổ demo. */
export async function createDemoOffice({ verificationOrigin, registry, ledger, registryId, signers, origin, rpcUrl }) {
  const cookie = `demo_session_${registryId.slice(2, 14)}`;
  const users = ledger.users;
  const sessions = new Map();
  const available = signers.slice(3).filter(signer => ![...users.values()].some(user => user.wallet === signer.address));
  for (const [index, username] of ["phongdaotao", "giaovu"].entries()) {
    const password = username === "phongdaotao" ? "123456789" : randomBytes(12).toString("base64url");
    users.set(username, { ...users.get(username), username, wallet: signers[index].address, password_hash: await hashPassword(password) });
    console.log(`Đăng nhập demo ${username} · Mật khẩu phiên này: ${password}`);
  }

  const store = {
    // Chỉ lấy tệp thuộc sổ yêu cầu và đã có ví phát hành trên chuỗi.
    async confirmed(id) {
      const files = [];
      for (const file of ledger.documents.values()) {
        if (file.registryId !== id) continue;
        const { issuer } = await registry.records(file.fingerprint);
        if (BigInt(issuer) !== 0n) files.push(file);
      }
      return files;
    },
    // Tra tài khoản demo theo tên đăng nhập.
    credentials: (username) => users.get(username),
    // Lưu danh tính, ví và hạn dùng của phiên trong bộ nhớ.
    login(token, { username, wallet }, expiresAt) {
      sessions.set(token, { staff: { username, wallet }, expiresAt });
      return true;
    },
    // Đọc khoa hiện tại của người dùng và xóa phiên nếu đã hết hạn.
    session(token) {
      const entry = sessions.get(token);
      if (entry?.expiresAt > Date.now()) return { ...entry.staff, faculty: users.get(entry.staff.username)?.faculty };
      sessions.delete(token);
      return null;
    },
    // Xóa phiên demo khi đăng xuất.
    logout: (token) => sessions.delete(token),
    // Lấy thông tin quản lý người cấp, loại bỏ mật khẩu.
    registrars: () => [...users.values()].map(({ username, wallet, faculty, fullName, position }) =>
      ({ username, wallet, faculty, fullName, position })),
    // Ghi thông tin công khai cho đúng ví của tài khoản demo.
    saveIssuer(username, wallet, fullName, position) {
      const user = users.get(username);
      if (user?.wallet !== wallet) return false;
      users.set(username, { ...user, fullName, position });
      return true;
    },
    // Đối chiếu người cấp với ví trên sổ demo.
    async issuerProfile(id, fingerprint) {
      const file = ledger.documents.get(fingerprint);
      if (file?.registryId !== id) return null;
      const { issuer } = await registry.records(fingerprint);
      const user = [...users.values()].find(user => user.wallet === issuer);
      return user && { file, wallet: issuer, fullName: user.fullName, position: user.position };
    },
    // Cập nhật khoa của giảng viên nếu khoa cũ còn khớp với yêu cầu.
    assignFaculty(username, faculty, admin, previous) {
      const user = users.get(username);
      if (!user || user.wallet === admin || (user.faculty ?? null) !== previous) return false;
      users.set(username, { ...user, faculty });
      return true;
    },
    // Tạo tài khoản giảng viên với một ví thử nghiệm chưa sử dụng.
    createRegistrar(username, passwordHash, faculty) {
      if (users.has(username)) return null;
      if (!available.length) throw Object.assign(new Error("Đã dùng hết ví giảng viên của phiên demo."), { status: 409 });
      const wallet = available.shift().address;
      users.set(username, { username, wallet, faculty, password_hash: passwordHash });
      return { username, wallet, faculty };
    }
  };
  const options = {
    verificationOrigin, store, registryId, origin, demoCookie: cookie,
    // Đọc bản ghi, ví quản trị và quyền phát hành trực tiếp từ hợp đồng demo.
    registry: { record: fp => registry.records(fp), administrator: () => registry.administrator(), canIssue: (wallet) => registry.authorizedIssuers(wallet) }
  };
  const campus = createCampus(options);
  const api = createOfficeApi(options, campus);

  // Chỉ chuyển giao dịch ghi từ ví của phiên đăng nhập vì Hardhat mở khóa sẵn các ví thử nghiệm.
  async function rpc(request, response) {
    try {
      if (request.method !== "POST") return response.writeHead(405).end();
      const payload = await readJson(request, 1024 * 1024);
      const staff = store.session(sessionToken(request, cookie));
      const calls = Array.isArray(payload) ? payload : [payload];
      for (const call of calls) {
        if (readMethods.has(call?.method)) continue;
        if (call?.method !== "eth_sendTransaction" || !validOfficeOrigin(request.headers, origin, cookie) ||
          !staff || call.params?.[0]?.from !== staff.wallet.toLowerCase()) {
          return response.writeHead(403).end();
        }
      }
      const result = await fetch(rpcUrl, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload)
      });
      if (calls.some(call => call.method === "eth_sendTransaction")) await ledger.save();
      response.writeHead(result.status, { "Content-Type": "application/json" }).end(await result.text());
    } catch (error) {
      response.writeHead(error.status ?? 503).end();
    }
  }
  // Tra nhân viên hiện tại bằng mã phiên trong cookie của yêu cầu.
  return { api, rpc, campus, currentStaff: request => store.session(sessionToken(request,cookie)) };
}
