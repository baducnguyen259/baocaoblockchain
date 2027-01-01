import pdfMake from "pdfmake/build/pdfmake.js";
import fonts from "pdfmake/build/vfs_fonts.js";
import QRCode from "qrcode";
import { formatCourseScore, scoreFormat } from "#shared/format.js";
import { courseGrade, gradedTerms } from "#shared/gpa.js";
import { gradeSummary } from "#shared/transcript.js";
import { orderedFiles } from "#shared/transcriptSet.js";
import { courseHeadings, summaryFields, summaryRows } from "./transcriptLayout.js";

pdfMake.addVirtualFileSystem(fonts);

const blue = "#104eac";
const muted = "#516986";

// Dựng bảng học phần với tiêu đề ba hàng và các cột điểm theo mẫu CSV.
function courseTable({ courses, term }) {
  // Để trống ô thiếu điểm và vẫn hiển thị điểm 0.
  const mark = value => value == null ? "" : scoreFormat.format(value);
  // Áp dụng kiểu chữ, màu nền và cách gộp ô cho tiêu đề.
  const heading = (text, span = {}) => ({ text, bold: true, color: "white", fillColor: blue, ...span });
  // Gộp dọc ba hàng tiêu đề cho các cột không có tiêu đề con.
  const fixed = (start, end) => courseHeadings.slice(start, end).map(text => heading(text, { rowSpan: 3, margin: [0, 8, 0, 0] }));
  const rows = courses.map((c, index) => [
    c.sequence ?? index + 1, c.code, { text: c.title, alignment: "left" }, c.credits,
    ...[c.regular1, c.regular2, c.regular3, c.regular4, c.regularAverage].map(mark),
    c.examEligible ?? "", mark(c.finalExam), "", { text: formatCourseScore(c.scoreHundredths), bold: true },
    c.letterGrade ?? "", mark(courseGrade(c.scoreHundredths)?.points), c.note ?? "", c.passed ?? ""
  ]);
  return {
    fontSize: 8.5, alignment: "center", lineHeight: 1.05,
    table: {
      headerRows: 4, keepWithHeaderRows: 1, dontBreakRows: true,
      widths: [20, 72, "*", 28, 27, 27, 27, 27, 38, 35, 27, 27, 35, 24, 25, 40, 60],
      body: [
        [{ text: term + "   ·   " + courses.length + " học phần   ·   " + gradeSummary(courses).credits + " tín chỉ",
          colSpan: 17, alignment: "left", fontSize: 11, color: blue, bold: true, fillColor: "#e6effb", margin: [2, 3] },
          ...Array.from({ length: 16 }, () => ({}))],
        [...fixed(0, 4), heading("Thường xuyên", { colSpan: 4 }), {}, {}, {}, ...fixed(8, 10),
          heading("Cuối kỳ", { colSpan: 2, rowSpan: 2, margin: [0, 6, 0, 0] }), {}, ...fixed(12, 14), heading("Hệ 4", { rowSpan: 3 }), ...fixed(14, 15), heading("Trạng thái", { rowSpan: 3 })],
        [{}, {}, {}, {}, heading("Điểm Hệ số 1", { colSpan: 4 }), {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}, {}],
        [{}, {}, {}, {}, ...["1","2","3","4"].map(n => heading(n)), {}, {}, heading("1"), heading("2"), {}, {}, {}, {}, {}],
        ...rows
      ]
    },
    layout: {
      vLineWidth: () => 0.5, hLineWidth: () => 0.5, hLineColor: () => "#b7cce0", vLineColor: () => "#b7cce0",
      fillColor: i => i < 4 ? blue : i % 2 === 0 ? "#f4f8fe" : null,
      paddingLeft: () => 3, paddingRight: () => 3, paddingTop: i => i < 3 ? 2 : 4, paddingBottom: i => i < 3 ? 2 : 4
    }
  };
}

// Ưu tiên số liệu tổng kết trong bảng điểm và tính các giá trị còn thiếu từ danh sách học phần.
function termSummary(term) {
  const { average } = gradeSummary(term.courses);
  const values = { termGpa10: average, ...term };
  return {
    unbreakable: true, margin: [0, 9, 0, 0], fontSize: 9,
    stack: summaryRows.map(pair => ({
      margin: [0, 1, 0, 1],
      columns: pair.map(key => {
        const [label, type] = summaryFields[key];
        const v = values[key];
        const text = v == null ? "" : type === "decimal" ? scoreFormat.format(v) : String(v);
        return { text: [label + ":  ", { text, bold: true }] };
      })
    }))
  };
}

// In liên tục các kỳ của một sinh viên, chỉ ngắt trang khi hết chỗ.
export async function createTranscriptPdf(files, verificationUrl) {
  const ordered = orderedFiles(files);
  const terms = gradedTerms(ordered.map(file => file.transcript));
  const { institution, studentId, studentName, program } = terms[0];
  const images = verificationUrl ? { verification: await QRCode.toDataURL(verificationUrl, { width: 700, margin: 4 }) } : {};
  const status = verificationUrl
    ? { text: `Xác minh ${terms.length} học kỳ`, link: verificationUrl, color: blue, decoration: "underline" }
    : { text: "BẢN NHÁP · CHƯA PHÁT HÀNH" };
  const doc = {
    pageSize: "A4", pageOrientation: "landscape", pageMargins: [26, 21, 26, 32], images,
    info: { title: `Bảng điểm · ${studentId}` },
    defaultStyle: { fontSize: 10, color: "#102849", lineHeight: 1.18 },
    // Ghi mã sinh viên, trạng thái xác minh và số trang ở cuối mỗi trang.
    footer: (page, total) => ({
      margin: [26, 8], fontSize: 9, color: muted,
      columns: [studentId, { ...status, width: "auto" }, { text: `Trang ${page} / ${total}`, alignment: "right" }]
    }),
    content: [
      { columns: [
            { stack: [
              { text: institution, bold: true, color: blue, fontSize: 12 },
              { text: terms.length > 1 ? "BẢNG ĐIỂM TỔNG HỢP" : "BẢNG ĐIỂM HỌC KỲ", fontSize: 17, bold: true, margin: [0, 3, 0, 3] },
              { text: `${studentName}   ·   ${studentId}`, bold: true, fontSize: 12 },
              { text: program, margin: [0, 3, 0, 0] }
            ] },
            verificationUrl
              ? { image: "verification", width: terms.length > 12 ? 110 : 82, link: verificationUrl }
              : { text: "BẢN NHÁP", color: "#97530c", bold: true, width: "auto" }
          ], columnGap: 20 },
      ...terms.map((term, index) => ({
        margin: [0, 8, 0, 0],
        stack: [
          courseTable(term),
          termSummary(term),
          ...(verificationUrl ? [{ text: "Mã xác thực học kỳ   " + ordered[index].fingerprint, fontSize: 8, color: muted, margin: [0, 12, 0, 0] }] : [])
        ]
      }))
    ]
  };
  const stream = pdfMake.createPdf(doc).getStream();
  return new Promise((resolve, reject) => {
    const chunks = [];
    stream.on("data", chunk => chunks.push(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(new Blob(chunks, { type: "application/pdf" })));
    stream.end();
  });
}
