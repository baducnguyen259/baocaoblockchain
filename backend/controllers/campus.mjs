import { campusFile, localCampus } from "../repositories/campus.mjs";
import { createHash } from "node:crypto";
import { createSession, sessionToken } from "../middlewares/session.mjs";
import { fail, send, readJson } from "../middlewares/http.mjs";
import { OFFICE_USER, hashPassword } from "../services/password.mjs";
import { validFiles } from "./documents.mjs";
import { orderedFiles, setCode, readSetCode } from "#shared/transcriptSet.js";
import { createTranscriptPdf } from "#shared/transcriptPdf.js";
import { transcriptPdf } from "../services/pdf.mjs";

/** Băm dữ liệu bằng SHA-256 và trả về chuỗi thập lục phân. */
const hash = value => createHash("sha256").update(value).digest("hex");
/** Ghép trường và mã sinh viên để phân biệt các hồ sơ trùng mã ở hai trường. */
const key = t => hash(JSON.stringify([t.institution,t.studentId]));
const fields = ["institution","studentId","studentName","program","className","faculty","cohort"];

/** Khởi tạo các chức năng quản lý hồ sơ, phiên sinh viên và bảng điểm cho một sổ. */
export function createCampus({ registry, store, registryId, origin, verificationOrigin = origin, demoCookie, campusPath }) {
  let local;
  // Chỉ mở SQLite khi chạy demo hoặc kiểm thử cục bộ.
  function database() {
    return store.campus ?? (local ??= localCampus(campusPath ?? campusFile(registryId, demoCookie && process.env.DEMO_DATA_DIR)));
  }
  const sessions = new Map();
  const student = createSession({ origin, demoCookie: "student_" + hash(registryId).slice(0,12),
    // Cho sinh viên dùng chung cơ chế đăng nhập mà không cần kiểm tra quyền phát hành trên chuỗi.
    registry: { canIssue: () => true }, store: {
      // Tra thông tin đăng nhập của sinh viên và dùng mã hồ sơ để nhận diện phiên.
      credentials: name => database().credentials(name),
      // Xóa các phiên hết hạn rồi lưu phiên mới cùng giá trị băm mật khẩu hiện tại.
      login(token, user, until) {
        for (const [key,session] of sessions) if (session.until <= Date.now()) sessions.delete(key);
        sessions.set(token, { id: user.wallet, until, password: user.password_hash });
        return true;
      }
    }
  });

  // Lấy tên khoa từ hồ sơ sinh viên, bỏ tên trống và sắp xếp theo tiếng Việt.
  async function faculties() {
    const names = (await database().profiles()).map(row => JSON.parse(row.data).faculty?.trim()).filter(Boolean);
    return [...new Set(names)].sort((a,b) => a.localeCompare(b,"vi"));
  }

  // Trả về các cặp trường và mã sinh viên thuộc khoa được phân công.
  async function facultyStudents(faculty) {
    if (!faculty) return [];
    return (await database().profiles()).map(row => JSON.parse(row.data))
      .filter(p => p.faculty === faculty).map(p => [p.institution, p.studentId]);
  }

  // Đối chiếu sinh viên một lần cho mỗi hồ sơ trong lô nhiều kỳ.
  async function checkStudents(staff, files) {
    const profiles = new Map();
    for (const { transcript: t } of files) {
      const id = key(t);
      if (!profiles.has(id)) {
        const row = await database().find(t.institution, t.studentId);
        profiles.set(id, row && JSON.parse(row.data));
      }
      const profile = profiles.get(id);
      if (!staff.faculty || profile?.faculty !== staff.faculty) throw fail(403,"Chỉ được nhập điểm cho sinh viên thuộc khoa được phân công.");
      if (profile.studentName !== t.studentName || profile.program !== t.program) throw fail(400,"Họ tên hoặc chương trình đào tạo không khớp hồ sơ sinh viên.");
    }
  }

  // Ghép hồ sơ với bảng điểm đã xác nhận và thông tin sửa điểm trong phạm vi người dùng được xem.
  async function directory(studentRow, teacher) {
    const rows = studentRow ? [studentRow] : await database().profiles();
    const edits = new Map((await database().edits()).map(edit => [edit.fp, edit]));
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
      const edit = edits.get(file.fingerprint);
      people.get(id).files.push({ file, edit });
    }
    return [...people.values()];
  }

  // Tìm bản sửa do cùng ví phát hành từ lúc cấp bản gốc đến khi thu hồi bản đó.
  async function issuedCorrection(previous, original, edits) {
    edits ??= await database().edits();
    for (const { fp, previous: source } of edits) {
      if (source !== previous) continue;
      const next = await registry.record(fp);
      if (next.issuer === original.issuer && next.issuedAt >= original.issuedAt &&
          (!original.revokedAt || next.issuedAt <= original.revokedAt)) return fp;
    }
  }

  // Xử lý các yêu cầu về hồ sơ và bảng điểm theo đường dẫn và quyền của người gọi.
  async function handle(req,res,staff,path) {
    const db = database();
    // Trả kết quả JSON với mã HTTP 200 cho yêu cầu hiện tại.
    const ok = value => send(res,200,value);
    if (req.method === "GET" && path === "corrections") {
      const previous = new URL(req.url, origin).searchParams.get("previous");
      if (!previous && !staff) return ok({});
      const edits = await db.edits();
      const originals = Map.groupBy(edits, edit => edit.previous);
      const links = {};
      for (const [id, replacements] of originals) {
        if (previous && previous !== id) continue;
        const original = await registry.record(id);
        if (!original.revokedAt && original.issuer !== staff?.wallet) continue;
        const fp = await issuedCorrection(id, original, replacements);
        if (fp) links[id] = fp;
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
      const row = session && await db.student(session.id);
      if (!row || session.until <= Date.now() || session.password !== row.password_hash) {
        sessions.delete(token);
        return ok(null);
      }
      return ok((await directory(row))[0]);
    }
    if (req.method === "POST" && path === "pdf-check") {
      const { digest } = await readJson(req);
      const match = await db.pdf(digest);
      if (!match) return ok(null);
      const fingerprints = readSetCode(match.fingerprint);
      return ok(fingerprints.length > 1 ? { fingerprints } : match);
    }
    if (req.method === "POST" && path === "pdf") {
      // Chỉ đăng ký mã băm của PDF do máy chủ dựng từ các tệp đã kiểm tra trên chuỗi.
      const input = await readJson(req, 10 * 1024 * 1024);
      const batch = Array.isArray(input);
      const files = validFiles(batch ? input : [input], registryId);
      let ordered;
      try { ordered = orderedFiles(files); } catch (error) { throw fail(400, error.message); }
      const records = await Promise.all(ordered.map(file => registry.record(file.fingerprint)));
      if (records.some(record => BigInt(record.issuer) === 0n || record.revokedAt)) {
        throw fail(409,"Bảng điểm chưa cấp hoặc hết hiệu lực.");
      }
      const code = setCode(ordered);
      const url = new URL(verificationOrigin);
      url.search = new URLSearchParams({ f: code, r: registryId });
      const bytes = batch
        ? Buffer.from(await (await createTranscriptPdf(ordered, url.href)).arrayBuffer())
        : await transcriptPdf(ordered[0], verificationOrigin);
      await db.addPdf(hash(bytes),code);
      return ok({ data: bytes.toString("base64") });
    }
    if (!staff?.wallet || !await registry.canIssue(staff.wallet)) throw fail(403,"Cần quyền giảng viên.");
    const issuer = staff.wallet;
    const admin = issuer === await registry.administrator();
    if (req.method === "GET" && path === "students") {
      if (!admin && !staff.faculty) return ok([]);
      return ok(await directory(null, admin ? null : staff));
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
      const old = await db.find(profile.institution,profile.studentId);
      const id = old?.id ?? key(profile);
      const username = data.disable ? null : data.username?.trim().toLowerCase() || old?.username || null;
      if (username && (!OFFICE_USER.test(username) || (!old?.password_hash && !data.password))) throw fail(400,"Cần tên đăng nhập 3–64 ký tự không dấu và mật khẩu.");
      if (data.password && (!username || typeof data.password !== "string" || data.password.length < 8 || data.password.length > 128)) throw fail(400,"Cần tài khoản và mật khẩu từ 8 đến 128 ký tự.");
      if (username && old?.username && username !== old.username && !data.password) throw fail(400,"Khi đổi tài khoản, hãy đặt mật khẩu mới.");
      const password = !username ? null : data.password ? await hashPassword(data.password) : old.password_hash;
      try {
        await db.save(id,issuer,JSON.stringify(profile),username,password);
      } catch (error) {
        if (error.code === "23505" || error.errcode === 2067) throw fail(409,"Tên đăng nhập đã tồn tại.");
        throw error;
      }
      return ok(null);
    }
    if (path === "prepare") {
      const files = validFiles(data.files,registryId);
      if (!admin) await checkStudents(staff,files);
      if (!data.previous) return ok(null);
      const id = files[0].fingerprint;
      if (BigInt((await registry.record(id)).issuer) !== 0n) throw fail(409,"Mã này đã phát hành.");
      if (files.length !== 1 || !data.reason?.trim() || data.reason.length > 500 ||
        !/^0x[0-9a-f]{64}$/.test(data.previous)) throw fail(400,"Cần bản gốc và lý do đính chính.");
      const original = await registry.record(data.previous);
      if (original.issuer !== issuer || original.revokedAt) throw fail(409,"Bản gốc không còn hiệu lực hoặc khác ví phát hành.");
      if (await issuedCorrection(data.previous, original)) {
        throw fail(409,"Đã cấp bản mới. Vào Nhật ký để hoàn tất thu hồi bản cũ.");
      }
      await db.addEdit(id,data.previous,data.reason.trim(),staff.username);
      return ok(null);
    }
    throw fail(404,"Không tìm thấy.");
  }
  return { handle, faculties, facultyStudents, checkStudents };
}
