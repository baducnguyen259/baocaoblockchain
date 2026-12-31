import assert from "node:assert/strict";
import { test } from "node:test";
import { issuanceLogs } from "../frontend/src/services/chain.js";
import { issueDocument } from "../frontend/src/services/issuance.js";

test("Lịch sử đọc từng đoạn tối đa 50.000 block, không trùng biên", async () => {
  // Trả về khoảng khối đã truy vấn để kiểm tra cách chia phạm vi tìm kiếm.
  const registry = { queryFilter: async (filter, start, end) => [[start, end]] };
  assert.deepEqual(await issuanceLogs(registry, null, 10, 100010), [[10,50009],[50010,100009],[100010,100010]]);
});

// Mô phỏng trạng thái trên chuỗi độc lập với quyết định trả về từ API.
function correctionFixture() {
  const actions = [];
  const records = { old:{issuer:"A",revokedAt:0} };
  const file = { fingerprint:"new",transcript:{studentId:"SV1"} };
  const chain = {
    config:{registryId:"0x"+"12".repeat(32)}, twoStepCorrection:true,
    lookup: async fp => records[fp],
    correctionStep: async () => ({previous:"old",step:!records.old.revokedAt ? "revoke" : records.new ? "confirm" : "issue"}),
    revoke: async () => { actions.push("revoke"); records.old.revokedAt=1; },
    issue: async () => {
      assert.ok(records.old.revokedAt);
      actions.push("issue");
      records.new={issuer:"A",revokedAt:0};
    },
    saveDocuments:async () => { actions.push("confirm"); return true; }
  };
  return {chain,records,actions,file};
}

test("Kiểm tra đúng ví và thu hồi trước khi cấp bản mới",async()=>{
  const {chain,file,actions}=correctionFixture();
  await assert.rejects(issueDocument(chain,"B",file,"old"),/khác ví/);
  assert.deepEqual(actions,[]);
  assert.ok((await issueDocument(chain,"A",file,"old")).saved);
  assert.deepEqual(actions,["revoke","issue","confirm"]);
});

test("Thu hồi lỗi hoặc chưa xác nhận thì không ký cấp, thử lại đúng mã",async()=>{
  const {chain,file,actions}=correctionFixture();
  const revoke=chain.revoke;
  chain.revoke=async()=>{throw Error("offline");};
  await assert.rejects(issueDocument(chain,"A",file,"old"),/offline/);
  chain.revoke=async()=>{};
  await assert.rejects(issueDocument(chain,"A",file,"old"),/chưa được xác nhận/);
  assert.deepEqual(actions,[]);
  chain.revoke=revoke;
  await issueDocument(chain,"A",file,"old");
  assert.deepEqual(actions,["revoke","issue","confirm"]);
});

test("Sau thu hồi chỉ lặp bước còn thiếu, không cấp lại nếu đã có trên chuỗi",async()=>{
  const {chain,file,actions}=correctionFixture();
  const issue=chain.issue;
  chain.issue=async()=>{throw Error("cancel");};
  await assert.rejects(issueDocument(chain,"A",file,"old"),/cancel/);
  chain.issue=issue;
  await issueDocument(chain,"A",file,"old");
  await issueDocument(chain,"A",file,"old");
  assert.deepEqual(actions,["revoke","issue","confirm","confirm"]);
});

test("API báo sẵn sàng nhưng bản cũ vẫn hiệu lực thì dừng phát hành",async()=>{
  const {chain,file,actions}=correctionFixture();
  chain.correctionStep=async()=>({step:"issue",previous:"old"});
  await assert.rejects(issueDocument(chain,"A",file,"old"),/Chưa xác nhận thu hồi/);
  assert.deepEqual(actions,[]);
});
