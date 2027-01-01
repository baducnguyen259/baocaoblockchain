import { gradedTerms } from "#shared/gpa.js";
import { COURSE_DETAILS, MAX_COURSES, TERM_DETAILS, transcriptFields } from "#shared/transcript.js";
import { calculateScores, componentKeys, validMark } from "./courseScores.js";
import { courseHeadings, summaryFields, summaryRows } from "#shared/transcriptLayout.js";

/**
 * Parse CSV bảng điểm hàng loạt.
 * Cột bắt buộc: studentId, studentName, institution, program, term,
 *               courseCode, courseTitle, credits, regular1…3 (8 tín chỉ dùng regularAverage), finalExam
 * Cột tùy chọn: cumulativeGpa, totalCreditsEarned, graduationStatus
 * Các dòng cùng studentId + term được gom thành 1 bảng điểm.
 * Mọi lỗi đều kèm số dòng CSV. Toàn bộ dữ liệu được validate trước khi
 * trả về — không giao dịch nào được gửi nếu có một dòng sai.
 */
// Tách các ô trên một dòng, giữ dấu phẩy và giải mã dấu nháy kép trong ô được bao bằng nháy kép.
function parseCsvLine(line) {
  const cells = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "\"") {
      if (inQuotes && line[i + 1] === "\"") { current += "\""; i += 1; }
      else { inQuotes = !inQuotes; }
    } else if (ch === "," && !inQuotes) {
      cells.push(current.trim()); current = "";
    } else {
      current += ch;
    }
  }
  if (inQuotes) throw new Error("Dấu ngoặc kép chưa được đóng.");
  cells.push(current.trim());
  return cells;
}

// Loại khoảng trắng hai đầu và báo số dòng nếu ô bắt buộc bị bỏ trống.
function requireText(value, label, lineNum) {
  const v = String(value ?? "").trim();
  if (!v) throw new Error(`Dòng ${lineNum}: ô "${label}" không được để trống.`);
  return v;
}

// Kiểm tra dữ liệu bắt buộc của sinh viên và học phần trên từng dòng.
function validateRow(row, idx, lineNum) {
  // Đọc ô theo tên cột và trả về chuỗi rỗng nếu thiếu dữ liệu.
  const get = (col) => (row[idx[col]] ?? "");

  const studentId   = requireText(get("studentid"),   "studentId",   lineNum);
  const studentName = requireText(get("studentname"), "studentName", lineNum);
  const institution = requireText(get("institution"), "institution", lineNum);
  const program     = requireText(get("program"),     "program",     lineNum);
  const term        = requireText(get("term"),        "term",        lineNum);
  const code        = requireText(get("coursecode"),  "courseCode",  lineNum);
  const title       = requireText(get("coursetitle"), "courseTitle", lineNum);

  const creditsStr = get("credits").trim();
  if (!creditsStr) throw new Error(`Dòng ${lineNum}: ô "credits" không được để trống.`);
  const credits = Number(creditsStr);
  if (!componentKeys(credits).length) {
    throw new Error(`Dòng ${lineNum}: số tín chỉ "${creditsStr}" không hợp lệ (chỉ nhận 2, 3, 4 hoặc 8).`);
  }

  return { studentId, studentName, institution, program, term, code, title, credits };
}

// Xác định điểm tổng kết theo trạng thái chấm điểm và các cột điểm có trong tệp.
function readScore(row, idx, credits, details) {
  const score = row[idx.score];
  const keys = ["regular1", "regular2", "regular3", "regular4", "finalExam"];
  if (row[idx.gradestatus]?.toLowerCase() === "ungraded") {
    if (score || details.regularAverage !== undefined || keys.some(key => details[key] !== undefined)) {
      throw new Error("Học phần chưa có điểm phải để trống các ô điểm.");
    }
    return null;
  }
  // Tệp cũ chỉ nhập tổng kết, không có cột cuối kỳ.
  if (idx.finalexam === -1 && credits !== 8) {
    if (!score || !validMark(Number(score))) throw new Error("Cần điểm tổng kết từ 0 đến 10.");
    return Math.round(Number(score) * 100);
  }
  if (credits === 8 && !validMark(details.regularAverage)) {
    throw new Error("Học phần 8 tín chỉ cần điểm TB (regularAverage) từ 0 đến 10, tối đa 2 chữ số thập phân.");
  }
  const required = [...componentKeys(credits), "finalExam"];
  for (const key of keys) {
    if (required.includes(key)) {
      if (!validMark(details[key])) throw new Error(`Cần điểm ${key} từ 0 đến 10, tối đa 2 chữ số thập phân.`);
    } else if (details[key] !== undefined) {
      throw new Error(`Học phần ${credits} tín chỉ phải để trống ${key}.`);
    }
  }
  const result = calculateScores(credits, details);
  if (score && Number(score) !== result.score) throw new Error(`Điểm score phải bằng ${result.score} hoặc để trống.`);
  if (details.regularAverage !== undefined && details.regularAverage !== result.regularAverage) {
    throw new Error(`Điểm regularAverage phải bằng ${result.regularAverage} hoặc để trống.`);
  }
  details.regularAverage = result.regularAverage;
  return Math.round(result.score * 100);
}

