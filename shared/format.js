export const scoreFormat = new Intl.NumberFormat("vi-VN", {
  minimumFractionDigits: 2, maximumFractionDigits: 2
});
export const dateFormat = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short", timeStyle: "short"
});

export function formatCourseScore(scoreHundredths) {
  return scoreHundredths === null ? "" : scoreFormat.format(scoreHundredths / 100);
}
