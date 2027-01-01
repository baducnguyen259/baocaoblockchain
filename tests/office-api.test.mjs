import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Wallet } from "ethers";
import { Readable } from "node:stream";
import { test } from "node:test";
import { createOfficeApi } from "../backend/routes/office.mjs";
import { hashPassword } from "../backend/services/password.mjs";
import { createDocument } from "#shared/transcript.js";

const origin = "https://office.example";
const registryId = `0x${"11".repeat(32)}`;
const wallet = `0x${"22".repeat(20)}`;

test("Chỉ quản trị viên cập nhật người cấp, QR không lộ thông tin sinh viên hoặc tài khoản", async () => {
  const file = createDocument({
    institution: "Trường Đại học Điện lực", studentId: "SV01", studentName: "Nguyễn An", program: "CNTT",
    term: "Học kỳ 1", courses: [{ code: "IT01", title: "Toán", credits: 3, scoreHundredths: 850 }]
  }, registryId);
  const profile = { wallet, file, username: "admin", password_hash: "private" };
  const store = {
    session: token => ({ wallet: token.startsWith("a") ? wallet : "0x" + "33".repeat(20) }),
    saveIssuer(username, address, fullName, position) {
      if (username !== profile.username || address !== wallet) return false;
      Object.assign(profile, { fullName, position });
      return true;
    },
    issuerProfile: () => profile
  };
  const registry = { administrator: () => wallet, canIssue: () => true };
  const api = createOfficeApi({ store, registry, registryId, origin });
  const path = "/registrars/issuer";
  const data = { username: "admin", wallet, fullName: "Trần Bình", position: "Trưởng phòng" };
  const cookie = "__Host-office_session=" + "a".repeat(43);
  assert.equal((await request(api, path, { data })).status, 401);
  assert.equal((await request(api, path, { data, cookie: "__Host-office_session=" + "b".repeat(43) })).status, 403);
  assert.equal((await request(api, path, { cookie, data: { ...data, position: " " } })).status, 400);
  assert.equal((await request(api, path, { cookie, data: { ...data, username: "other" } })).status, 409);
  assert.equal((await request(api, path, { cookie, data })).status, 200);
  const lookup = "/issuer?fingerprint=" + file.fingerprint;
  assert.deepEqual((await request(api, lookup)).body, {
    wallet, fullName: data.fullName, position: data.position, institution: file.transcript.institution
  });
  assert.equal((await request(api, "/issuer?fingerprint=bad")).status, 400);
  assert.equal((await request(api, "/issuer?fingerprint=" + registryId)).body, null);
});

// Gửi yêu cầu HTTP giả lập đến API và thu lại trạng thái, tiêu đề và nội dung phản hồi.
async function request(api, url, { data, cookie, requestOrigin = origin, host } = {}) {
  const method = data === undefined ? "GET" : "POST";
  const stream = Readable.from(data === undefined ? [] : [Buffer.from(JSON.stringify(data))]);
  Object.assign(stream, { url, method, headers: {
    origin: requestOrigin,
    host,
    cookie,
    "content-type": "application/json"
  }, socket: { remoteAddress: "127.0.0.1" } });
  const headers = {};
  const response = {
    // Lưu tiêu đề phản hồi để kiểm tra cookie do API đặt.
    setHeader(name, value) { headers[name] = value; },
    // Ghi nhận mã trạng thái HTTP mà API trả về.
    writeHead(status) { this.status = status; },
    // Đọc nội dung JSON khi API kết thúc phản hồi.
    end(value) { this.body = JSON.parse(value); }
  };
  await api(stream, response);
  return { status: response.status, body: response.body, cookie: headers["Set-Cookie"] };
}

