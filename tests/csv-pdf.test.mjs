import assert from "node:assert/strict";
import { test } from "node:test";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createTranscriptPdf } from "../frontend/src/pages/issue/transcriptPdf.js";
import { setCode } from "#shared/transcriptSet.js";

// Đọc lại nội dung từng trang để kiểm tra chính tệp người dùng tải xuống.
async function readPages(files, url) {
  const blob = await createTranscriptPdf(files, url);
  const pdf = await getDocument({ data: await blob.arrayBuffer() }).promise;
  try {
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const { width, height } = page.getViewport({ scale: 1 });
      assert.deepEqual([Math.round(width), Math.round(height)], [842, 595]);
      pages.push({
        text: (await page.getTextContent()).items.map(item => item.str).join(" "),
        links: (await page.getAnnotations()).map(item => item.url),
        image: (await page.getOperatorList()).fnArray.includes(OPS.paintImageXObject)
      });
    }
    return pages;
  } finally {
    await pdf.destroy();
  }
}

const files = [1, 2, 9].map(n => ({
  fingerprint: "0x" + String(n).repeat(64),
  transcript: {
    institution: "Trường Đại học Điện lực", program: "Công nghệ thông tin",
    studentId: "SV01", studentName: "Nguyễn Minh Anh", term: "HK" + n,
    courses: [{ code: "0101004588", title: "Đồ án tốt nghiệp", credits: 8,
      regularAverage: 8.5, finalExam: 8.8, scoreHundredths: 871 }]
  }
}));

test("PDF nháp một kỳ có điểm tiếng Việt, không chứa mã QR hoặc liên kết xác minh", async () => {
  const pages = await readPages([files[2]]);
  assert.equal(pages.length, 1);
  assert.match(pages[0].text, /Trường Đại học Điện lực.*BẢN NHÁP.*HK9.*0101004588.*Đồ án tốt nghiệp.*8,71/);
  assert.match(pages[0].text, /STT.*Mã lớp.*Thường xuyên.*Cuối kỳ.*Ghi chú.*Đạt/);
  assert.match(pages[0].text, /Điểm trung bình học kỳ hệ 10.*Điểm trung bình học kỳ hệ 4.*Tổng số tín chỉ.*Xử lý học vụ/);
  assert.equal(pages[0].image, false);
  assert.deepEqual(pages[0].links, []);
});

test("PDF đã cấp sắp đúng thứ tự các kỳ đã chọn và gắn QR cùng liên kết xác minh", async () => {
  const url = "https://example.org/?f=" + setCode([files[0], files[2]]);
  const pages = await readPages([files[2], files[0]], url);
  assert.deepEqual(pages.map(page => page.text.match(/HK\d+/)[0]), ["HK1", "HK9"]);
  for (const page of pages) {
    assert.doesNotMatch(page.text, /BẢN NHÁP|HK2/);
    assert.ok(page.links.includes(url));
    assert.ok(page.image);
  }
});

test("Không gộp bảng điểm của hai sinh viên vào một PDF", async () => {
  const other = { ...files[1], transcript: { ...files[1].transcript, studentId: "SV02" } };
  await assert.rejects(createTranscriptPdf([files[0], other]), /cùng một sinh viên/);
});
