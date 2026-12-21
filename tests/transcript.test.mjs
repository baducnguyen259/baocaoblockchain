import assert from "node:assert/strict";
import { test } from "node:test";
import { hexlify, randomBytes } from "ethers";
import { createDocument, digestDocument, gradeSummary, parseDocument } from "#shared/transcript.js";

const registryId = hexlify(randomBytes(32));
const transcript = {
  institution: "Trường minh họa",
  studentId: "SV001",
  studentName: "Nguyễn Minh An",
  program: "Công nghệ thông tin",
  term: "Học kỳ 1",
  courses: [
    { code: "BC01", title: "Blockchain", credits: 3, scoreHundredths: 900 },
    { code: "DB02", title: "Cơ sở dữ liệu", credits: 2, scoreHundredths: 700 }
  ]
};

test("the downloaded document verifies after JSON formatting and property order change", () => {
  const file = createDocument(transcript, registryId);
  const formatted = JSON.stringify(file, Object.keys(file).reverse().concat(
    Object.keys(transcript).reverse(), Object.keys(transcript.courses[0]).reverse()
  ), 4);
  assert.equal(digestDocument(parseDocument(JSON.parse(formatted))), file.fingerprint);
});

test("changing a score, the student, the course order, or the registry changes the fingerprint", () => {
  const original = createDocument(transcript, registryId);
  for (const change of [
    (draft) => { draft.transcript.courses[0].scoreHundredths += 1; },
    (draft) => { draft.transcript.studentName = "Nguyễn Minh Anh"; },
    (draft) => { draft.transcript.courses.reverse(); },
    (draft) => { draft.registryId = hexlify(randomBytes(32)); }
  ]) {
    const draft = structuredClone(original);
    change(draft);
    assert.notEqual(digestDocument(parseDocument(draft)), original.fingerprint);
  }
  assert.notEqual(createDocument(transcript, registryId).fingerprint, original.fingerprint);
});

test("the data format rejects duplicated courses, unexpected fields, and invalid scores", () => {
  const original = createDocument(transcript, registryId);
  for (const change of [
    (draft) => { draft.transcript.courses[1].code = "bc01"; },
    (draft) => { draft.transcript.courses[0].scoreHundredths = 1001; },
    (draft) => { draft.transcript.courses[0].scoreHundredths = 650.1; },
    (draft) => { draft.transcript.isApproved = true; },
    (draft) => { draft.version = 2; }
  ]) {
    const draft = structuredClone(original);
    change(draft);
    assert.throws(() => parseDocument(draft));
  }
  assert.deepEqual(gradeSummary(transcript.courses), { credits: 5, average: 8.2 });
});
