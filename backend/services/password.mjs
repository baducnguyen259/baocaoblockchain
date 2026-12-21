import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

export const OFFICE_USER = /^[a-z0-9][a-z0-9._-]{2,63}$/u;
const deriveKey = promisify(scrypt);

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, 64);
  return `${salt.toString("hex")}:${key.toString("hex")}`;
}

export async function passwordMatches(password, stored) {
  const [salt, key] = stored.split(":").map((part) => Buffer.from(part, "hex"));
  return timingSafeEqual(key, await deriveKey(password, salt, key.length));
}
