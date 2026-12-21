import { once } from "node:events";
import { createServer } from "node:http";
import { ZeroAddress } from "ethers";
import { digestDocument, gradeSummary } from "#shared/transcript.js";
import { dateFormat, formatCourseScore, scoreFormat } from "#shared/format.js";
import { orderedFiles, readSetCode } from "#shared/transcriptSet.js";

function escapeText(value) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function renderPage(files, records) {
  const { studentName, studentId, institution, program } = files[0].transcript;
  const valid = records.every((record) => !record.revokedAt);
  const sections = files.map(({ transcript, fingerprint }, index) => {
    const record = records[index];
    const summary = gradeSummary(transcript.courses);
    const average = transcript.termGpa10 ?? summary.average;
    const rows = transcript.courses.map((course) => `<tr>
      <td>${escapeText(course.title)}<small>${escapeText(course.code)}</small></td>
      <td>${course.credits}</td><td>${formatCourseScore(course.scoreHundredths) || "—"}</td>
    </tr>`).join("");
    return `<section>
      <h2>${escapeText(transcript.term)}</h2>
      ${record.revokedAt ? '<strong class="bad">Đã thu hồi hoặc thay thế</strong>' : ""}
      <p>${summary.credits} tín chỉ · Điểm trung bình ${average === null ? "—" : scoreFormat.format(average)}</p>
      <table><thead><tr><th>Học phần</th><th>TC</th><th>Điểm</th></tr></thead><tbody>${rows}</tbody></table>
      <details><summary>Thông tin phát hành</summary>
        <p>${dateFormat.format(Number(record.issuedAt) * 1000)} · Ví phát hành ${record.issuer}</p>
        <p>Mã xác thực ${fingerprint}</p>
      </details></section>`;
  }).join("");
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Xác minh bảng điểm</title><style>
      body{background:#f3f8fd;color:#18304b;font:16px/1.5 "Segoe UI",sans-serif;max-width:680px;margin:auto;padding:16px;overflow-wrap:anywhere}
      h1{font-size:1.45rem;margin:8px 0}h2{font-size:1.1rem;margin:0}p{margin:5px 0}
      strong{color:#087048}.bad{color:#a02f29}section{padding:16px;margin:16px 0;background:white;border:1px solid #d7e5f2;border-radius:12px}
      table{border-collapse:collapse;width:100%;margin:12px 0}td,th{text-align:right;padding:8px 4px;border-bottom:1px solid #d7e5f2}
      td:first-child,th:first-child{text-align:left}th{background:#eaf5ff;white-space:nowrap}
      small,details{display:block;color:#4b6380;font-size:.86rem}summary{cursor:pointer;color:#1465b5}
    </style></head><body><small>BLOCKCHAIN · MẠNG DEMO</small>
    <h1>${escapeText(studentName)} · ${escapeText(studentId)}</h1>
    <p>${escapeText(institution)} · ${escapeText(program)}</p>
    ${valid ? `<strong>Đã xác minh ${files.length} học kỳ</strong>` : '<strong class="bad">Có học kỳ không còn hiệu lực</strong>'}
    ${sections}</body></html>`;
}

// The Wi-Fi listener exposes only the read-only result, never Vite or Hardhat RPC.
export async function startMobileVerification(host, port, registry, registryId, documents) {
  const server = createServer(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
    response.setHeader("Content-Type", "text/plain; charset=utf-8");
    if (request.method !== "GET") return response.writeHead(405).end();
    if (!request.url.startsWith("/?")) return response.writeHead(404).end();
    const query = new URLSearchParams(request.url.slice(2));
    if (query.get("r") !== registryId) {
      return response.writeHead(404).end("Liên kết không thuộc phiên demo này.");
    }
    const hashes = readSetCode(query.get("f") ?? "");
    const files = hashes.map((hash) => documents.get(hash));
    if (!files.length || files.some((file, index) => !file || digestDocument(file) !== hashes[index])) {
      return response.writeHead(404).end("Không tìm thấy đủ bảng điểm khớp với mã QR.");
    }
    let ordered;
    try {
      ordered = orderedFiles(files);
    } catch (error) {
      return response.writeHead(400).end(error.message);
    }
    try {
      const records = await Promise.all(ordered.map((file) => registry.records(file.fingerprint)));
      if (records.some((record) => record.issuer === ZeroAddress)) return response.writeHead(404).end("Thiếu bản ghi phát hành.");
      const page = renderPage(ordered, records);
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page);
    } catch {
      response.writeHead(503).end("Chưa thể đối chiếu bảng điểm với blockchain.");
    }
  });
  server.listen(port, host);
  await once(server, "listening");
  return server;
}
