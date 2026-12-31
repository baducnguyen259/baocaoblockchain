import assert from "node:assert/strict";
import { test } from "node:test";
import { issuanceLogs } from "../frontend/src/services/chain.js";
import { issueDocument } from "../frontend/src/services/issuance.js";

test("Lịch sử đọc từng đoạn tối đa 50.000 block, không trùng biên", async () => {
  // Trả về khoảng khối đã truy vấn để kiểm tra cách chia phạm vi tìm kiếm.
  const registry = { queryFilter: async (filter, start, end) => [[start, end]] };
  assert.deepEqual(await issuanceLogs(registry, null, 10, 100010), [[10,50009],[50010,100009],[100010,100010]]);
});

test("Sổ cũ lưu bản mới trước khi thu hồi và báo nếu bước hai chưa xong", async () => {
  const actions = [];
  const records = { old:{ issuer:"A", revokedAt:0 } };
  const chain = {
    // Tra bản ghi theo mã trong sổ giả lập có quy trình sửa điểm hai bước.
    twoStepCorrection:true, lookup: async fp => records[fp],
    // Ghi nhận lần phát hành và lưu ví phát hành vào sổ giả lập.
    issue: async (account, fp) => { actions.push("issue"); records[fp] = { issuer:account }; },
    // Ghi lại bước lưu tệp để kiểm tra thứ tự thao tác khi sửa điểm.
    saveDocuments: async () => { actions.push("save"); return true; },
    // Mô phỏng người dùng hủy giao dịch thu hồi bản cũ.
    revoke: async (account, fp) => { actions.push("revoke " + fp); throw new Error("cancel"); }
  };
  const file = { fingerprint:"new", transcript:{ studentId:"01" } };
  chain.config = { registryId:"0x" + "12".repeat(32) };
  await assert.rejects(issueDocument(chain, "B", file, "old"));
  assert.deepEqual(actions, []);
  const result = await issueDocument(chain, "A", file, "old");
  assert.equal(result.pendingRevocation, true);
  assert.deepEqual(actions, ["issue","save","revoke old"]);
  assert.equal(records.old.revokedAt, 0);
  assert.equal(result.record.issuer, "A");
});

test("Không thu hồi khi kho chưa xác nhận, không gửi lại bản mới đã cấp", async () => {
  let issued = false;
  let revocations = 0;
  const chain = {
    twoStepCorrection:true, config:{ registryId:"0x" + "12".repeat(32) },
    // Cho phép tra bản cũ ngay và chỉ trả bản mới sau khi phát hành.
    lookup: async fp => fp === "old" || issued ? { issuer:"A", revokedAt:0 } : null,
    // Kiểm tra bản thay thế chỉ được phát hành một lần.
    issue: async () => { assert.equal(issued, false); issued = true; },
    // Mô phỏng lỗi lưu tệp sau khi đã phát hành.
    saveDocuments: async () => false,
    // Đếm số lần thu hồi để phát hiện việc thu hồi khi chưa lưu được bản mới.
    revoke: async () => { revocations++; }
  };
  const file = { fingerprint:"new", transcript:{ studentId:"01" } };
  const result = await issueDocument(chain, "A", file, "old");
  assert.equal(result.saved, false);
  assert.equal(result.pendingRevocation, true);
  await assert.rejects(issueDocument(chain, "A", file, "old"), /đã được xử lý/);
  assert.equal(revocations, 0);
});
