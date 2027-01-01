import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import { createRequire } from "node:module";
import { courseGrade, gpa } from "#shared/gpa.js";

const resolve = createRequire(import.meta.url).resolve;
/** Tạo tệp PDF chứa thông tin sinh viên, điểm học phần và mã QR xác thực. */
export async function transcriptPdf(file, origin) {
  const doc = new PDFDocument({ size: "A4", margin: 48 });
  const chunks = [];
  doc.on("data", chunk => chunks.push(chunk));
  const done = new Promise((ok, fail) => {
    doc.on("end", () => ok(Buffer.concat(chunks)));
    doc.on("error", fail);
  });
  const { studentName, studentId, program, institution, term, courses } = file.transcript;
  const url = new URL(origin);
  url.searchParams.set("r", file.registryId);
  url.searchParams.set("f", file.fingerprint);
  const qr = await QRCode.toBuffer(url.href);
  doc.font(resolve("dejavu-fonts-ttf/ttf/DejaVuSans.ttf"));
  doc.image(qr, 444, 36, { width: 106 });
  doc.fillColor("#155694").fontSize(19).text("BẢNG ĐIỂM HỌC KỲ", { width: 380 });
  doc.fontSize(11).text(institution, { width: 380 }).moveDown()
    .fillColor("#18304b").text(studentName + "  /  " + studentId, { width: 380 })
    .text(program, { width: 380 }).text(term, { width: 380 });
  doc.y = Math.max(doc.y + 20, 162);
  const widths = [87, 207, 26, 43, 60, 46];
  // Dùng chung độ rộng và tâm cột cho tiêu đề và các dòng điểm.
  function row(...values) {
    const height = Math.max(...values.map((v,i) => doc.heightOfString(v,{width:widths[i]}))) + 15;
    if (doc.y + height > 780) doc.addPage();
    const y = doc.y;
    let x = 48;
    values.forEach((value,i) => {
      doc.text(value, x, y, { width: widths[i], align: i < 2 ? "left" : "center" });
      x += widths[i] + 6;
    });
    doc.moveTo(48,y+height-7).lineTo(547,y+height-7).strokeColor("#c6daee").stroke();
    doc.x = 48;
    doc.y = y + height;
  }
  doc.fontSize(10).fillColor("#155694");
  row("Mã môn","Học phần","TC","Điểm","Điểm chữ","Hệ 4");
  doc.fillColor("#18304b");
  for (const c of courses) {
    const grade = courseGrade(c.scoreHundredths);
    row(c.code, c.title, String(c.credits), grade ? (c.scoreHundredths / 100).toFixed(2) : "—",
      grade?.letter ?? "—", grade ? grade.points.toFixed(1).replace(".", ",") + "/4" : "—");
  }
  doc.moveDown().fontSize(12).text("GPA tham khảo   " + gpa(courses));
  doc.moveDown().fontSize(9).text("Mã xác thực   " + file.fingerprint)
    .text("Quét QR để tra trạng thái. Tải tệp gốc lên mục Xác minh lô để kiểm tra toàn bộ PDF.");
  doc.end();
  return done;
}
