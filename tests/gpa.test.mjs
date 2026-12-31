import { test } from "node:test";
import assert from "node:assert/strict";
import { cumulativeGpa4, gpa, hasConflictingTerms } from "../shared/gpa.js";

test("Chặn cộng trùng khi hai bản còn hiệu lực, kể cả khi sửa tên học kỳ", () => {
  const old = { file: { fingerprint:"old", transcript:{ term:"HK1" } } };
  const next = { file: { fingerprint:"new", transcript:{ term:"HK2" } }, edit:{ previous:"old" } };
  assert.equal(hasConflictingTerms([old, next]), true);
  assert.equal(hasConflictingTerms([next]), false);
  assert.equal(hasConflictingTerms([old, { file:next.file }]), false);
  assert.equal(hasConflictingTerms([old, { file:{ transcript:{ term:"HK1" } } }]), true);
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
  assert.equal(cumulativeGpa4([first, { ...second, termGpa4: 0 }]), 3);
  assert.equal(cumulativeGpa4([{ courses: [{ scoreHundredths: null, credits: 3 }] }]), null);
});