test("Đăng ký đúng mọi học kỳ trong PDF, từ chối tệp đổi nội dung và kỳ bị thu hồi", async () => {
  const files = ["HK2","HK1"].map(term => createDocument({
    institution:"Trường Đại học Điện lực", studentId:"SV1", studentName:"An", program:"CNTT", term,
    courses:[{ code:"HP1", title:"Toán", credits:2, scoreHundredths:800 }]
  }, registryId));
  let revoked;
  const api = createOfficeApi({ origin, registryId, campusPath:":memory:", store:{},
    registry:{ record: fp => ({ issuer:wallet, revokedAt: fp === revoked ? 1 : 0 }) } });
  // Tra mã đã đăng ký từ chính các byte người dùng tải về.
  const check = bytes => request(api, "/campus/pdf-check", { data:{ digest:createHash("sha256").update(bytes).digest("hex") } });
  for (const data of [files, [files[0]], files[0]]) {
    const pdf = await request(api, "/campus/pdf", { data });
    assert.equal(pdf.status, 200);
    const bytes = Buffer.from(pdf.body.data, "base64");
    assert.equal(bytes.subarray(0,4).toString(), "%PDF");
    assert.deepEqual((await check(bytes)).body, data === files
      ? { fingerprints:[files[1].fingerprint,files[0].fingerprint] } : { fingerprint:files[0].fingerprint });
    bytes[0] = 0;
    assert.equal((await check(bytes)).body, null);
  }
  revoked = files[1].fingerprint;
  assert.equal((await request(api, "/campus/pdf", { data:files })).status, 409);
  assert.equal((await request(api, "/campus/pdf", { data:[files[0],files[0]] })).status, 400);
});

test("Đính chính hai bước chỉ công khai liên kết cùng ví sau khi thu hồi bản cũ", async () => {
  const previous = "0x" + "55".repeat(32);
  const file = createDocument({ studentId:"SV1", studentName:"An", program:"IT", institution:"Trường", term:"HK1",
    courses:[{ code:"HP1", title:"Toán", credits:2, scoreHundredths:800 }] }, registryId);
  const old = { issuer:wallet, issuedAt:1n, revokedAt:0n };
  const next = { issuer:0n, issuedAt:2n, revokedAt:0n };
  const api = createOfficeApi({ origin, registryId, campusPath:":memory:",
    // Giả lập phiên đăng nhập của quản trị viên.
    store:{ session: () => ({ username:"admin", wallet }) },
    // Giả lập quyền quản trị và trả về bản gốc hoặc bản sửa theo mã tra cứu.
    registry:{ administrator: () => wallet, canIssue: () => true, record: fp => fp === previous ? old : next } });
  const staff = { cookie:"__Host-office_session=" + "a".repeat(43) };
  // Gửi bản sửa kèm mã bản gốc và lý do sửa điểm.
  const prepare = data => request(api, "/campus/prepare", { ...staff, data:{ previous, files:[data], reason:"Sửa điểm" } });
  // Lấy các liên kết thay thế theo phiên nhân viên hoặc theo mã bản gốc.
  const links = async options => (await request(api, "/campus/corrections" + (options ? "" : "?previous=" + previous), options)).body;
  assert.equal((await prepare(file)).status, 200);
  assert.deepEqual(await links(staff), {});
  next.issuer = wallet;
  assert.deepEqual(await links(), {});
  assert.deepEqual(await links(staff), { [previous]:file.fingerprint });
  assert.equal((await prepare(createDocument(file.transcript, registryId))).status, 409);
  old.revokedAt = 3n;
  next.issuedAt = 4n; // Bản sửa có thể được cấp sau khi bản cũ đã bị thu hồi.
  assert.deepEqual(await links(), { [previous]:file.fingerprint });
  next.issuer = "0x" + "66".repeat(20);
  assert.deepEqual(await links(), {});
});

test("only demo accepts localhost on its own host and port", async () => {
  const options = { origin: "http://127.0.0.1:5173", registryId };
  const demo = createOfficeApi({ ...options, demoCookie: "demo_session" });
  const local = { data: {}, host: "localhost:5173", requestOrigin: "http://localhost:5173" };
  assert.equal((await request(demo, "/logout", local)).status, 200);
  assert.equal((await request(createOfficeApi(options), "/logout", local)).status, 403);
  assert.equal((await request(demo, "/logout", { ...local, host: "127.0.0.1:5173" })).status, 403);
  for (const requestOrigin of ["http://localhost:5174", "http://localhost.example:5173", "null", ""]) {
    assert.equal((await request(demo, "/logout", { ...local, requestOrigin })).status, 403);
  }
});

