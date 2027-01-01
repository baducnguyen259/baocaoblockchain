import assert from "node:assert/strict";
import { test } from "node:test";
import { startMobileVerification } from "../demo/verification.mjs";
import { createDocument } from "#shared/transcript.js";
import { setCode } from "#shared/transcriptSet.js";

test("Wi-Fi verification renders ordered results and exposes only the read-only page and assets", async (t) => {
  const registryId = "0x" + "99".repeat(32);
  const files = [2, 1].map((n) => createDocument({
    institution: "Đại học", studentId: "SV01", studentName: "Nguyễn <Minh>", program: "CNTT",
    term: `Học kỳ ${n} · 2025–2026`,
    courses: [{ code: "IT01", title: "Toán & <script>", credits: 3, scoreHundredths: n === 1 ? 0 : 850 }]
  }, registryId));
  const registry = {
    // Giả lập hai bản ghi có cùng ví phát hành và chỉ đánh dấu bản đầu tiên đã thu hồi.
    records: async (hash) => ({
      issuer: "0x" + "11".repeat(20), issuedAt: 1700000000n,
      revokedAt: hash === files[0].fingerprint ? 1700011111n : 0n
    })
  };
  const documents = new Map(files.map((file) => [file.fingerprint, file]));
  const users = new Map([["admin", { wallet: "0x" + "11".repeat(20), fullName: "Nguyễn An", position: "Trưởng phòng" }]]);
  const server = await startMobileVerification("127.0.0.1", 0, registry, registryId, documents, users);
  t.after(() => server.close());
  const origin = "http://127.0.0.1:" + server.address().port;
  const url = origin + "/?r=" + registryId + "&f=" + setCode(files);
  const response = await fetch(url);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Nguyễn An.*Trưởng phòng.*0x1{40}/s);
  assert.match(html, /Nguyễn &lt;Minh&gt;/);
  assert.doesNotMatch(html, /<script/i);
  assert.match(html, /Học kỳ 1.*Học kỳ 2.*Đã thu hồi hoặc thay thế/s);
  const css = html.match(/href="([^"]+\.css)"/)[1];
  assert.equal((await fetch(origin + css)).status, 200);
  for (const path of ["/rpc", "/office", "/demo.json", "/deployment.json", "/src/main.jsx", "/?r=bad"]) {
    assert.equal((await fetch(origin + path)).status, 404, path);
  }
  assert.equal((await fetch(url, { method: "POST" })).status, 405);
});