// Đọc và kiểm tra các trường tích lũy và tình trạng tốt nghiệp nếu có.
function parseOptionalExtra(row, idx, lineNum) {
  const extra = {};
  // cumulativeGpa
  if (idx.cumulativegpa !== undefined && idx.cumulativegpa !== -1) {
    const v = (row[idx.cumulativegpa] ?? "").trim();
    if (v) {
      const gpa = Number(v);
      if (!Number.isFinite(gpa) || gpa < 0 || gpa > 10) {
        throw new Error(`Dòng ${lineNum}: cumulativeGpa "${v}" không hợp lệ (0–10).`);
      }
      extra.cumulativeGpa = Math.round(gpa * 100) / 100;
    }
  }
  // totalCreditsEarned
  if (idx.totalcreditsearned !== undefined && idx.totalcreditsearned !== -1) {
    const v = (row[idx.totalcreditsearned] ?? "").trim();
    if (v) {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > 9999) {
        throw new Error(`Dòng ${lineNum}: totalCreditsEarned "${v}" không hợp lệ (0–9999).`);
      }
      extra.totalCreditsEarned = n;
    }
  }
  // graduationStatus
  if (idx.graduationstatus !== undefined && idx.graduationstatus !== -1) {
    const v = (row[idx.graduationstatus] ?? "").trim();
    if (v) extra.graduationStatus = v;
  }
  return extra;
}

// Chuyển từng khối học kỳ sang các dòng dữ liệu dùng chung với mẫu CSV cũ.
function semesterRows(lines) {
  const identity = parseCsvLine(lines[0].text);
  const labels = ["Mã sinh viên", "Họ và tên", "Trường", "Ngành"];
  if (labels.some((label, i) => identity[i * 2] !== label)) throw new Error("Dòng 1: sai tiêu đề thông tin sinh viên.");
  const student = labels.map((_, i) => identity[i * 2 + 1]);
  const columns = ["sequence", "courseCode", "courseTitle", "credits", "regular1", "regular2", "regular3", "regular4",
    "regularAverage", "examEligible", "finalExam", "finalExam2", "score", "letterGrade", "note", "passed"];
  const rows = [];
  let i = 1;
  while (i < lines.length) {
    const [label, term] = parseCsvLine(lines[i].text);
    if (label !== "Học kỳ" || !term) throw new Error(`Dòng ${lines[i].lineNum}: thiếu tên học kỳ.`);
    const headings = parseCsvLine(lines[++i]?.text ?? "");
    if (courseHeadings.some((name, j) => headings[j] !== name)) throw new Error(`Sai tiêu đề học phần của ${term}.`);
    const start = ++i;
    while (i < lines.length && /^\d+$/.test(parseCsvLine(lines[i].text)[0])) i++;
    if (start === i) throw new Error(`${term} chưa có học phần.`);
    const courses = lines.slice(start, i);
    const summary = [];
    for (const pair of summaryRows) {
      const cells = parseCsvLine(lines[i++]?.text ?? "");
      pair.forEach((key, j) => {
        const [name, type] = summaryFields[key];
        if (cells[2 * j] !== name) throw new Error(`${term}: thiếu mục ${name}.`);
        const value = cells[2 * j + 1] ?? "";
        summary.push(type === "decimal" ? value.replace(",", ".") : value);
      });
    }
    for (const { text, lineNum } of courses) {
      const cells = parseCsvLine(text);
      if (cells[11]) throw new Error(`Dòng ${lineNum}: chưa hỗ trợ tính điểm thi lần 2.`);
      const marks = columns.map((key, j) => {
        const value = cells[j] ?? "";
        return key === "score" || COURSE_DETAILS[key]?.[1] === "decimal" ? value.replace(",", ".") : value;
      });
      rows.push({ lineNum, cells: [...student, term, ...marks, ...summary] });
    }
  }
  return { headers: ["studentId", "studentName", "institution", "program", "term", ...columns, ...summaryRows.flat()], rows };
}