test("registrars sign their own wallet link and require a separate administrator grant", async () => {
  const admin = `0x${"33".repeat(20)}`;
  const password = "test1234";
  const sessions = new Map([["a".repeat(43), { username: "admin", wallet: admin }]]);
  const cookie = `__Host-office_session=${"a".repeat(43)}`;
  const signer = Wallet.createRandom();
  let registrar;
  let allowed = false;
  const store = {
    // Trả về phiên với địa chỉ ví mới nhất của giảng viên.
    session(token) {
      const user = sessions.get(token);
      return user && user.username === registrar?.username ? { ...user, wallet: registrar.wallet } : user;
    },
    // Kiểm tra đúng tài khoản và chỉ cho liên kết ví một lần.
    linkWallet(username, address) {
      assert.equal(username, registrar.username);
      if (registrar.wallet) return false;
      registrar.wallet = address;
      return true;
    },
    // Tra thông tin đăng nhập của giảng viên vừa tạo.
    credentials: (username) => username === registrar?.username ? registrar : null,
    // Lưu phiên để dùng lại khi kiểm tra chữ ký liên kết ví.
    login(token, { username, wallet }) {
      sessions.set(token, { username, wallet });
      return true;
    },
    // Tạo giảng viên chưa có ví và từ chối lần tạo tiếp theo.
    createRegistrar(username, passwordHash, faculty) {
      if (registrar) return null;
      registrar = { username, wallet: null, faculty, password_hash: passwordHash };
      return { username, wallet: null, faculty };
    }
  };
  // Cho ví quản trị phát hành ngay, còn ví giảng viên phải chờ được cấp quyền.
  const registry = { administrator: () => admin, canIssue: (address) => address === admin || (allowed && address === signer.address) };
  const api = createOfficeApi({ store, registry, registryId, origin, campusPath: ":memory:" });
  const data = { username: "giaovu.cntt", password, faculty: "CNTT" };
  await request(api, "/campus/profile", { cookie, data: {
    studentId: "SV1", studentName: "An", program: "IT", institution: "A", faculty: "CNTT"
  } });
  assert.equal((await request(api, "/registrars", { data })).status, 401);
  for (const invalid of [{ faculty: undefined }, { faculty: "Unknown" }, { wallet: admin }, { wallet: "invalid" }, { password: "test123" }, { password: "x".repeat(257) }, { username: "x" }]) {
    assert.equal((await request(api, "/registrars", { cookie, data: { ...data, ...invalid } })).status, 400);
  }
  const created = await request(api, "/registrars", { cookie, data });
  assert.equal(created.status, 201);
  assert.deepEqual(created.body, { username: data.username, wallet: null, faculty: "CNTT" });
  assert.equal((await request(api, "/registrars", { cookie, data })).status, 409);
  const login = await request(api, "/login", { data });
  assert.equal(login.status, 200);
  assert.equal(login.body.pending, true);
  const registrarCookie = login.cookie.split(";")[0];
  const session = { cookie: registrarCookie };
  for (const path of ["/registrars", "/documents", "/campus/students"]) {
    assert.equal((await request(api, path, session)).status, 403);
  }
  // Gửi địa chỉ ví để lấy thông điệp hoặc gửi kèm chữ ký để xác nhận.
  const link = (wallet, signature) => request(api, "/wallet", { ...session, data: { wallet, signature } });
  assert.equal((await link(admin)).status, 400);
  const challenge = await link(signer.address);
  assert.equal(challenge.status, 200);
  const signature = await signer.signMessage(challenge.body.message);
  assert.equal((await link(wallet, signature)).status, 400);
  assert.equal((await link(signer.address, "invalid")).status, 400);
  const linked = await link(signer.address, signature);
  assert.equal(linked.body.wallet, signer.address);
  assert.equal(linked.body.pending, true);
  assert.equal((await link(signer.address, signature)).status, 409);
  assert.equal((await request(api, "/documents", session)).status, 403);
  assert.equal((await request(api, "/session", session)).body.pending, true);
  assert.equal((await request(api, "/login", { data })).body.pending, true);
  allowed = true;
  assert.deepEqual((await request(api, "/session", session)).body, { username: data.username, wallet: signer.address });
  assert.equal((await request(api, "/login", { data })).body.wallet, signer.address);
  assert.equal((await request(api, "/registrars", { cookie: registrarCookie })).status, 403);
  assert.equal((await request(api, "/registrars", { cookie: registrarCookie, data })).status, 403);
});

