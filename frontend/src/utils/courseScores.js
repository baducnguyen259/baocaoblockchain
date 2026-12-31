// Chọn các cột điểm theo số tín chỉ, riêng môn 8 tín chỉ nhập trực tiếp điểm trung bình thường kỳ.
export function componentKeys(credits) {
  if (credits === 8) return ["regularAverage"];
  return Number.isInteger(credits) && credits >= 2 && credits <= 4
    ? ["regular1", "regular2", "regular3"].slice(0, credits - 1) : [];
}

// Kiểm tra điểm nằm trong khoảng 0 đến 10 và có tối đa hai chữ số thập phân.
export function validMark(mark) {
  return Number.isFinite(mark) && mark >= 0 && mark <= 10 && Math.round(mark * 100) / 100 === mark;
}

// Tính tổng kết từ 30% điểm trung bình thường kỳ và 70% điểm thi, để trống nếu chưa đủ điểm.
export function calculateScores(credits, details) {
  const marks = componentKeys(credits).map(key => details[key]);
  if (!marks.length || !marks.every(validMark)) return { score: "" };

  // Giữ nguyên điểm TB nhập trực tiếp, chỉ làm tròn lên khi tính từ các điểm thành phần.
  const sum = marks.reduce((total, mark) => total + Math.round(mark * 100), 0);
  const averageHundredths = credits === 8 ? sum : Math.ceil(sum / (10 * marks.length)) * 10;
  const score = validMark(details.finalExam)
    ? Math.round((averageHundredths * 3 + Math.round(details.finalExam * 100) * 7) / 10) / 100 : "";
  return { regularAverage: averageHundredths / 100, score };
}
