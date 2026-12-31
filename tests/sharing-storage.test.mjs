import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, unlinkSync, rmdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Readable } from "node:stream";
import { createDocument } from "#shared/transcript.js";

// Mô phỏng các lần gọi API sau khi đóng và mở lại dịch vụ chia sẻ.
async function call(handler, url, data) {
  const req = Readable.from([Buffer.from(JSON.stringify(data))]);
  Object.assign(req, { method:"POST", url, headers:{ "content-type":"application/json" } });
  const response = {
    writeHead(status) { this.status = status; },
    end(body) { this.body = JSON.parse(body); }
  };
  await handler(req,response);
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
