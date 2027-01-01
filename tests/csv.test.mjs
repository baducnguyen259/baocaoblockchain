import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { parseTranscriptCsv } from "../frontend/src/utils/csv.js";
import { createDocument, digestDocument, gradeSummary, parseDocument } from "#shared/transcript.js";
import { academicTermKey, compareAcademicTerms } from "#shared/academicTerms.js";
import { courseHeadings, summaryRows, summaryFields } from "#shared/transcriptLayout.js";

test("CSV tiếng Việt giữ nguyên điểm, mã lớp và tổng kết theo từng học kỳ", () => {
  const summary = summaryRows.map(pair => pair.flatMap(key =>
    [summaryFields[key][0], key === "cumulativeGpa" ? '"7,76"' : ""]).join(","));
  const csv = [
    "Mã sinh viên,EPU18001,Họ và tên,Nguyễn Minh Anh,Trường,Trường Đại học Điện lực,Ngành,Công nghệ thông tin",
    "Học kỳ,HK1", courseHeadings.join(","),
    '1,0101002018,Pháp luật đại cương,2,"9,40",,,,"9,40",,"9,10",,"9,19",A,,Đạt', ...summary,
    "Học kỳ,HK9", courseHeadings.join(","),
    '60,0101004588,Đồ án tốt nghiệp,8,,,,,"8,50",,"8,80",,"8,71",A,004569 (c),Đạt', ...summary
  ].join("\r\n");
  const [first, last] = parseTranscriptCsv(csv);
  assert.equal(first.courses[0].code, "0101002018");
  assert.equal(first.courses[0].scoreHundredths, 919);
  assert.equal(last.courses[0].scoreHundredths, 871);
  assert.equal(last.courses[0].note, "004569 (c)");
  assert.equal(last.cumulativeGpa, 7.76);
  assert.throws(() => parseTranscriptCsv(csv.replace("8,71", "9,71")), e => e.errors[0].includes("Dòng 13"));
});

test("CSV tính lại điểm chữ, trạng thái và GPA khi dữ liệu nhập vẫn theo thang cũ", () => {
  const [term] = parseTranscriptCsv([
    "studentId,studentName,institution,program,term,courseCode,courseTitle,credits,score,letterGrade,passed,termGpa4",
    "SV01,Tên,Trường,CNTT,HK1,HP01,Môn 1,3,8.41,B,Đạt,3",
    "SV01,Tên,Trường,CNTT,HK1,HP02,Môn 2,2,6.65,C,Đạt,3"
  ].join("\n"));
  assert.deepEqual(term.courses.map(c => c.letterGrade), ["B+", "C+"]);
  assert.equal(term.courses[1].passed, "Đạt (Trung bình khá)");
  assert.equal(term.termGpa4, 3.1);
});

test("Mẫu CSV tính điểm 2–4 tín chỉ giống nhập tay", () => {
  const csv = readFileSync(new URL("../frontend/src/pages/issue/bang-diem-mau.csv", import.meta.url), "utf8");
  const [term] = parseTranscriptCsv(csv);
  assert.deepEqual(term.courses.map(c => [c.credits, c.regularAverage, c.scoreHundredths]),
    [[2, 8, 730], [3, 7.3, 779], [4, 7.5, 785]]);
});

test("CSV phân biệt điểm 0 với chưa có điểm và từ chối điểm sai, thiếu, thừa", () => {
  const header = "studentId,studentName,institution,program,term,courseCode,courseTitle,credits,regular1,regular2,regular3,finalExam,gradeStatus,score";
  // Ghép các cột điểm vào một dòng CSV mẫu rồi lấy học phần đầu tiên sau khi đọc.
  const parse = marks => parseTranscriptCsv(header + "\nSV01,Tên,Trường,Ngành,HK1,HP01,Môn," + marks)[0].courses[0];
  assert.equal(parse("2,0,,,0").scoreHundredths, 0);
  assert.equal(parse("3,,,,,ungraded").scoreHundredths, null);
  for (const marks of ["1,8,,,7", "5,8,8,8,7", "6,,,,,ungraded", "7,,,,,ungraded", "9,,,,,ungraded",
    "3,7,,,8", "2,7,8,,8", "4,7,7,7,", "2,11,,,8",
    "2,7,,,8,ungraded", "2,8,,,7,,9", "2,7,,,7.123"]) {
    assert.throws(() => parse(marks), e => e instanceof AggregateError && /^Dòng 2:/.test(e.errors[0]), marks);
  }
});

test("Đồ án 8 tín chỉ cần một điểm TB và điểm thi để tính tổng kết", () => {
  const header = "studentId,studentName,institution,program,term,courseCode,courseTitle,credits,regularAverage,finalExam,score";
  // Ghép các cột điểm cần thử vào dòng đồ án 8 tín chỉ rồi đọc lại học phần từ CSV.
  const parse = marks => parseTranscriptCsv(header + "\nSV01,Tên,Trường,CNTT,HK9,0101004588,Đồ án tốt nghiệp,8," + marks)[0].courses[0];
  const course = parse("8,9,8.7");
  assert.equal(course.regularAverage, 8);
  assert.equal(course.finalExam, 9);
  assert.equal(course.scoreHundredths, 870);
  assert.equal(parse("0,0,").scoreHundredths, 0);
  for (const marks of [",9,", "8,,", "8,,9", "8,9,7", "11,9,", "8,7.111,"]) {
    assert.throws(() => parse(marks), AggregateError);
  }
  assert.throws(() => parseTranscriptCsv(header + ",regular1\nSV01,Tên,Trường,CNTT,HK9,HP09,Đồ án,8,8,9,,7"), AggregateError);
});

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

test("CSV có điểm thành phần không được dùng score thay cho finalExam", () => {
  const header = "studentId,studentName,institution,program,term,courseCode,courseTitle,credits,score,regular1";
  assert.throws(() => parseTranscriptCsv(header + "\nSV01,Tên,Trường,Ngành,HK1,HP01,Môn,2,8,7"), /finalexam/i);
});

test("detailed CSV preserves assessment columns and distinguishes an ungraded course from zero", () => {
  const csv = [
    "studentId,studentName,institution,program,term,courseCode,courseTitle,credits,score,gradeStatus,regular1,letterGrade,termGpa10,finalExam",
    "SV01,Sinh viên,Trường,Ngành,HK2 (2023-2024),0101,Học phần 1,2,0,,0,F,6.75,0",
    "SV01,Sinh viên,Trường,Ngành,HK2 (2023-2024),0102,Học phần 2,3,,ungraded,,,6.75,"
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
