import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

export const OFFICE_USER = /^[a-z0-9][a-z0-9._-]{2,63}$/u;
const deriveKey = promisify(scrypt);

/** Dùng scrypt với salt ngẫu nhiên rồi ghép salt và kết quả băm để lưu trữ. */
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, 64);
  return `${salt.toString("hex")}:${key.toString("hex")}`;
}

/** Tính lại giá trị băm với salt đã lưu và so sánh bằng timingSafeEqual. */
export async function passwordMatches(password, stored) {
  const [salt, key] = stored.split(":").map((part) => Buffer.from(part, "hex"));
  return timingSafeEqual(key, await deriveKey(password, salt, key.length));
}
