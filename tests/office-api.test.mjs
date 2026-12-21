import assert from "node:assert/strict";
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

test("only an administrator can provision a registrar with a separate wallet and an active grant", async () => {
  const admin = `0x${"33".repeat(20)}`;
  const password = "test1234";
  const sessions = new Map([["a".repeat(43), { username: "admin", wallet: admin }]]);
  const cookie = `__Host-office_session=${"a".repeat(43)}`;
  let registrar;
  let allowed = false;
  const store = {
    session: (token) => sessions.get(token),
    credentials: (username) => username === registrar?.username ? registrar : null,
    login(token, { username, wallet }) {
      sessions.set(token, { username, wallet });
      return true;
    },
    createRegistrar(username, passwordHash, address) {
      if (registrar) return null;
      registrar = { username, wallet: address, password_hash: passwordHash };
      return { username, wallet: address };
    }
  };
  const registry = { administrator: () => admin, canIssue: (address) => allowed && address === wallet };
  const api = createOfficeApi({ store, registry, registryId, origin });
  const data = { username: "giaovu.cntt", password, wallet };
  assert.equal((await request(api, "/registrars", { data })).status, 401);
  for (const invalid of [{ wallet: admin }, { wallet: "invalid" }, { password: "test123" }, { password: "x".repeat(257) }, { username: "x" }]) {
    assert.equal((await request(api, "/registrars", { cookie, data: { ...data, ...invalid } })).status, 400);
  }
  const created = await request(api, "/registrars", { cookie, data });
  assert.equal(created.status, 201);
  assert.deepEqual(created.body, { username: data.username, wallet });
  assert.equal((await request(api, "/registrars", { cookie, data })).status, 409);
  assert.equal((await request(api, "/login", { data })).status, 403);
  allowed = true;
  const login = await request(api, "/login", { data });
  assert.equal(login.status, 200);
  const registrarCookie = login.cookie.split(";")[0];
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
    document: async (_id, owner, fingerprint) => owner === wallet ? documents.get(fingerprint) : null,
    confirm: async (_id, owner, fingerprints) => {
      assert.equal(owner, wallet);
      confirmed = fingerprints;
    }
  };
  const registry = { canIssue: async (owner) => owner === wallet, issuer: async () => issuer };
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
    registry: { canIssue: () => true } });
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
