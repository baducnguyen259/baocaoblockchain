import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import pg from "pg";
import { ZeroAddress } from "ethers";
import { createDocument } from "#shared/transcript.js";
import { createOfficeApi } from "../backend/routes/office.mjs";
import { postgresCampus } from "../backend/repositories/campus.mjs";
import { reconciliationStore } from "../backend/repositories/reconciliation.mjs";

const registryId = "0x" + "11".repeat(32);
const wallet = "0x" + "22".repeat(20);
const txHash = "0x" + "33".repeat(32);
const staff = { username:"admin", wallet };
const origin = "https://office.example";

// Gửi yêu cầu qua đúng lớp phiên, phân quyền và định tuyến của máy chủ.
async function post(api,path,body) {
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
    url:path, method:"POST", headers:{ origin, "content-type":"application/json", cookie:"__Host-office_session="+"x".repeat(43) }
  });
  const res = {
    writeHead(status) { this.status = status; },
    end(data) { this.data = JSON.parse(data); }
  };
  await api(req,res);
  return res;
}

// Tạo từng hồ sơ với nonce riêng để mô phỏng tải lại CSV sau mất kết nối.
function file(term) {
  return createDocument({ institution:"Trường Đại học Điện lực", studentId:"SV01", studentName:"An", program:"CNTT",
    term, courses:[{code:"HP1",title:"Toán",credits:2,scoreHundredths:800}] },registryId);
}

test("Đối soát qua nhiều trang, giữ kết quả khi RPC lỗi và không xác nhận ví khác",async () => {
  const rows = Array.from({length:55},(_,i)=>({fingerprint:file("HK"+i).fingerprint,state:"waiting"}));
  let lost = true;
  const store = {
    session:()=>staff,
    targets:()=>rows.filter(r=>r.state!=="confirmed"),
    transition:(_id,_wallet,entries)=>entries.map(e=>{
      const row=rows.find(r=>r.fingerprint===e.fp);
      row.state=e.state;
      return row;
    })
  };
  const registry = { administrator:()=>wallet,canIssue:()=>true,
    issuer(fp) {
      if(lost && fp===rows[42].fingerprint) throw Error("offline");
      return fp===rows[54].fingerprint ? ZeroAddress : wallet;
    }
  };
  const api=createOfficeApi({store,registry,registryId,origin});
  const first=await post(api,"/confirm",{all:true});
  assert.deepEqual(first.data,{total:55,confirmed:53,unavailable:1,pending:1,failed:0});
  lost=false;
  const second=await post(api,"/confirm",{all:true,automatic:true});
  assert.equal(second.data.confirmed,1);
  assert.equal(rows.at(-1).state,"mismatch");
  assert.equal((await post(api,"/confirm",{all:true,fingerprints:[]})).status,400);
});

test("PostgreSQL bảo vệ học kỳ, ghi nhật ký, chỉ hủy bản chưa phát hành và cho phép đính chính",{
  skip:!process.env.TEST_DATABASE_URL
},async()=>{
  const pool=new pg.Pool({connectionString:process.env.TEST_DATABASE_URL,max:1});
  try {
    await pool.query("SET search_path TO pg_temp");
    await pool.query(readFileSync(new URL("../database/schema.sql",import.meta.url),"utf8").replaceAll("CREATE TABLE","CREATE TEMP TABLE"));
    await pool.query("INSERT INTO office_staff(username,password_hash,wallet) VALUES('admin','test',$1)",[wallet]);
    const store={...reconciliationStore(pool),campus:postgresCampus(pool,registryId),session:()=>staff};
    const issued=new Set();
    const registry={ administrator:()=>wallet,canIssue:()=>true,issuer:fp=>issued.has(fp)?wallet:null,
      record:fp=>({issuer:issued.has(fp)?wallet:ZeroAddress,revokedAt:0}), failedTransaction:()=>[] };
    const api=createOfficeApi({store,registry,registryId,origin});
    const first=file("HK1 (2025-2026)");
    const retry=file("Học kỳ 1 (2025-2026)");
    const ids={fingerprints:[first.fingerprint]};
    assert.equal((await post(api,"/documents",[first])).status,200);
    assert.equal((await post(api,"/documents",[retry])).status,409);
    assert.equal((await store.targets(registryId,wallet,null,[])).length,0);
    assert.equal((await store.targets(registryId,ZeroAddress,null,null)).length,0);
    assert.equal((await post(api,"/transactions",{...ids,txHash})).status,200);
    assert.equal((await post(api,"/cancel",ids)).status,409);
    assert.equal((await post(api,"/confirm",{all:true})).data.pending,1);
    issued.add(first.fingerprint);
    assert.equal((await post(api,"/confirm",ids)).data.confirmed,1);
    assert.equal((await post(api,"/confirm",ids)).data.confirmed,1);
    assert.equal((await post(api,"/cancel",ids)).status,409);
    assert.equal((await post(api,"/documents",[retry])).status,409);
    const row=(await pool.query("SELECT * FROM office_transcripts")).rows[0];
    assert.ok(row.confirmed_at);
    assert.equal(row.tx_hash,txHash);
    assert.equal(row.audit[2].action,"check");
    assert.deepEqual(row.audit.map(e=>e.state),["waiting","sent","sent","confirmed"]);
    assert.equal((await post(api,"/documents",{files:[retry],previous:first.fingerprint})).status,200);
    const change={fingerprints:[retry.fingerprint]};
    assert.equal((await post(api,"/cancel",change)).status,200);
    assert.equal((await post(api,"/documents",{files:[retry],previous:first.fingerprint})).status,200);
    await store.campus.addEdit(retry.fingerprint,first.fingerprint,"Sửa điểm","admin");
    const step = () => post(api,"/corrections/revoke",change);
    assert.equal((await step()).data.step,"revoke");
    issued.add(retry.fingerprint);
    assert.equal((await post(api,"/confirm",change)).data.confirmed,0);
    assert.equal((await store.targets(registryId,wallet,change.fingerprints,null))[0].state,"revoking");
    issued.delete(retry.fingerprint);
    await post(api,"/corrections/revoke",{...change,revokeHash:txHash});
    registry.revocationPending=()=>true;
    assert.equal((await step()).data.step,"wait");
    registry.revocationPending=()=>false;
    assert.equal((await step()).data.step,"revoke");
    registry.record=fp=>({issuer:issued.has(fp)?wallet:ZeroAddress,revokedAt:fp===first.fingerprint?123:0});
    assert.equal((await step()).data.step,"issue");
    assert.equal((await post(api,"/cancel",change)).status,409);
    await post(api,"/transactions",{...change,txHash});
    registry.failedTransaction=()=>[retry.fingerprint];
    assert.equal((await post(api,"/confirm",{all:true})).data.failed,1);
    assert.equal((await step()).data.step,"issue");
    issued.add(retry.fingerprint);
    assert.equal((await step()).data.step,"confirm");
    assert.equal((await post(api,"/confirm",change)).data.confirmed,1);
    const late=file("HK3");
    await post(api,"/documents",[late]);
    assert.equal((await post(api,"/cancel",{fingerprints:[late.fingerprint]})).status,200);
    issued.add(late.fingerprint);
    assert.equal((await post(api,"/documents",[file("HK3")])).status,409);
    assert.equal((await post(api,"/confirm",{fingerprints:[late.fingerprint]})).data.confirmed,1);
    const other=file("HK2");
    await post(api,"/documents",[other]);
    issued.add(other.fingerprint);
    assert.equal((await post(api,"/cancel",{fingerprints:[other.fingerprint]})).status,409);
  } finally {
    await pool.end();
  }
});
