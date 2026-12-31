export const scoreFormat = new Intl.NumberFormat("vi-VN", {
  minimumFractionDigits: 2, maximumFractionDigits: 2
});
export const dateFormat = new Intl.DateTimeFormat("vi-VN", {
  dateStyle: "short", timeStyle: "short"
});

/** Đổi điểm lưu theo đơn vị một phần trăm sang dạng thập phân tiếng Việt, để trống nếu chưa có điểm. */
export function formatCourseScore(scoreHundredths) {
  return scoreHundredths === null ? "" : scoreFormat.format(scoreHundredths / 100);
}