// Đọc mẫu CSV theo học kỳ hoặc theo từng dòng rồi gom học phần theo sinh viên và kỳ học.
export function parseTranscriptCsv(csvText) {
  const clean = csvText.replace(/^\uFEFF/, "");
  if (!clean.trim()) throw new Error("Tệp CSV trống.");
  const lines = clean.split(/\r?\n/)
    .map((text, i) => ({ text, lineNum: i + 1 }))
    .filter(({ text }) => text.trim());
  if (lines.length < 2) throw new Error("CSV cần có dòng tiêu đề và ít nhất 1 dòng dữ liệu.");

  const first = parseCsvLine(lines[0].text);
  const table = first[0] === "Mã sinh viên" ? semesterRows(lines) : { headers: first, rows: lines.slice(1) };
  const headers = table.headers.map((h) => h.toLowerCase().trim());
  const required = ["studentid", "studentname", "institution", "program", "term",
    "coursecode", "coursetitle", "credits"];
  if (!headers.includes("score") || headers.some(h => /^regular(\d+|average)$|^finalexam$/.test(h))) {
    if (!headers.includes("regularaverage")) required.push("regular1");
    required.push("finalexam");
  }
  const duplicate = headers.find((h, i) => h && headers.indexOf(h) !== i);
  if (duplicate) throw new Error(`CSV trùng cột: ${duplicate}`);
  const idx = Object.fromEntries(required.map((col) => [col, headers.indexOf(col)]));
  const missing = required.filter((col) => idx[col] === -1);
  if (missing.length) throw new Error(`CSV thiếu cột: ${missing.join(", ")}`);

  // Cột tùy chọn — không bắt buộc
  const detailKeys = [...Object.keys(COURSE_DETAILS), ...Object.keys(TERM_DETAILS)];
  for (const col of ["score", "cumulativegpa", "totalcreditsearned", "graduationstatus", "gradestatus",
    ...detailKeys.map((key) => key.toLowerCase())]) {
    idx[col] = headers.indexOf(col);
  }

  const groups = new Map();
  const errors = [];
  for (const { text, lineNum, cells } of table.rows) {
    try {
      const row = cells ?? parseCsvLine(text);
      if (row.length > headers.length) throw new Error("Số ô vượt quá số cột trong tiêu đề.");
      const { code, title, credits, ...student } = validateRow(row, idx, lineNum);
      // Đọc các ô chi tiết có dữ liệu và chuyển về kiểu số hoặc văn bản theo khai báo.
      function readDetails(fields) {
        const details = {};
        for (const [key, [, type]] of Object.entries(fields)) {
          const cell = row[idx[key.toLowerCase()]];
          if (cell) details[key] = type === "text" ? cell : Number(cell);
        }
        return details;
      }
      const extra = { ...parseOptionalExtra(row, idx, lineNum), ...readDetails(TERM_DETAILS) };
      const details = readDetails(COURSE_DETAILS);
      const scoreHundredths = readScore(row, idx, credits, details);
      const course = { code, title, credits, scoreHundredths, ...details };
      const value = transcriptFields({ ...student, ...extra, courses: [course] });
      const key = JSON.stringify([student.studentId, student.term]);
      const group = groups.get(key);
      if (!group) {
        groups.set(key, { data: value, firstLine: lineNum });
        continue;
      }
      const { data, firstLine } = group;
      for (const field of [...Object.keys(student), ...Object.keys(extra)]) {
        if (data[field] !== undefined && data[field] !== value[field]) {
          throw new Error(`Giá trị "${field}" mâu thuẫn với bảng điểm bắt đầu ở dòng ${firstLine}.`);
        }
      }
      if (data.courses.some((item) => item.code.toUpperCase() === code.toUpperCase())) {
        throw new Error(`Mã học phần ${code} bị trùng.`);
      }
      if (data.courses.length >= MAX_COURSES) {
        throw new Error(`Bảng điểm vượt quá ${MAX_COURSES} học phần.`);
      }
      for (const field of Object.keys(extra)) data[field] = value[field];
      data.courses.push(value.courses[0]);
    } catch (error) {
      errors.push(error.message.startsWith("Dòng ") ? error.message : `Dòng ${lineNum}: ${error.message}`);
    }
  }
  if (errors.length) throw new AggregateError(errors, `Tìm thấy lỗi ở ${errors.length} dòng CSV.`);
  return gradedTerms(Array.from(groups.values(), ({ data }) => data));
}

const identityPlaceholders = {
  studentId: "[MSSV]",
  studentName: "[Họ tên]",
  institution: "[Trường]",
  program: "[Ngành]"
};

// Tìm các trường thông tin sinh viên vẫn chứa giá trị giữ chỗ.
export function missingCsvIdentityFields(transcript) {
  return Object.keys(identityPlaceholders).filter((field) => transcript[field] === identityPlaceholders[field]);
}

// Bổ sung các trường còn thiếu trên bản sao và giữ nguyên thông tin đã có.
export function fillCsvIdentity(transcript, identity) {
  const completed = { ...transcript };
  for (const field of missingCsvIdentityFields(transcript)) {
    const value = identity[field]?.trim();
    if (!value || Object.values(identityPlaceholders).includes(value)) {
      throw new Error("Hãy điền đủ thông tin sinh viên trước khi áp dụng.");
    }
    completed[field] = value;
  }
  return transcriptFields(completed);
}
