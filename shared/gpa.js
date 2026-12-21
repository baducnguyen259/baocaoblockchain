import { gradeSummary } from "./transcript.js";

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

export function gpa(courses) {
  const { average } = gradeSummary(courses);
  const { value, rank } = gradePointDetails(courses);
  if (value === null) return rank;
  return average.toFixed(2) + "/10 · " + value.toFixed(2) + "/4 · " + rank;
}
