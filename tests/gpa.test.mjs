import { test } from "node:test";
import assert from "node:assert/strict";
import { courseGrade, cumulativeGpa4, gpa, gradedTerms, hasConflictingTerms } from "../shared/gpa.js";

test("Quy đổi đúng hai biên của cả 8 mức, không làm tròn 8,49 thành A", () => {
  for (const [low, high, letter, points, status] of [
    [850,1000,"A",4,"Đạt (Giỏi)"], [800,849,"B+",3.5,"Đạt (Khá giỏi)"],
    [700,799,"B",3,"Đạt (Khá)"], [650,699,"C+",2.5,"Đạt (Trung bình khá)"],
    [550,649,"C",2,"Đạt (Trung bình)"], [500,549,"D+",1.5,"Đạt (Trung bình yếu)"],
    [400,499,"D",1,"Đạt tối thiểu"], [0,399,"F",0,"Không đạt"]
  ]) {
    for (const score of [low,high]) assert.deepEqual(courseGrade(score), { min: low, letter, points, status });
  }
  assert.equal(courseGrade(null), null);
});

test("Tính lại theo kỳ và sinh viên, không ghi đè dữ liệu đã ký", () => {
  const old = { term:"HK2", studentId:"SV1", termGpa4:3, courses:[
    { credits:3, scoreHundredths:841, letterGrade:"B", passed:"Đạt" },
    { credits:8, scoreHundredths:null }
  ] };
  const [second, other, first] = gradedTerms([old, { ...old, studentId:"SV2" },
    { term:"HK1", studentId:"SV1", courses:[{ credits:1, scoreHundredths:500 }] }]);
  assert.equal(second.courses[0].letterGrade, "B+");
  assert.equal(second.courses[1].letterGrade, undefined);
  assert.equal(second.termGpa4, 3.5);
  assert.equal(first.termGpa4, 1.5);
  assert.equal(second.cumulativeGpa4, 3);
  assert.equal(other.cumulativeGpa4, 3.5);
  assert.equal(old.courses[0].letterGrade, "B");
  assert.equal(old.termGpa4, 3);
});

test("Chặn cộng trùng khi hai bản còn hiệu lực, kể cả khi sửa tên học kỳ", () => {
  const old = { file: { fingerprint:"old", transcript:{ term:"HK1" } } };
  const next = { file: { fingerprint:"new", transcript:{ term:"HK2" } }, edit:{ previous:"old" } };
  assert.equal(hasConflictingTerms([old, next]), true);
  assert.equal(hasConflictingTerms([next]), false);
  assert.equal(hasConflictingTerms([old, { file:next.file }]), false);
  assert.equal(hasConflictingTerms([old, { file:{ transcript:{ term:"HK1" } } }]), true);
});

test("Một kỳ riêng có thể kèm GPA tích lũy của những kỳ không có trong tệp", () => {
  const [last] = gradedTerms([{ term:"HK9", totalCreditsEarned:169, cumulativeGpa4:3.16,
    courses:[{ credits:8, scoreHundredths:871 }, { credits:4, scoreHundredths:867 }] }]);
  assert.equal(last.termGpa4, 4);
  assert.equal(last.cumulativeGpa4, 3.16);
  assert.equal(last.cumulativeStanding, "Khá");
});

test("GPA includes zero and uses graded credits only", () => {
  // Tạo học phần mẫu với điểm và số tín chỉ để kiểm tra cách tính GPA.
  const row = (scoreHundredths, credits = 1) => ({ scoreHundredths, credits });
  assert.equal(gpa([row(null)]), "Chưa có điểm");
  assert.equal(gpa([row(850,3),row(0),row(null,5)]), "6.38/10 · 3.00/4 · Khá");
  assert.equal(gpa([row(700),row(550),row(400)]), "5.50/10 · 2.00/4 · Trung bình");
});

test("Cumulative GPA weights terms by graded credits and ignores manual cumulative values", () => {
  const first = { cumulativeGpa: 3.3, courses: [{ scoreHundredths: 900, credits: 3 }] };
  const second = { courses: [{ scoreHundredths: 550, credits: 1 }, { scoreHundredths: null, credits: 5 }] };
  assert.equal(cumulativeGpa4([first, second]), 3.5);
  assert.equal(cumulativeGpa4([first, { ...second, termGpa4: 0 }]), 3.5);
  assert.equal(cumulativeGpa4([{ courses: [{ scoreHundredths: null, credits: 3 }] }]), null);
});
