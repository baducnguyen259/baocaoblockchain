export function componentKeys(credits) {
  return Number.isInteger(credits) && credits >= 2 && credits <= 4
    ? ["regular1", "regular2", "regular3"].slice(0, credits - 1) : [];
}

export function validMark(mark) {
  return Number.isFinite(mark) && mark >= 0 && mark <= 10 && Math.round(mark * 100) / 100 === mark;
}

export function calculateScores(credits, details) {
  const marks = componentKeys(credits).map(key => details[key]);
  if (!marks.length || !marks.every(validMark)) return { score: "" };

  // Tính bằng số nguyên để tránh làm tròn lên nhầm khi trung bình đã đúng một chữ số.
  const sum = marks.reduce((total, mark) => total + Math.round(mark * 100), 0);
  const tenths = Math.ceil(sum / (10 * marks.length));
  const score = validMark(details.finalExam)
    ? Math.round((tenths * 30 + Math.round(details.finalExam * 100) * 7) / 10) / 100 : "";
  return { regularAverage: tenths / 10, score };
}
