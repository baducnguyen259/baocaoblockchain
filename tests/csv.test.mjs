import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTranscriptCsv } from "../frontend/src/utils/csv.js";
import { createDocument, digestDocument, gradeSummary, parseDocument } from "#shared/transcript.js";
import { academicTermKey, compareAcademicTerms } from "#shared/academicTerms.js";

test("CSV reports errors across separate physical lines before returning a batch", () => {
  const header = "studentId,studentName,institution,program,term,courseCode,courseTitle,credits,score,termGpa10";
  const first = "SV01,Sinh viên,Trường,Ngành,HK1 (2024-2025),HP01,Môn 1,3,8.5,8.5";
  const second = "SV01,Sinh viên,Trường,Ngành,HK1 (2024-2025),HP02,Môn 2,3,8.5,8.5";
  const third = "SV02,Sinh viên,Trường,Ngành,HK1 (2024-2025),HP01,Môn 1,3,9.0,9.0";
  const invalid = [header, first.replace(",3,8.5,", ",0,8.5,"), "", second, third.replace(",3,9.0,", ",3,11,")];
  assert.throws(() => parseTranscriptCsv(invalid.join("\r\n")), (error) => {
    assert.ok(error instanceof AggregateError);
    assert.equal(error.errors.length, 2);
    assert.match(error.errors[0], /^Dòng 2:.*tín chỉ/);
    assert.match(error.errors[1], /^Dòng 5:.*điểm/);
    return true;
  });
  const parsed = parseTranscriptCsv([header, first, second, third].join("\n"));
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].courses.length, 2);
});

test("detailed CSV preserves assessment columns and distinguishes an ungraded course from zero", () => {
  const csv = [
    "studentId,studentName,institution,program,term,courseCode,courseTitle,credits,score,gradeStatus,regular1,letterGrade,termGpa10",
    "SV01,Sinh viên,Trường,Ngành,HK2 (2023-2024),0101,Học phần 1,2,0,,8,F,6.75",
    "SV01,Sinh viên,Trường,Ngành,HK2 (2023-2024),0102,Học phần 2,3,,ungraded,,,6.75"
  ].join("\n");
  const [transcript] = parseTranscriptCsv(csv);
  assert.equal(transcript.termGpa10, 6.75);
  assert.equal(transcript.courses[0].code, "0101");
  assert.equal(transcript.courses[0].scoreHundredths, 0);
  assert.equal(transcript.courses[1].scoreHundredths, null);
  assert.equal(gradeSummary([{ credits: 2, scoreHundredths: 800 }, transcript.courses[1]]).average, 8);
  const doc = createDocument(transcript, `0x${"12".repeat(32)}`);
  const decoded = parseDocument(JSON.parse(JSON.stringify(doc)));
  assert.equal(digestDocument(decoded), doc.fingerprint);
  decoded.transcript.courses[0].regular1 = 9;
  assert.notEqual(digestDocument(decoded), doc.fingerprint);
});

test("academic terms sort by school year and semester number", () => {
  const latest = "HK1 (2026-2027)";
  const earliest = "HK2 (2023-2024)";
  const summer = "HK3 (2025-2026)";
  assert.deepEqual([latest, earliest, summer].sort(compareAcademicTerms), [earliest, summer, latest]);
  assert.equal(academicTermKey("Học kỳ 2 · 2023–2024"), academicTermKey(earliest));
});
