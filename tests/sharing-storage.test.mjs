import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, unlinkSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import pg from "pg";
import { postgresShares } from "../backend/repositories/shares.mjs";
import { Readable } from "node:stream";
import { createDocument } from "#shared/transcript.js";

// Mô phỏng các lần gọi API sau khi đóng và mở lại dịch vụ chia sẻ.
async function call(handler, url, data, shares) {
  const req = Readable.from([Buffer.from(JSON.stringify(data))]);
  Object.assign(req, { method:"POST", url, headers:{ "content-type":"application/json" } });
  const response = {
    writeHead(status) { this.status = status; },
    end(body) { this.body = JSON.parse(body); }
  };
  await handler(req,response,shares);
  return response;
}

test("Liên kết cũ còn đọc được và không bị khôi phục sau khi thu hồi", async () => {
  const old = mkdtempSync(join(tmpdir(),"shares-old-"));
  const current = mkdtempSync(join(tmpdir(),"shares-new-"));
  const before = process.env.TRANSCRIPT_SHARE_DIR;
  try {
    process.env.TRANSCRIPT_SHARE_DIR = old;
    const legacy = await import("../backend/routes/transcript-sharing.mjs?old");
    const file = createDocument({ institution:"Trường Đại học Điện lực", program:"CNTT", studentName:"An",
      studentId:"TEST001", term:"HK1", courses:[{ code:"HP1", title:"Toán", credits:2, scoreHundredths:800 }] }, "0x"+"11".repeat(32));
    const { body:link } = await call(legacy.shareRoutes,"/create",{ file });
    process.env.TRANSCRIPT_SHARE_DIR = current;
    const { importShares, shareRoutes } = await import("../backend/routes/transcript-sharing.mjs?new");
    writeFileSync(join(old,"other.json"),"{}");
    importShares(old,current);
    assert.equal(readdirSync(current).length,1);
    assert.ok(!readFileSync(join(current,readdirSync(current)[0]),"utf8").includes(file.transcript.studentId));
    assert.deepEqual((await call(shareRoutes,"/read",link)).body,file);
    assert.equal((await call(shareRoutes,"/revoke",link)).body.revoked,true);
    importShares(old,current);
    assert.equal((await call(shareRoutes,"/read",link)).status,404);
    assert.equal((await call(shareRoutes,"/status",link)).body.views,1);
  } finally {
    if (before === undefined) delete process.env.TRANSCRIPT_SHARE_DIR;
    else process.env.TRANSCRIPT_SHARE_DIR = before;
    for (const dir of [old,current]) {
      for (const file of readdirSync(dir)) unlinkSync(join(dir,file));
      rmdirSync(dir);
    }
  }
});

test("Render đọc bản mã sau khi mở lại kho, tách sổ và không khôi phục liên kết đã thu hồi", {
  skip:!process.env.TEST_DATABASE_URL
}, async () => {
  const { shareRoutes } = await import("../backend/routes/transcript-sharing.mjs");
  const pool = new pg.Pool({ connectionString:process.env.TEST_DATABASE_URL,max:1 });
  try {
    await pool.query("SET search_path TO pg_temp");
    await pool.query(readFileSync("database/schema.sql","utf8").replaceAll("CREATE TABLE","CREATE TEMP TABLE"));
    const id="0x"+"11".repeat(32);
    const file=createDocument({ institution:"Trường Đại học Điện lực", program:"CNTT", studentName:"An",
      studentId:"TEST001", term:"HK1", courses:[{code:"HP1",title:"Toán",credits:2,scoreHundredths:800}] },id);
    const {body:link,status}=await call(shareRoutes,"/create",{file},postgresShares(pool,id));
    assert.equal(status,201);
    const db=postgresShares(pool,id);
    const stored=JSON.stringify((await pool.query("SELECT * FROM transcript_shares")).rows);
    for (const value of [file.transcript.studentId,link.code,link.secret]) assert.ok(!stored.includes(value));
    assert.equal((await call(shareRoutes,"/read",link,postgresShares(pool,"other"))).status,404);
    const reads=await Promise.all([1,2].map(()=>call(shareRoutes,"/read",link,db)));
    for (const read of reads) assert.deepEqual(read.body,file);
    assert.equal((await call(shareRoutes,"/status",link,db)).body.views,2);
    assert.equal((await call(shareRoutes,"/revoke",{...link,secret:"wrong"},db)).status,403);
    assert.equal((await call(shareRoutes,"/revoke",link,db)).body.revoked,true);
    assert.equal((await call(shareRoutes,"/read",link,db)).status,404);
  } finally {
    await pool.end();
  }
});
