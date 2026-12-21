/** Gửi mã trạng thái và dữ liệu JSON, đồng thời yêu cầu trình duyệt không lưu bản sao. */
export function send(response, status, data) {
  response.writeHead(status, { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(data));
}

/** Tạo lỗi kèm mã HTTP để bộ định tuyến trả đúng trạng thái và thông báo cho người gọi. */
export function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

/**
 * Đọc từng phần của thân yêu cầu để giới hạn số byte trước khi phân tích JSON.
 * Báo lỗi 415 nếu sai loại nội dung, 413 nếu quá lớn và 400 nếu sai cú pháp JSON.
 */
export async function readJson(request, limit = 8192) {
  if (request.headers["content-type"] !== "application/json") throw fail(415, "Cần gửi dữ liệu JSON.");
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) {
      request.resume();
      throw fail(413, "Dữ liệu vượt quá kích thước cho phép.");
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw fail(400, "JSON không hợp lệ.");
  }
}