test("office requires a server session and confirms files only against the staff wallet on chain", async () => {
  const password = "test-password-for-office";
  const staff = { username: "office", wallet, password_hash: await hashPassword(password) };
  const sessions = new Map();
  const documents = new Map();
  let issuer = null;
  let confirmed = [];
  const store = {
    // Chỉ trả thông tin đăng nhập khi tên tài khoản khớp dữ liệu thử.
    credentials: async (username) => username === staff.username ? staff : null,
    // Lưu tài khoản và ví vào phiên giả lập sau khi đăng nhập.
    login: async (token) => { sessions.set(token, { username: staff.username, wallet }); return true; },
    // Tra phiên đã lưu bằng mã phiên trong yêu cầu.
    session: async (token) => sessions.get(token),
    // Xóa phiên để kiểm tra quyền truy cập sau khi đăng xuất.
    logout: async (token) => sessions.delete(token),
    // Kiểm tra ví gửi và lưu các tệp chờ xác nhận theo mã.
    stage: async (_id, account, files) => {
      assert.equal(account.wallet, wallet);
      for (const file of files) documents.set(file.fingerprint, file);
    },
    // Đọc tệp đã lưu từ bộ nhớ theo mã xác thực.
    document: async (_id, fingerprint) => documents.get(fingerprint),
    // Kiểm tra ví sở hữu và ghi lại các mã mà API cho phép xác nhận.
    targets: async (_id, owner, ids) => ids.filter(id => documents.has(id)).map(fingerprint => ({ fingerprint, state:"waiting" })),
    transition: async (_id, owner, entries) => {
      assert.equal(owner, wallet);
      confirmed = entries.filter(item => item.state === "confirmed").map(item => item.fp);
      return entries;
    }
  };
  // Giả lập ví quản trị có quyền cấp điểm và ví phát hành dùng để đối soát.
  const registry = { administrator: () => wallet, canIssue: async (owner) => owner === wallet, issuer: async () => issuer };
  const api = createOfficeApi({ store, registry, registryId, origin });
  const file = createDocument({
    studentId: "SV01", studentName: "Sinh viên", program: "Ngành", institution: "Trường", term: "HK1 (2024-2025)",
    courses: [{ code: "HP01", title: "Học phần", credits: 3, scoreHundredths: 800 }]
  }, registryId);
  const documentPath = `/documents/${file.fingerprint}`;
  const credentials = { username: staff.username, password };

  assert.equal((await request(api, documentPath)).status, 401);
  assert.equal((await request(api, "/login", { data: credentials, requestOrigin: "https://other.example" })).status, 403);
  assert.equal((await request(api, "/login", { data: { ...credentials, password: "incorrect" } })).status, 401);
  const login = await request(api, "/login", { data: credentials });
  assert.equal(login.status, 200);
  assert.deepEqual(login.body, { username: staff.username, wallet });
  assert.match(login.cookie, /^__Host-office_session=.*HttpOnly; SameSite=Strict; Secure$/);
  const cookie = login.cookie.split(";")[0];

  assert.equal((await request(api, "/documents", { data: [{ ...file, fingerprint: registryId }], cookie })).status, 400);
  assert.equal((await request(api, "/documents", { data: [file], cookie })).status, 200);
  assert.equal((await request(api, documentPath)).status, 401);
  assert.deepEqual((await request(api, documentPath, { cookie })).body, file);
  const check = { data: { fingerprints: [file.fingerprint] }, cookie };
  issuer = `0x${"33".repeat(20)}`;
  assert.equal((await request(api, "/confirm", check)).body.confirmed, 0);
  assert.deepEqual(confirmed, []);
  issuer = wallet;
  assert.equal((await request(api, "/confirm", check)).body.confirmed, 1);
  assert.deepEqual(confirmed, [file.fingerprint]);

  assert.equal((await request(api, "/logout", { data: {}, cookie })).status, 200);
  assert.equal((await request(api, documentPath, { cookie })).status, 401);
});

