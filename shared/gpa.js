import { gradeSummary } from "./transcript.js";
import { academicTermKey, compareAcademicTerms } from "./academicTerms.js";

// Xét từ ngưỡng cao xuống thấp, không làm tròn lại điểm tổng kết trước khi quy đổi.
export const gradeScale = [
  { min: 850, letter: "A", points: 4, status: "Đạt (Giỏi)" },
  { min: 800, letter: "B+", points: 3.5, status: "Đạt (Khá giỏi)" },
  { min: 700, letter: "B", points: 3, status: "Đạt (Khá)" },
  { min: 650, letter: "C+", points: 2.5, status: "Đạt (Trung bình khá)" },
  { min: 550, letter: "C", points: 2, status: "Đạt (Trung bình)" },
  { min: 500, letter: "D+", points: 1.5, status: "Đạt (Trung bình yếu)" },
  { min: 400, letter: "D", points: 1, status: "Đạt tối thiểu" },
  { min: 0, letter: "F", points: 0, status: "Không đạt" }
];

/** Tra theo đơn vị 0,01 điểm, phân biệt chưa có điểm với điểm 0. */
export function courseGrade(score) {
  if (!Number.isInteger(score) || score < 0 || score > 1000) return null;
  return gradeScale.find(grade => score >= grade.min);
}

/** Hiển thị kết quả quy đổi của một môn ở các bảng có ít chiều rộng. */
export function gradeLabel(score) {
  const grade = courseGrade(score);
  return grade ? `${grade.letter} · ${grade.points.toFixed(1).replace(".", ",")}/4 · ${grade.status}` : "";
}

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
    const grade = courseGrade(score);
    if (!grade) continue;
    credits += weight;
    points += weight * grade.points;
  }
  if (!credits) return { value:null, rank:"Chưa có điểm" };
  const value = points / credits;
  return { value, rank: academicRank(value) };
}

/** Xếp loại học lực theo GPA, tách biệt với trạng thái từng môn. */
function academicRank(value) {
  return value >= 3.6 ? "Xuất sắc" : value >= 3.2 ? "Giỏi" : value >= 2.5 ? "Khá"
    : value >= 2 ? "Trung bình" : value >= 1 ? "Yếu" : "Kém";
}

/** Định dạng điểm trung bình hệ 10, hệ 4 và xếp loại để hiển thị. */
export function gpa(courses) {
  const { average } = gradeSummary(courses);
  const { value, rank } = gradePointDetails(courses);
  if (value === null) return rank;
  return average.toFixed(2) + "/10 · " + value.toFixed(2) + "/4 · " + rank;
}

/** Tính từ từng học phần để không dùng lại GPA cũ hoặc đã làm tròn trong CSV. */
export function cumulativeGpa4(terms) {
  return gradePointDetails(terms.flatMap(term => term.courses)).value;
}

/** Tạo bản sao để phát hành hoặc in, không sửa dữ liệu gốc đã ký trên blockchain. */
export function gradedTerms(terms) {
  const history = new Map();
  const results = new Map();
  for (const term of [...terms].sort((a,b) => compareAcademicTerms(a.term,b.term))) {
    const key = JSON.stringify([term.institution, term.studentId]);
    const previous = history.get(key) ?? [];
    const courses = term.courses.map(course => {
      const grade = courseGrade(course.scoreHundredths);
      const result = { ...course };
      if (grade) {
        result.letterGrade = grade.letter;
        result.passed = grade.status;
      } else {
        delete result.letterGrade;
        delete result.passed;
      }
      return result;
    });
    previous.push(...courses);
    history.set(key, previous);
    const current = gradePointDetails(courses);
    // CSV riêng một kỳ có thể chứa tổng kết của cả các kỳ trước không có trong tệp.
    const hasHistory = term.cumulativeGpa4 != null && term.totalCreditsEarned > gradeSummary(previous).credits;
    const cumulative = hasHistory
      ? { value: term.cumulativeGpa4, rank: academicRank(term.cumulativeGpa4) }
      : gradePointDetails(previous);
    results.set(term, {
      ...term, courses,
      termGpa4: current.value == null ? undefined : Number(current.value.toFixed(2)),
      termStanding: current.rank,
      cumulativeGpa4: cumulative.value == null ? undefined : Number(cumulative.value.toFixed(2)),
      cumulativeStanding: cumulative.rank
    });
  }
  return terms.map(term => results.get(term));
}
