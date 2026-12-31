import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Tìm đúng SQLite theo mã sổ, kể cả khi chạy demo trong thư mục tạm.
export function campusFile(registryId, dir) {
  const name = createHash("sha256").update(registryId).digest("hex");
  return resolve(dir || fileURLToPath(new URL("../../database/", import.meta.url)), "campus-" + name + ".sqlite");
}

// Dùng dữ liệu cục bộ cho Hardhat và các bài kiểm thử không có PostgreSQL.
export function localCampus(path) {
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY, issuer TEXT, data TEXT, username TEXT UNIQUE, password_hash TEXT);
    CREATE TABLE IF NOT EXISTS pdf(digest TEXT PRIMARY KEY, fingerprint TEXT);
    CREATE TABLE IF NOT EXISTS edits(fp TEXT PRIMARY KEY, previous TEXT, reason TEXT, operator TEXT);`);
  return {
    // Tra tài khoản và hồ sơ của phiên sinh viên.
    credentials: name => db.prepare("SELECT id AS wallet, username, password_hash FROM profiles WHERE username=?").get(name),
    student: id => db.prepare("SELECT * FROM profiles WHERE id=?").get(id),
    profiles: () => db.prepare("SELECT data,username FROM profiles ORDER BY rowid").all(),
    // Ưu tiên hồ sơ mới nhất nếu dữ liệu cũ có nhiều khóa cho cùng mã sinh viên.
    find: (school, id) => db.prepare(`SELECT * FROM profiles WHERE json_extract(data,'$.institution')=?
      AND json_extract(data,'$.studentId')=? ORDER BY rowid DESC LIMIT 1`).get(school,id),
    // Giữ nguyên khóa hồ sơ khi cập nhật thông tin và mật khẩu.
    save: (id,issuer,data,username,password) => db.prepare(`INSERT INTO profiles VALUES(?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET data=excluded.data, username=excluded.username, password_hash=excluded.password_hash`)
      .run(id,issuer,data,username,password),
    // Tra lịch sử sửa và mã PDF của sổ demo.
    edits: () => db.prepare("SELECT * FROM edits ORDER BY rowid").all(),
    addEdit: (...values) => db.prepare("INSERT OR IGNORE INTO edits VALUES(?,?,?,?)").run(...values),
    pdf: digest => db.prepare("SELECT fingerprint FROM pdf WHERE digest=?").get(digest),
    addPdf: (digest,code) => db.prepare("INSERT OR IGNORE INTO pdf VALUES(?,?)").run(digest,code)
  };
}

// Mọi truy vấn PostgreSQL đều gắn mã sổ từ cấu hình máy chủ.
export function postgresCampus(db, registryId) {
  // Đặt mã sổ ở tham số đầu tiên trước các giá trị do người dùng nhập.
  const rows = async (sql, ...args) => (await db.query(sql, [registryId, ...args])).rows;
  // Lấy một dòng nếu tìm thấy hồ sơ tương ứng.
  const one = async (...args) => (await rows(...args))[0];
  return {
    // Tra tài khoản và phiên trong đúng sổ đang mở.
    credentials: name => one("SELECT id AS wallet, username, password_hash FROM campus_profiles WHERE registry_id=$1 AND username=$2",name),
    student: id => one("SELECT data::text, username, password_hash FROM campus_profiles WHERE registry_id=$1 AND id=$2",id),
    profiles: () => rows("SELECT data::text, username FROM campus_profiles WHERE registry_id=$1 ORDER BY row_id"),
    // Tìm theo cặp trường và mã sinh viên như dữ liệu SQLite gốc.
    find: (school,id) => one(`SELECT id, data::text, username, password_hash FROM campus_profiles
      WHERE registry_id=$1 AND data->>'institution'=$2 AND data->>'studentId'=$3 ORDER BY row_id DESC LIMIT 1`,school,id),
    // Cập nhật cùng hồ sơ, không ghi đè tài khoản trùng tên của sinh viên khác.
    save: (...values) => rows(`INSERT INTO campus_profiles(registry_id,id,issuer,data,username,password_hash)
      VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(registry_id,id) DO UPDATE SET
      data=excluded.data, username=excluded.username, password_hash=excluded.password_hash`,...values),
    // Giữ thứ tự yêu cầu đính chính và cho phép đăng ký lại cùng một PDF.
    edits: () => rows("SELECT fp,previous,reason,operator FROM campus_edits WHERE registry_id=$1 ORDER BY row_id"),
    addEdit: (...values) => rows(`INSERT INTO campus_edits(registry_id,fp,previous,reason,operator)
      VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,...values),
    pdf: digest => one("SELECT fingerprint FROM campus_pdf WHERE registry_id=$1 AND digest=$2",digest),
    addPdf: (digest,code) => rows("INSERT INTO campus_pdf VALUES($1,$2,$3) ON CONFLICT DO NOTHING",digest,code)
  };
}

// Nhập SQLite đúng một lần cho mỗi sổ. Nếu lỗi, hoàn tác cả dữ liệu và dấu mốc nhập.
export async function importCampus(pool, registryId, path = campusFile(registryId)) {
  if (!existsSync(path)) return;
  const client = await pool.connect();
  let source;
  try {
    await client.query("BEGIN");
    const { rowCount } = await client.query("INSERT INTO campus_imports(registry_id) VALUES($1) ON CONFLICT DO NOTHING", [registryId]);
    if (rowCount) {
      source = new DatabaseSync(path, { readOnly:true });
      source.exec("BEGIN");
      for (const [table, columns] of [["profiles","id,issuer,data,username,password_hash"],
        ["edits","fp,previous,reason,operator"], ["pdf","digest,fingerprint"]]) {
        const fields = columns.split(",");
        const params = fields.map((_, i) => "$" + (i + 2)).join(",");
        for (const row of source.prepare(`SELECT ${columns} FROM ${table} ORDER BY rowid`).iterate()) {
          await client.query(`INSERT INTO campus_${table}(registry_id,${columns}) VALUES($1,${params})`,
            [registryId, ...fields.map(field => row[field])]);
        }
      }
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    source?.close();
    client.release();
  }
}
