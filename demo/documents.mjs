import { digestDocument, MAX_FILE_BYTES, parseDocument } from "#shared/transcript.js";

/** Tạo bộ xử lý đọc và lưu tệp demo theo quyền của ví và khoa của giảng viên. */
export function demoDocumentRoutes(registry, registryId, documents, { currentStaff, campus }) {
  return async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    const fingerprint = request.url?.match(/^\/(0x[\da-f]{64})$/u)?.[1];
    if (!fingerprint) return response.writeHead(404).end();

    const staff = currentStaff(request);
    if (!staff) return response.writeHead(403).end();
    let admin;
    try {
      admin = staff.wallet === await registry.administrator();
      const { issuer } = await registry.records(fingerprint);
      if (BigInt(issuer) === 0n || !await registry.authorizedIssuers(staff.wallet) ||
          (request.method !== "GET" && issuer !== staff.wallet)) return response.writeHead(403).end();
    } catch {
      return response.writeHead(503).end();
    }
    if (request.method === "GET") {
      const document = documents.get(fingerprint);
      if (!document) return response.writeHead(404).end();
      const { institution, studentId } = document.transcript;
      if (!admin && !(await campus.facultyStudents(staff.faculty)).some(([school,id]) => school === institution && id === studentId)) {
        return response.writeHead(404).end();
      }
      return response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" })
        .end(JSON.stringify(document));
    }
    if (request.method !== "PUT") return response.writeHead(405).end();
    if (request.headers["content-type"] !== "application/json") return response.writeHead(415).end();

    let body = "";
    let bytes = 0;
    request.setEncoding("utf8");
    try {
      for await (const chunk of request) {
        bytes += Buffer.byteLength(chunk);
        if (bytes > MAX_FILE_BYTES) return response.writeHead(413).end();
        body += chunk;
      }
      const file = parseDocument(JSON.parse(body));
      if (file.registryId !== registryId || file.fingerprint !== fingerprint || digestDocument(file) !== fingerprint) {
        return response.writeHead(400).end();
      }

      if (!admin) await campus.checkStudents(staff, [file]);
      documents.set(fingerprint, file);
      return response.writeHead(204).end();
    } catch (error) {
      return response.writeHead(error.status ?? 400).end();
    }
  };
}
