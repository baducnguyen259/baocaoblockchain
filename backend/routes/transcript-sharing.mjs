import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { digestDocument, MAX_FILE_BYTES, parseDocument } from "#shared/transcript.js";
import { isShareCode } from "#shared/shareCode.js";
import { send } from "../middlewares/http.mjs";

const day = 24 * 60 * 60 * 1000;
// Keep the storage key of shares created before the directory migration.
const storageId = new URL("../../scripts/transcript-sharing.mjs", import.meta.url).href;
const projectKey = createHash("sha256").update(storageId).digest("hex").slice(0, 16);
const directory = process.env.TRANSCRIPT_SHARE_DIR || fileURLToPath(new URL("../../database/shares/", import.meta.url));

// Giữ mã chia sẻ cũ khi nâng cấp và không ghi đè lượt xem hay trạng thái thu hồi đã lưu.
export function importShares(source, destination) {
  if (!existsSync(source)) return;
  mkdirSync(destination, { recursive:true, mode:0o700 });
  for (const entry of readdirSync(source, { withFileTypes:true })) {
    if (!entry.isFile() || !/^[a-f0-9]{64}\.json$/.test(entry.name)) continue;
    try {
      copyFileSync(join(source,entry.name), join(destination,entry.name), constants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
  }
}

if (!process.env.TRANSCRIPT_SHARE_DIR) importShares(join(tmpdir(), `transcript-shares-${projectKey}`), directory);

/** Dùng giá trị băm SHA-256 làm tên tệp để tránh lộ mã chia sẻ trong đường dẫn lưu trữ. */
function shareKeyId(code) {
  return createHash("sha256").update(code).digest("hex");
}

/** Bỏ tiền tố bd1_ và giải mã Base64URL để lấy khóa AES 32 byte từ mã chia sẻ. */
function shareKey(code) {
  return Buffer.from(code.slice(4), "base64url");
}

/**
 * Xử lý các API POST dưới /transcript-sharing. Người có mã chia sẻ có thể đọc
 * bảng điểm trong thời hạn đã chọn mà không cần đăng nhập vào tài khoản phòng đào tạo.
 * Việc kiểm tra trạng thái phát hành và thu hồi trên blockchain diễn ra riêng.
 */
export async function shareRoutes(request, response, shares) {
  const path = request.url;
  if (!["/create","/read","/status","/revoke"].includes(path)) return send(response, 404, null);
  if (request.method !== "POST") return send(response, 405, null);
  if (request.headers["content-type"] !== "application/json") return send(response, 415, null);

  let size = 0;
  const chunks = [];
  try {
    for await (const chunk of request) {
      size += chunk.length;
      if (size > MAX_FILE_BYTES + 1024) return send(response, 413, null);
      chunks.push(chunk);
    }
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));

    // /read kiểm tra hạn dùng rồi dùng khóa trong mã chia sẻ để giải mã và xác thực dữ liệu.
    if (path !== "/create") {
      if (!isShareCode(value?.code)) return send(response, 400, null);
      const key = shareKeyId(value.code);
      const target = join(directory, key + ".json");
      let stored = shares ? await shares.get(key) : JSON.parse(readFileSync(target, "utf8"));
      if (!stored) return send(response,404,null);
      // Ghi vào tệp tạm rồi thay tệp cũ để cập nhật lượt xem hoặc trạng thái thu hồi.
      function save() {
        const temp = target + ".tmp";
        writeFileSync(temp, JSON.stringify(stored), { mode: 0o600 });
        renameSync(temp,target);
      }
      if (path !== "/read") {
        if (!stored.manager || createHash("sha256").update(value.secret).digest("hex") !== stored.manager) return send(response,403,null);
        if (path === "/revoke") {
          if (shares) stored = await shares.revoke(key);
          else {
            stored.revoked = true;
            delete stored.payload;
            save();
          }
        }
        return send(response,200,{ views:stored.views, expiresAt:stored.expiresAt, revoked:!!stored.revoked });
      }
      if (stored.revoked) return send(response,404,null);
      if (stored.expiresAt <= Date.now()) return send(response, 404, null);
      const decipher = createDecipheriv("aes-256-gcm", shareKey(value.code), Buffer.from(stored.iv, "base64"));
      decipher.setAuthTag(Buffer.from(stored.tag, "base64"));
      const json = Buffer.concat([decipher.update(Buffer.from(stored.payload, "base64")), decipher.final()]).toString("utf8");
      if (shares) {
        if (!await shares.viewed(key)) return send(response,404,null);
      } else {
        stored.views = (stored.views || 0) + 1;
        save();
      }
      return send(response, 200, JSON.parse(json));
    }

    // /create kiểm tra nội dung tệp trước khi sinh mã chia sẻ ngẫu nhiên và mã hóa bảng điểm.
    const file = parseDocument(value.file ?? value);
    const days = value.days ?? 7;
    if (![1,3,7,30].includes(days)) return send(response,400,null);
    const secret = randomBytes(32).toString("base64url");
    const manager = createHash("sha256").update(secret).digest("hex");
    if (digestDocument(file) !== file.fingerprint) return send(response, 400, null);
    const code = `bd1_${randomBytes(32).toString("base64url")}`;
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", shareKey(code), iv);
    const payload = Buffer.concat([cipher.update(JSON.stringify(file), "utf8"), cipher.final()]);
    // Tệp lưu bản mã, thời hạn, vector khởi tạo và thẻ xác thực. Khóa nằm trong mã trả cho người gửi.
    const stored = { manager, views:0, expiresAt: Date.now() + days * day, iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"), payload: payload.toString("base64") };
    const key = shareKeyId(code);
    if (shares) await shares.create(key,stored);
    else {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      await writeFile(join(directory, key + ".json"), JSON.stringify(stored), { flag: "wx", mode: 0o600 });
    }
    return send(response, 201, { code, secret, expiresAt:stored.expiresAt, views:0 });
  } catch (error) {
    if (shares && error.code) return send(response,503,null);
    return send(response, error.code === "ENOENT" ? 404 : 400, null);
  }
}

/** Tạo plugin Vite để cả máy chủ phát triển và máy chủ xem trước đều phục vụ API chia sẻ. */
export function transcriptSharing() {
  // Vite bỏ tiền tố /transcript-sharing trước khi chuyển yêu cầu cho shareRoutes.
  const install = (server) => {
    server.middlewares.use("/transcript-sharing", (req,res) => shareRoutes(req,res));
  };
  return { name: "transcript-sharing", configureServer: install, configurePreviewServer: install };
}
