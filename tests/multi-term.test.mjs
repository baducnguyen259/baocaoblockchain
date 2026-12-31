import assert from "node:assert/strict";
import { test } from "node:test";
import { issueDocuments } from "../frontend/src/services/issuance.js";
import { readLookupInput, readVerifiedDocument } from "../frontend/src/services/verification.js";
import { parseTranscriptCsv } from "../frontend/src/utils/csv.js";
import { transcriptSetUrl } from "../frontend/src/utils/format.js";
import { createDocument } from "#shared/transcript.js";
import { readSetCode } from "#shared/transcriptSet.js";

test("one batch and one verification link cover eight semesters from CSV", async () => {
  const rows = ["studentId,studentName,institution,program,term,courseCode,courseTitle,credits,score"];
  for (let year = 2022; year < 2026; year++) {
    for (const term of [1, 2]) {
      rows.push(`SV01,Sinh viên,Trường,Ngành,HK${term} (${year}-${year + 1}),HP01,Học phần,3,8`);
    }
  }
  const csv = rows.join("\n");
  const registryId = "0x" + "11".repeat(32);
  const files = parseTranscriptCsv(csv).map((term) => createDocument(term, registryId));
  assert.equal(files.length, 8);
  const batches = [];
  const documents = new Map();
  const chain = {
    config: { registryId },
    isLive: false,
    // Ghi lại thứ tự các mã xác thực trong từng lô phát hành.
    issueBatch: async (account, items) => batches.push(items.map((item) => item.fingerprint)),
    // Mô phỏng lưu các tệp đã phát hành vào bộ nhớ.
    saveDocuments: async (issued) => {
      for (const file of issued) documents.set(file.fingerprint, file);
      return true;
    },
    // Tra lại tệp theo mã xác thực để kiểm tra kết quả xác minh nhiều học kỳ.
    readDocument: async (fingerprint) => documents.get(fingerprint)
  };
  const hashes = files.map((file) => file.fingerprint);
  assert.equal(await issueDocuments(chain, "registrar", files), true);
  assert.deepEqual(batches, [hashes]);

  const link = transcriptSetUrl([...files].reverse(), "http://127.0.0.1");
  const input = readLookupInput(link);
  assert.equal(input.registryId, registryId);
  const fingerprints = readSetCode(input.fingerprint);
  assert.deepEqual(fingerprints, hashes);
  const verified = await Promise.all(fingerprints.map((hash) => readVerifiedDocument(chain, hash)));
  assert.deepEqual(verified, files);
});