test("student sessions see only their own records and lose access when disabled", async () => {
  const profile = { studentId:"SV01", studentName:"Sinh viên", program:"Ngành", institution:"Trường" };
  const files = ["SV01","SV02"].map(studentId => createDocument({
    ...profile, studentId, term:"HK1", courses:[{code:"HP1",title:"Toán",credits:3,scoreHundredths:800}]
  }, registryId));
  const staff = "a".repeat(43);
  const cookie = "__Host-office_session=" + staff;
  const store = {
    // Chỉ công nhận mã phiên nhân viên đã chuẩn bị cho bài kiểm thử.
    session: token => token === staff ? { wallet } : null,
    // Cung cấp bảng điểm của hai sinh viên để kiểm tra giới hạn truy cập.
    confirmed: () => files
  };
  const api = createOfficeApi({ store, origin, registryId, campusPath:":memory:",
    // Giả lập sổ cho phép ví quản trị phát hành bảng điểm.
    registry: { administrator: () => wallet, canIssue: () => true } });
  const credentials = { username:"sv01", password:"password-test" };
  assert.equal((await request(api,"/campus/profile",{data:profile})).status,403);
  assert.equal((await request(api,"/campus/profile",{cookie,data:{...profile,...credentials}})).status,200);
  const login = await request(api,"/campus/login",{data:credentials});
  const student = { cookie:login.cookie.split(";")[0] };
  assert.equal((await request(api,"/campus/students",student)).status,403);
  const me = await request(api,"/campus/me",student);
  assert.equal(me.body.files.length,1);
  assert.equal(me.body.files[0].file.fingerprint,files[0].fingerprint);
  assert.equal((await request(api,"/campus/profile",{cookie,data:{...profile,disable:true}})).status,200);
  assert.equal((await request(api,"/campus/me",student)).body,null);
});

