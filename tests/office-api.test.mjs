import assert from "node:assert/strict";
import { Wallet } from "ethers";
import { Readable } from "node:stream";
import { test } from "node:test";
import { createOfficeApi } from "../backend/routes/office.mjs";
import { hashPassword } from "../backend/services/password.mjs";
import { createDocument } from "#shared/transcript.js";

const origin = "https://office.example";
const registryId = `0x${"11".repeat(32)}`;
const wallet = `0x${"22".repeat(20)}`;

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
    setHeader(name, value) { headers[name] = value; },
    writeHead(status) { this.status = status; },
    end(value) { this.body = JSON.parse(value); }
  };
  await api(stream, response);
  return { status: response.status, body: response.body, cookie: headers["Set-Cookie"] };
}

test("Đính chính hai bước chỉ công khai liên kết cùng ví sau khi thu hồi bản cũ", async () => {
  const previous = "0x" + "55".repeat(32);
  const file = createDocument({ studentId:"SV1", studentName:"An", program:"IT", institution:"Trường", term:"HK1",
    courses:[{ code:"HP1", title:"Toán", credits:2, scoreHundredths:800 }] }, registryId);
  const old = { issuer:wallet, issuedAt:1n, revokedAt:0n };
  const next = { issuer:0n, issuedAt:2n, revokedAt:0n };
  const api = createOfficeApi({ origin, registryId, campusPath:":memory:",
    store:{ session: () => ({ username:"admin", wallet }) },
    registry:{ administrator: () => wallet, canIssue: () => true, record: fp => fp === previous ? old : next } });
  const staff = { cookie:"__Host-office_session=" + "a".repeat(43) };
  const prepare = data => request(api, "/campus/prepare", { ...staff, data:{ previous, files:[data], reason:"Sửa điểm" } });
  const links = async options => (await request(api, "/campus/corrections" + (options ? "" : "?previous=" + previous), options)).body;
  assert.equal((await prepare(file)).status, 200);
  assert.deepEqual(await links(staff), {});
  next.issuer = wallet;
  assert.deepEqual(await links(), {});
  assert.deepEqual(await links(staff), { [previous]:file.fingerprint });
  assert.equal((await prepare(createDocument(file.transcript, registryId))).status, 409);
  old.revokedAt = 3n;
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
    session(token) {
      const user = sessions.get(token);
      return user && user.username === registrar?.username ? { ...user, wallet: registrar.wallet } : user;
    },
    linkWallet(username, address) {
      assert.equal(username, registrar.username);
      if (registrar.wallet) return false;
      registrar.wallet = address;
      return true;
    },
    credentials: (username) => username === registrar?.username ? registrar : null,
    login(token, { username, wallet }) {
      sessions.set(token, { username, wallet });
      return true;
    },
    createRegistrar(username, passwordHash, faculty) {
      if (registrar) return null;
      registrar = { username, wallet: null, faculty, password_hash: passwordHash };
      return { username, wallet: null, faculty };
    }
  };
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
    credentials: async (username) => username === staff.username ? staff : null,
    login: async (token) => { sessions.set(token, { username: staff.username, wallet }); return true; },
    session: async (token) => sessions.get(token),
    logout: async (token) => sessions.delete(token),
    stage: async (_id, account, files) => {
      assert.equal(account.wallet, wallet);
      for (const file of files) documents.set(file.fingerprint, file);
    },
    document: async (_id, fingerprint) => documents.get(fingerprint),
    confirm: async (_id, owner, fingerprints) => {
      assert.equal(owner, wallet);
      confirmed = fingerprints;
    }
  };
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
    session: token => token === staff ? { wallet } : null,
    confirmed: () => files
  };
  const api = createOfficeApi({ store, origin, registryId, campusPath:":memory:",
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
  const make = ({ faculty, ...info },term) => createDocument({
    ...info, term, courses: [{ code: "HP1", title: "Toán", credits: 3, scoreHundredths: 800 }]
  }, registryId);
  const files = [make(profile,"HK1"), make(profile,"HK2"), make(different,"HK3")];
  const inScope = (scope, { transcript: t }) => scope === null || scope.some(([school, id]) =>
    school === t.institution && id === t.studentId);
  const lecturer = { username:"teacher", wallet:teacherWallet, faculty:null };
  const store = {
    session: token => token.startsWith("a") ? { username:"admin", wallet } : lecturer,
    registrars: () => [lecturer],
    assignFaculty(username, faculty, adminWallet, previous) {
      if (lecturer.wallet === adminWallet || username !== lecturer.username || lecturer.faculty !== previous) return false;
      lecturer.faculty = faculty;
      return true;
    },
    confirmed: () => files,
    list: (id, before, scope) => files.filter(file => inScope(scope, file)).map(({ fingerprint }) => ({ fingerprint })),
    document: (id, fp, scope) => files.find(file => file.fingerprint === fp && inScope(scope, file)),
    stage: () => {}
  };
  const api = createOfficeApi({ store, origin, registryId, campusPath: ":memory:",
    registry: { administrator: () => wallet, canIssue: () => true, record: () => ({ issuer: 0n }) } });
  const post = (session, path, data) => request(api, path, { ...session, data });
  const save = (session, data) => post(session, "/campus/profile", data);
  for (const data of [profile, different, { ...profile, studentId:"SV02" }]) {
    assert.equal((await save(admin, data)).status, 200);
  }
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
  assert.equal((await post(teacher, "/campus/prepare", { files:[files[2]],dual:true })).status, 403);
  assert.equal((await post(admin, "/campus/prepare", { files:[files[0]],dual:true })).status, 200);
  assert.deepEqual((await request(api, "/campus/queue", teacher)).body, []);
  const remove = { username: "teacher", faculty: null, previousFaculty: "CNTT" };
  assert.equal((await post(teacher, "/registrars/faculty", remove)).status, 403);
  assert.equal((await post(admin, "/registrars/faculty", { ...remove, previousFaculty:"Điện" })).status, 409);
  assert.equal((await post(teacher, "/campus/prepare", { files:[files[1]], dual:true })).status, 200);
  assert.equal((await post(admin, "/registrars/faculty", remove)).status, 200);
  assert.equal(lecturer.wallet, teacherWallet);
  assert.deepEqual(await students(teacher), []);
  assert.deepEqual((await request(api, "/campus/queue", teacher)).body, []);
  assert.equal((await request(api, path, teacher)).status, 404);
  assert.equal((await post(teacher, "/documents", [files[1]])).status, 403);
  assert.equal((await post(admin, "/registrars/faculty", assign)).status, 200);
  assert.equal((await request(api, path, teacher)).status, 200);
  assert.equal((await save(admin, { ...profile, faculty: "Điện" })).status, 200);
  assert.equal((await request(api, path, teacher)).status, 404);
  assert.deepEqual((await request(api, "/documents", teacher)).body.rows, []);
  assert.deepEqual((await students(teacher)).map(p => p.studentId), ["SV02"]);
});
