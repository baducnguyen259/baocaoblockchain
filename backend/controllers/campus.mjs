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
const key = (wallet, t) => hash(JSON.stringify([wallet,t.institution,t.studentId]));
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

  async function directory(issuer, only) {
    const rows = db.prepare("SELECT id,data,username FROM profiles WHERE issuer=?").all(issuer);
    const people = new Map(rows.filter(row => !only || row.id === only).map(row =>
      [row.id, { ...JSON.parse(row.data), username: row.username, files: [] }]));
    for (const file of await store.confirmed(registryId, issuer)) {
      const t = file.transcript;
      const id = key(issuer,t);
      if (only && id !== only) continue;
      if (!people.has(id)) people.set(id, { institution:t.institution, studentId:t.studentId,
        studentName:t.studentName, program:t.program, files: [] });
      const edit = db.prepare("SELECT * FROM edits WHERE fp=?").get(file.fingerprint);
      people.get(id).files.push({ file, edit });
    }
    return [...people.values()];
  }

  return async (req,res,staff,path) => {
    database();
    const ok = value => send(res,200,value);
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
      return ok((await directory(row.issuer,session.id))[0]);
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
    if (!staff || !await registry.canIssue(staff.wallet)) throw fail(403,"Cần quyền giảng viên.");
    const issuer = staff.wallet;
    if (req.method === "GET" && path === "students") return ok(await directory(issuer));
    if (req.method === "GET" && path === "queue") {
      return ok(db.prepare("SELECT value FROM proposals").all().map(row => JSON.parse(row.value)));
    }
    if (req.method !== "POST") throw fail(404,"Không tìm thấy.");
    const data = await readJson(req,16*1024*1024);
    if (path === "profile") {
      const profile = {};
      for (const field of fields) {
        const value = String(data[field] ?? "").trim();
        if ((!value && fields.indexOf(field)<4) || value.length > (field === "studentId" ? 32 : 100)) throw fail(400,"Thông tin sinh viên chưa hợp lệ.");
        profile[field] = value;
      }
      const id = key(issuer,profile);
      const old = db.prepare("SELECT * FROM profiles WHERE id=?").get(id);
      const username = data.disable ? null : data.username?.trim().toLowerCase() || old?.username || null;
      if (username && (!OFFICE_USER.test(username) || (!old?.password_hash && !data.password))) throw fail(400,"Cần tên đăng nhập 3–64 ký tự không dấu và mật khẩu.");
      if (data.password && (!username || typeof data.password !== "string" || data.password.length < 8 || data.password.length > 128)) throw fail(400,"Cần tài khoản và mật khẩu từ 8 đến 128 ký tự.");
      if (username && old?.username && username !== old.username && !data.password) throw fail(400,"Khi đổi tài khoản, hãy đặt mật khẩu mới.");
      const password = !username ? null : data.password ? await hashPassword(data.password) : old.password_hash;
      if (db.prepare("SELECT id FROM profiles WHERE username=? AND id<>?").get(username,id)) throw fail(409,"Tên đăng nhập đã tồn tại.");
      db.prepare("INSERT OR REPLACE INTO profiles VALUES(?,?,?,?,?)").run(id,issuer,JSON.stringify(profile),username,password);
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
      const id = files[0].fingerprint;
      if (BigInt((await registry.record(id)).issuer) !== 0n) throw fail(409,"Mã này đã phát hành.");
      if (data.previous) {
        if (files.length !== 1 || !data.reason?.trim() || data.reason.length > 500 ||
          (await registry.record(data.previous)).issuer !== issuer) throw fail(400,"Cần bản gốc và lý do đính chính.");
        db.prepare("INSERT OR IGNORE INTO edits VALUES(?,?,?,?)").run(id,data.previous,data.reason.trim(),staff.username);
      }
      if (data.dual) {
        const item = { id,issuer,files,previous:data.previous,reason:data.reason };
        db.prepare("INSERT OR IGNORE INTO proposals VALUES(?,?)").run(id,JSON.stringify(item));
      }
      return ok(null);
    }
    throw fail(404,"Không tìm thấy.");
  };
}