test("lecturers can read all grades in their faculty without editing profiles or reading another faculty", async () => {
  const teacherWallet = "0x" + "33".repeat(20);
  const admin = { cookie: "__Host-office_session=" + "a".repeat(43) };
  const teacher = { cookie: "__Host-office_session=" + "b".repeat(43) };
  const profile = { institution: "Trường A", studentId: "SV01", studentName: "An", program: "IT", faculty: "CNTT" };
  const different = { ...profile, institution: "Trường B", faculty: "Điện" };
  // Tạo bảng điểm theo học kỳ từ hồ sơ mẫu, bỏ trường khoa khỏi nội dung tệp.
  const make = ({ faculty, ...info },term) => createDocument({
    ...info, term, courses: [{ code: "HP1", title: "Toán", credits: 3, scoreHundredths: 800 }]
  }, registryId);
  const files = [make(profile,"HK1"), make(profile,"HK2"), make(different,"HK3")];
  // Kiểm tra cặp trường và mã sinh viên có thuộc phạm vi được phép xem hay không.
  const inScope = (scope, { transcript: t }) => scope === null || scope.some(([school, id]) =>
    school === t.institution && id === t.studentId);
  const lecturer = { username:"teacher", wallet:teacherWallet, faculty:null };
  const store = {
    // Chọn vai trò quản trị viên hoặc giảng viên theo tiền tố mã phiên.
    session: token => token.startsWith("a") ? { username:"admin", wallet } : lecturer,
    // Trả về giảng viên đang được kiểm tra quyền theo khoa.
    registrars: () => [lecturer],
    // Mô phỏng việc gán hoặc gỡ khoa khi thông tin cũ còn khớp.
    assignFaculty(username, faculty, adminWallet, previous) {
      if (lecturer.wallet === adminWallet || username !== lecturer.username || lecturer.faculty !== previous) return false;
      lecturer.faculty = faculty;
      return true;
    },
    // Cung cấp toàn bộ tệp mẫu để kiểm tra cách API lọc hồ sơ theo khoa.
    confirmed: () => files,
    // Chỉ liệt kê mã xác thực của sinh viên trong phạm vi được xem.
    list: (id, before, scope) => files.filter(file => inScope(scope, file)).map(({ fingerprint }) => ({ fingerprint })),
    // Tra một tệp theo mã trong phạm vi sinh viên được phép xem.
    document: (id, fp, scope) => files.find(file => file.fingerprint === fp && inScope(scope, file)),
    // Bỏ qua bước ghi tệp vì bài kiểm thử chỉ kiểm tra quyền nhập điểm.
    stage: () => {}
  };
  const api = createOfficeApi({ store, origin, registryId, campusPath: ":memory:",
    // Giả lập sổ cho phép phát hành và trả về ví rỗng cho mã chưa được cấp.
    registry: { administrator: () => wallet, canIssue: () => true, record: () => ({ issuer: 0n }) } });
  // Gửi dữ liệu bằng phương thức POST với phiên của vai trò cần kiểm tra.
  const post = (session, path, data) => request(api, path, { ...session, data });
  // Lưu hồ sơ sinh viên bằng phiên được chỉ định.
  const save = (session, data) => post(session, "/campus/profile", data);
  for (const data of [profile, different, { ...profile, studentId:"SV02" }]) {
    assert.equal((await save(admin, data)).status, 200);
  }
  // Lấy danh sách sinh viên mà người dùng hiện tại được phép xem.
  const students = async user => (await request(api, "/campus/students", user)).body;
  assert.deepEqual(await students(teacher), []);
  assert.deepEqual((await request(api, "/documents", teacher)).body.rows, []);
  assert.equal((await request(api, "/documents/" + files[0].fingerprint, teacher)).status, 404);
  const assign = { username: "teacher", faculty: "CNTT" };
  assert.equal((await post(teacher, "/registrars/faculty", assign)).status, 403);
  assert.equal((await post(admin, "/registrars/faculty", assign)).status, 200);
  assert.equal((await save(teacher, { ...profile, studentId:"SV03" })).status, 403);
  assert.equal((await save(teacher, { ...profile, disable:true })).status, 403);
  const visible = await students(teacher);
  assert.deepEqual(visible.map(p => p.studentId), ["SV01","SV02"]);
  assert.equal(visible[0].username, undefined);
  assert.deepEqual(visible[0].files.map(f => f.file.transcript.term), ["HK1","HK2"]);
  assert.equal((await students(admin))[0].files.length, 2);
  assert.equal((await request(api, "/documents", teacher)).body.rows.length, 2);
  assert.equal((await request(api, "/documents", admin)).body.rows.length, 3);
  const path = "/documents/" + files[0].fingerprint;
  assert.equal((await request(api, path, teacher)).status, 200);
  assert.equal((await request(api, "/documents/" + files[2].fingerprint, teacher)).status, 404);
  assert.equal((await request(api, path, admin)).status, 200);
  assert.equal((await post(teacher, "/documents", [files[1]])).status, 200);
  assert.equal((await post(teacher, "/documents", [files[1],files[2]])).status, 403);
  assert.equal((await post(teacher, "/campus/prepare", { files:[files[2]] })).status, 403);
  assert.equal((await post(admin, "/campus/prepare", { files:[files[0]] })).status, 200);
  assert.equal((await request(api, "/campus/queue", teacher)).status, 404);
  const remove = { username: "teacher", faculty: null, previousFaculty: "CNTT" };
  assert.equal((await post(teacher, "/registrars/faculty", remove)).status, 403);
  assert.equal((await post(admin, "/registrars/faculty", { ...remove, previousFaculty:"Điện" })).status, 409);
  assert.equal((await post(teacher, "/campus/prepare", { files:[files[1]] })).status, 200);
  assert.equal((await post(admin, "/registrars/faculty", remove)).status, 200);
  assert.equal(lecturer.wallet, teacherWallet);
  assert.deepEqual(await students(teacher), []);
  assert.equal((await post(admin, "/campus/finalize", {})).status, 404);
  assert.equal((await request(api, path, teacher)).status, 404);
  assert.equal((await post(teacher, "/documents", [files[1]])).status, 403);
  assert.equal((await post(admin, "/registrars/faculty", assign)).status, 200);
  assert.equal((await request(api, path, teacher)).status, 200);
  assert.equal((await save(admin, { ...profile, faculty: "Điện" })).status, 200);
  assert.equal((await request(api, path, teacher)).status, 404);
  assert.deepEqual((await request(api, "/documents", teacher)).body.rows, []);
  assert.deepEqual((await students(teacher)).map(p => p.studentId), ["SV02"]);
});
