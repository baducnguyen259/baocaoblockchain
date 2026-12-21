import { getAddress, ZeroAddress } from "ethers";
import { hashPassword, OFFICE_USER } from "../services/password.mjs";
import { openOfficeStore } from "../repositories/office.mjs";

const [input, address] = process.argv.slice(2);
const username = input?.trim().toLowerCase() ?? "";
if (!OFFICE_USER.test(username) || !address) throw new Error("Cách dùng: npm run office:user -- <tên đăng nhập> <địa chỉ ví>");
const wallet = getAddress(address);
if (wallet === ZeroAddress) throw new Error("Cần địa chỉ ví phòng đào tạo hợp lệ.");

// Read from stdin so the password never appears in command arguments.
const chunks = [];
let size = 0;
for await (const chunk of process.stdin) {
  size += chunk.length;
  if (size > 1024) throw new Error("Mật khẩu quá dài.");
  chunks.push(chunk);
}
const password = Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/u, "");
if (password.length < 12 || password.length > 256) throw new Error("Mật khẩu cần từ 12 đến 256 ký tự.");
const store = await openOfficeStore(process.env.DATABASE_URL);
try {
  await store.provision(username, await hashPassword(password), wallet);
  console.log(`Đã lưu tài khoản ${username} và liên kết ví ${wallet}.`);
} finally {
  await store.close();
}
