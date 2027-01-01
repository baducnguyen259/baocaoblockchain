import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { digestDocument, parseDocument } from "#shared/transcript.js";

// Chỉ chuyển dữ liệu nghiệp vụ, không mang phiên đăng nhập và mã chia sẻ lên máy chủ mới.
const tables = {
  office_staff: "username,password_hash,wallet,faculty",
  campus_profiles: "registry_id,id,issuer,data,username,password_hash",
  office_transcripts: "registry_id,fingerprint,wallet,created_by,file,created_at,confirmed_at,state,tx_hash,checked_at,audit,previous_fp,revoke_hash",
  campus_edits: "registry_id,fp,previous,reason,operator",
  campus_pdf: "registry_id,digest,fingerprint"
};

// Ghi trọn bộ vào database trống hoặc hoàn tác. Nguồn chỉ mở giao dịch đọc.
export async function copyOffice(source, target, id) {
  const totals = {};
  await source.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    await target.query("BEGIN");
    await target.query(readFileSync(new URL("../../database/schema.sql",import.meta.url),"utf8"));
    await target.query("LOCK TABLE " + Object.keys(tables).join(",") + " IN EXCLUSIVE MODE");
    for (const [table, fields] of Object.entries(tables)) {
      if ((await target.query("SELECT 1 FROM " + table + " LIMIT 1")).rowCount) {
        throw new Error("Database đích đã có dữ liệu. Dừng để tránh ghi đè.");
      }
      const scoped = table !== "office_staff";
      const order = ["campus_profiles","campus_edits"].includes(table) ? " ORDER BY row_id" : "";
      // Đọc thời gian dưới dạng văn bản để giữ đủ micro giây của PostgreSQL.
      const columns = fields.replace(/\b(created_at|confirmed_at|checked_at)\b/g, "$1::text AS $1");
      const { rows } = await source.query(`SELECT ${columns} FROM ${table}` +
        (scoped ? " WHERE registry_id=$1" : "") + order, scoped ? [id] : []);
      if (table === "office_transcripts") {
        for (const row of rows) {
          const file = parseDocument(row.file);
          if (file.registryId !== id || file.fingerprint !== row.fingerprint || digestDocument(file) !== row.fingerprint) {
            throw new Error("Bảng điểm nguồn không khớp mã xác thực.");
          }
        }
      }
      const result = await target.query(`INSERT INTO ${table}(${fields})
        SELECT ${fields} FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb)`,[JSON.stringify(rows)]);
      if (result.rowCount !== rows.length) throw new Error("Số dòng đã sao chép không khớp.");
      totals[table] = result.rowCount;
    }
    await target.query("COMMIT");
    return totals;
  } catch (error) {
    await target.query("ROLLBACK");
    throw error;
  } finally {
    await source.query("ROLLBACK");
  }
}

// Chỉ nhận URL Neon qua biến môi trường cục bộ, không ghi tài khoản hoặc mật khẩu ra log.
async function migrate() {
  const url = new URL(process.env.NEON_DATABASE_URL);
  if (!url.hostname.endsWith(".neon.tech") || !["require","verify-full"].includes(url.searchParams.get("sslmode"))) {
    throw new Error("Cần URL PostgreSQL Neon có TLS.");
  }
  const { registryId } = JSON.parse(readFileSync(new URL("../../blockchain/sepolia-public.json", import.meta.url)));
  const source = new pg.Client({ connectionString:process.env.DATABASE_URL });
  const target = new pg.Client({ connectionString:url.href });
  try {
    await source.connect();
    await target.connect();
    console.log(await copyOffice(source,target,registryId));
  } finally {
    await Promise.allSettled([source.end(),target.end()]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  migrate().catch(error => {
    console.error("Không sao chép được dữ liệu.", error.code || "Kiểm tra cấu hình, dữ liệu nguồn và database đích trống.");
    process.exitCode = 1;
  });
}
