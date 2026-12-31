import { gradeSummary } from "./transcript.js";
import { academicTermKey } from "./academicTerms.js";

// Phát hiện kỳ bị lặp hoặc bản đính chính vẫn tồn tại song song với bản gốc còn hiệu lực.
export function hasConflictingTerms(active) {
  const fingerprints = new Set(active.map(row => row.file.fingerprint));
  const terms = new Set(active.map(row => academicTermKey(row.file.transcript.term)));
  return terms.size !== active.length || active.some(row => row.edit?.previous && fingerprints.has(row.edit.previous));
}

/** Quy đổi điểm từng môn sang hệ 4, tính trung bình theo tín chỉ và xếp loại. */
export function gradePointDetails(courses) {
  let credits = 0, points = 0;
  for (const { scoreHundredths: score, credits: weight } of courses) {
    if (score === null) continue;
    credits += weight;
    points += weight * (score >= 850 ? 4 : score >= 700 ? 3 : score >= 550 ? 2 : score >= 400 ? 1 : 0);
  }
  if (!credits) return { value:null, rank:"Chưa có điểm" };
  const value = points / credits;
  const rank = value >= 3.6 ? "Xuất sắc" : value >= 3.2 ? "Giỏi" : value >= 2.5 ? "Khá"
    : value >= 2 ? "Trung bình" : value >= 1 ? "Yếu" : "Kém";
  return { value, rank };
}

/** Định dạng điểm trung bình hệ 10, hệ 4 và xếp loại để hiển thị. */
export function gpa(courses) {
  const { average } = gradeSummary(courses);
  const { value, rank } = gradePointDetails(courses);
  if (value === null) return rank;
  return average.toFixed(2) + "/10 · " + value.toFixed(2) + "/4 · " + rank;
}

/** Tính GPA tích lũy theo số tín chỉ đã có điểm, ưu tiên GPA học kỳ được cung cấp. */
export function cumulativeGpa4(terms) {
  let points = 0, credits = 0;
  for (const { courses, termGpa4 } of terms) {
    const graded = courses.filter(course => course.scoreHundredths !== null);
    const weight = graded.reduce((sum, course) => sum + course.credits, 0);
    if (!weight) continue;
    points += (termGpa4 ?? gradePointDetails(graded).value) * weight;
    credits += weight;
  }
  return credits ? points / credits : null;
}
