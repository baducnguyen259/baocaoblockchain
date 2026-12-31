import { TERM_DETAILS } from "#shared/transcript.js";

export const courseHeadings = [
  "STT", "Mã lớp học phần", "Tên môn học/học phần", "Số tín chỉ",
  "Thường xuyên 1", "Thường xuyên 2", "Thường xuyên 3", "Thường xuyên 4",
  "TB thường kỳ", "Được dự thi", "Cuối kỳ 1", "Cuối kỳ 2", "Điểm tổng kết", "Điểm chữ", "Ghi chú", "Đạt"
];

export const summaryRows = [
  ["termGpa10", "termGpa4"],
  ["cumulativeGpa", "cumulativeGpa4"],
  ["registeredCredits", "totalCreditsEarned"],
  ["passedCredits", "debtCredits"],
  ["cumulativeStanding", "termStanding"],
  ["academicStatus"]
];

export const summaryFields = {
  ...TERM_DETAILS,
  cumulativeGpa: ["Điểm trung bình tích lũy", "decimal"],
  totalCreditsEarned: ["Tổng số tín chỉ tích lũy", "integer"]
};
