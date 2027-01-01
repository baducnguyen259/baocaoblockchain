import assert from "node:assert/strict";
import { test } from "node:test";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { createTranscriptPdf } from "#shared/transcriptPdf.js";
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
  assert.match(pages[0].text, /STT.*Mã lớp.*Thường xuyên.*Cuối kỳ.*Hệ 4.*Ghi chú.*Trạng thái/);
  assert.match(pages[0].text, /Điểm trung bình học kỳ hệ 10.*Điểm trung bình học kỳ hệ 4.*Tổng số tín chỉ.*Xử lý học vụ/);
  assert.equal(pages[0].image, false);
  assert.deepEqual(pages[0].links, []);
});

test("PDF tính lại B+ và hệ 4 từ điểm tổng kết gốc", async () => {
  const term = files[0].transcript;
  const [page] = await readPages([{ transcript: { ...term, termGpa4: 3,
    courses: [{ ...term.courses[0], scoreHundredths: 841, letterGrade: "B" }] } }]);
  assert.match(page.text, /8,41\s+B\+\s+3,50\s+Đạt\s+\(Khá\s+giỏi\)/);
  assert.match(page.text, /học kỳ hệ 4:\s+3,50/);
});

test("PDF đã cấp sắp đúng thứ tự các kỳ trong cùng một tài liệu và gắn QR cùng liên kết xác minh", async () => {
  const url = "https://example.org/?f=" + setCode([files[0], files[2]]);
  const pages = await readPages([files[2], files[0]], url);
  assert.equal(pages.length, 1);
  assert.match(pages[0].text, /BẢNG ĐIỂM TỔNG HỢP.*HK1.*HK9/);
  for (const page of pages) {
    assert.doesNotMatch(page.text, /BẢN NHÁP|HK2/);
    assert.ok(page.links.includes(url));
    assert.ok(page.image);
  }
});

test("In chung 60 học phần trong 9 kỳ theo thứ tự và không mất dòng khi sang trang", async () => {
  const terms = [6,10,8,8,7,8,8,3,2].map((count, i) => ({
    transcript: { ...files[0].transcript, term: "HK" + (i + 1),
      courses: Array.from({ length: count }, (_, j) => ({ ...files[0].transcript.courses[0], code: "HP" + i + "-" + j })) }
  }));
  const pages = await readPages([...terms].reverse());
  const text = pages.map(page => page.text).join(" ");
  assert.ok(pages.length > 1 && pages.length < 9);
  assert.deepEqual(text.match(/HP\d-\d/g), terms.flatMap(t => t.transcript.courses.map(c => c.code)));
  assert.equal(text.match(/BẢNG ĐIỂM TỔNG HỢP/g).length, 1);
});

test("Không gộp bảng điểm của hai sinh viên vào một PDF", async () => {
  const other = { ...files[1], transcript: { ...files[1].transcript, studentId: "SV02" } };
  await assert.rejects(createTranscriptPdf([files[0], other]), /cùng một sinh viên/);
});
