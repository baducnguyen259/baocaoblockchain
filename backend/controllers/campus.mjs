import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createSession, sessionToken } from "../middlewares/session.mjs";
import { fail, send, readJson } from "../middlewares/http.mjs";
import { OFFICE_USER, hashPassword } from "../services/password.mjs";
import { validFiles } from "./documents.mjs";
import { transcriptPdf } from "../services/pdf.mjs";

const hash = value => createHash("sha256").update(value).digest("hex");
const key = t => hash(JSON.stringify([t.institution,t.studentId]));
const fields = ["institution","studentId","studentName","program","className","faculty","cohort"];

export function createCampus({ registry, store, registryId, origin, demoCookie, campusPath }) {
  let db;
  function database() {
    if (!db) {
      const dir = (demoCookie && process.env.DEMO_DATA_DIR) || fileURLToPath(new URL("../../database/", import.meta.url));
      db = new DatabaseSync(campusPath ?? resolve(dir, "campus-" + hash(registryId) + ".sqlite"));
      db.exec(`CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY, issuer TEXT, data TEXT, username TEXT UNIQUE, password_hash TEXT);
        CREATE TABLE IF NOT EXISTS pdf(digest TEXT PRIMARY KEY, fingerprint TEXT);
        CREATE TABLE IF NOT EXISTS edits(fp TEXT PRIMARY KEY, previous TEXT, reason TEXT, operator TEXT);
        CREATE TABLE IF NOT EXISTS proposals(id TEXT PRIMARY KEY, value TEXT);`);
    }
    return db;
  }
  const sessions = new Map();
  const student = createSession({ origin, demoCookie: "student_" + hash(registryId).slice(0,12),
    registry: { canIssue: () => true }, store: {
      credentials: name => database().prepare("SELECT id AS wallet,username,password_hash FROM profiles WHERE username=?").get(name),
      login(token, user, until) {
        for (const [key,session] of sessions) if (session.until <= Date.now()) sessions.delete(key);
        sessions.set(token, { id: user.wallet, until, password: user.password_hash });
        return true;
      }
    }
  });

  function faculties() {
    return database().prepare(`SELECT DISTINCT trim(json_extract(data,'$.faculty')) AS faculty
      FROM profiles WHERE trim(json_extract(data,'$.faculty')) <> ''`).all()
      .map(row => row.faculty).sort((a,b) => a.localeCompare(b,"vi"));
  }

  function facultyStudents(faculty) {
    if (!faculty) return [];
    return database().prepare(`SELECT json_extract(data,'$.institution') AS institution,
      json_extract(data,'$.studentId') AS studentId FROM profiles WHERE json_extract(data,'$.faculty')=?`)
      .all(faculty).map(row => [row.institution, row.studentId]);
  }

  function checkStudents(staff, files) {
    const lookup = database().prepare(`SELECT data FROM profiles WHERE json_extract(data,'$.institution')=?
      AND json_extract(data,'$.studentId')=? ORDER BY rowid DESC LIMIT 1`);
    for (const { transcript: t } of files) {
      const row = lookup.get(t.institution,t.studentId);
      const profile = row && JSON.parse(row.data);
      if (!staff.faculty || profile?.faculty !== staff.faculty) throw fail(403,"Chỉ được nhập điểm cho sinh viên thuộc khoa được phân công.");
      if (profile.studentName !== t.studentName || profile.program !== t.program) throw fail(400,"Họ tên hoặc chương trình đào tạo không khớp hồ sơ sinh viên.");
    }
  }

  async function directory(studentRow, teacher) {
    const rows = studentRow ? [studentRow] : db.prepare("SELECT data,username FROM profiles ORDER BY rowid").all();
    const people = new Map();
    for (const row of rows) {
      const profile = JSON.parse(row.data);
      if (teacher && profile.faculty !== teacher.faculty) continue;
      people.set(key(profile), { ...profile, username: teacher ? undefined : row.username, files: [] });
    }
    const scope = studentRow || teacher ? [...people.values()].map(p => [p.institution, p.studentId]) : null;
    for (const file of await store.confirmed(registryId, scope)) {
      const t = file.transcript;
      const id = key(t);
      if ((studentRow || teacher) && !people.has(id)) continue;
      if (!people.has(id)) people.set(id, { institution:t.institution, studentId:t.studentId,
        studentName:t.studentName, program:t.program, files: [] });
      const edit = db.prepare("SELECT * FROM edits WHERE fp=?").get(file.fingerprint);
      people.get(id).files.push({ file, edit });
    }
    return [...people.values()];
  }

  async function issuedCorrection(previous, original) {
    const edits = db.prepare("SELECT fp FROM edits WHERE previous=? ORDER BY rowid").all(previous);
    for (const { fp } of edits) {
      const next = await registry.record(fp);
      if (next.issuer === original.issuer && next.issuedAt >= original.issuedAt &&
          (!original.revokedAt || next.issuedAt <= original.revokedAt)) return fp;
    }
  }

  async function handle(req,res,staff,path) {
    database();
    const ok = value => send(res,200,value);
    if (req.method === "GET" && path === "corrections") {
      const previous = new URL(req.url, origin).searchParams.get("previous");
      const rows = previous || !staff
        ? db.prepare("SELECT DISTINCT previous FROM edits WHERE previous=?").all(previous)
        : db.prepare("SELECT DISTINCT previous FROM edits").all();
      const links = {};
      for (const row of rows) {
        const original = await registry.record(row.previous);
        if (!original.revokedAt && original.issuer !== staff?.wallet) continue;
        const fp = await issuedCorrection(row.previous, original);
        if (fp) links[row.previous] = fp;
      }
      return ok(links);
    }
    if (req.method === "POST" && path === "login") return student.login(req,res);
    if (path === "me" || path === "logout") {
      const token = sessionToken(req,student.cookie);
      if (req.method === "POST" && path === "logout") {
        sessions.delete(token);
        student.setCookie(res,"",0);
        return ok(null);
      }
      const session = sessions.get(token);
      const row = session && db.prepare("SELECT * FROM profiles WHERE id=?").get(session.id);
      if (!row || session.until <= Date.now() || session.password !== row.password_hash) {
        sessions.delete(token);
        return ok(null);
      }
      return ok((await directory(row))[0]);
    }
    if (req.method === "POST" && path === "pdf-check") {
      const { digest } = await readJson(req);
      return ok(db.prepare("SELECT fingerprint FROM pdf WHERE digest=?").get(digest) ?? null);
    }
    if (req.method === "POST" && path === "pdf") {
      const [file] = validFiles([await readJson(req, 300000)], registryId);
      const record = await registry.record(file.fingerprint);
      if (BigInt(record.issuer) === 0n || record.revokedAt) throw fail(409,"Bảng điểm chưa cấp hoặc hết hiệu lực.");
      const bytes = await transcriptPdf(file,origin);
      db.prepare("INSERT OR IGNORE INTO pdf VALUES(?,?)").run(hash(bytes),file.fingerprint);
      return ok({ data: bytes.toString("base64") });
    }
    if (!staff?.wallet || !await registry.canIssue(staff.wallet)) throw fail(403,"Cần quyền giảng viên.");
    const issuer = staff.wallet;
    const admin = issuer === await registry.administrator();
    if (req.method === "GET" && path === "students") {
      if (!admin && !staff.faculty) return ok([]);
      return ok(await directory(null, admin ? null : staff));
    }
    if (req.method === "GET" && path === "queue") {
      const proposals = db.prepare("SELECT value FROM proposals").all().map(row => JSON.parse(row.value));
      if (admin) return ok(proposals);
      const students = new Set(facultyStudents(staff.faculty).map(([institution,studentId]) => key({ institution,studentId })));
      return ok(proposals.filter(item => item.issuer === issuer && item.files.every(file => students.has(key(file.transcript)))));
    }
    if (req.method !== "POST") throw fail(404,"Không tìm thấy.");
    const data = await readJson(req,16*1024*1024);
    if (path === "profile") {
      if (!admin) throw fail(403,"Chỉ Phòng đào tạo được thêm hoặc sửa hồ sơ sinh viên.");
      const profile = {};
      for (const field of fields) {
        const value = String(data[field] ?? "").trim();
        if ((!value && fields.indexOf(field)<4) || value.length > (field === "studentId" ? 32 : 100)) throw fail(400,"Thông tin sinh viên chưa hợp lệ.");
        profile[field] = value;
      }
      // Giữ nguyên ID và tài khoản của hồ sơ cũ có khóa gắn với ví.
      const old = db.prepare(`SELECT * FROM profiles
        WHERE json_extract(data,'$.institution')=? AND json_extract(data,'$.studentId')=?
        ORDER BY rowid DESC LIMIT 1`).get(profile.institution,profile.studentId);
      const id = old?.id ?? key(profile);
      const username = data.disable ? null : data.username?.trim().toLowerCase() || old?.username || null;
      if (username && (!OFFICE_USER.test(username) || (!old?.password_hash && !data.password))) throw fail(400,"Cần tên đăng nhập 3–64 ký tự không dấu và mật khẩu.");
      if (data.password && (!username || typeof data.password !== "string" || data.password.length < 8 || data.password.length > 128)) throw fail(400,"Cần tài khoản và mật khẩu từ 8 đến 128 ký tự.");
      if (username && old?.username && username !== old.username && !data.password) throw fail(400,"Khi đổi tài khoản, hãy đặt mật khẩu mới.");
      const password = !username ? null : data.password ? await hashPassword(data.password) : old.password_hash;
      if (db.prepare("SELECT id FROM profiles WHERE username=? AND id<>?").get(username,id)) throw fail(409,"Tên đăng nhập đã tồn tại.");
      db.prepare(`INSERT INTO profiles VALUES(?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET data=excluded.data, username=excluded.username, password_hash=excluded.password_hash`)
        .run(id,issuer,JSON.stringify(profile),username,password);
      return ok(null);
    }
    if (path === "finalize") {
      const row = db.prepare("SELECT value FROM proposals WHERE id=?").get(data.id);
      if (!row) return ok(null);
      const item = JSON.parse(row.value);
      const fps = item.files.map(f => f.fingerprint);
      for (const fp of fps) {
        if ((await registry.record(fp)).issuer !== item.issuer) throw fail(409,"Chưa được xác nhận.");
      }
      await store.confirm(registryId,item.issuer,fps,item.files);
      db.prepare("DELETE FROM proposals WHERE id=?").run(data.id);
      return ok(null);
    }
    if (path === "prepare") {
      const files = validFiles(data.files,registryId);
      if (!admin) checkStudents(staff,files);
      if (!data.dual && !data.previous) return ok(null);
      const id = files[0].fingerprint;
      if (BigInt((await registry.record(id)).issuer) !== 0n) throw fail(409,"Mã này đã phát hành.");
      if (data.previous) {
        if (files.length !== 1 || !data.reason?.trim() || data.reason.length > 500 ||
          !/^0x[0-9a-f]{64}$/.test(data.previous)) throw fail(400,"Cần bản gốc và lý do đính chính.");
        const original = await registry.record(data.previous);
        if (original.issuer !== issuer || original.revokedAt) throw fail(409,"Bản gốc không còn hiệu lực hoặc khác ví phát hành.");
        if (await issuedCorrection(data.previous, original)) {
          throw fail(409,"Đã cấp bản mới. Vào Nhật ký để hoàn tất thu hồi bản cũ.");
        }
        db.prepare("INSERT OR IGNORE INTO edits VALUES(?,?,?,?)").run(id,data.previous,data.reason.trim(),staff.username);
      }
      if (data.dual) {
        const item = { id,issuer,files,previous:data.previous,reason:data.reason };
        db.prepare("INSERT OR IGNORE INTO proposals VALUES(?,?)").run(id,JSON.stringify(item));
      }
      return ok(null);
    }
    throw fail(404,"Không tìm thấy.");
  }
  return { handle, faculties, facultyStudents, checkStudents };
}
