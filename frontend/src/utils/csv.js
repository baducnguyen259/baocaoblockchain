import { COURSE_DETAILS, MAX_COURSES, TERM_DETAILS, transcriptFields } from "#shared/transcript.js";

/**
 * Parse CSV bảng điểm hàng loạt.
 * Cột bắt buộc: studentId, studentName, institution, program, term,
 *               courseCode, courseTitle, credits, score
 * Cột tùy chọn: cumulativeGpa, totalCreditsEarned, graduationStatus
 * Các dòng cùng studentId + term được gom thành 1 bảng điểm.
 * Mọi lỗi đều kèm số dòng CSV. Toàn bộ dữ liệu được validate trước khi
 * trả về — không giao dịch nào được gửi nếu có một dòng sai.
 */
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

function requireText(value, label, lineNum) {
  const v = String(value ?? "").trim();
  if (!v) throw new Error(`Dòng ${lineNum}: ô "${label}" không được để trống.`);
  return v;
}

function validateRow(row, idx, lineNum) {
  const get = (col) => (row[idx[col]] ?? "");

  const studentId   = requireText(get("studentid"),   "studentId",   lineNum);
  const studentName = requireText(get("studentname"), "studentName", lineNum);
  const institution = requireText(get("institution"), "institution", lineNum);
  const program     = requireText(get("program"),     "program",     lineNum);
  const term        = requireText(get("term"),        "term",        lineNum);
  const code        = requireText(get("coursecode"),  "courseCode",  lineNum);
  const title       = requireText(get("coursetitle"), "courseTitle", lineNum);

  // Credits — phải là số nguyên 1–30, không được trống
  const creditsStr = get("credits").trim();
  if (!creditsStr) throw new Error(`Dòng ${lineNum}: ô "credits" không được để trống.`);
  const credits = Number(creditsStr);
  if (!Number.isInteger(credits) || credits < 1 || credits > 30) {
    throw new Error(`Dòng ${lineNum}: số tín chỉ "${creditsStr}" không hợp lệ (cần số nguyên 1–30).`);
  }

  const scoreStr = get("score").trim();
  const ungraded = get("gradestatus").toLowerCase() === "ungraded";
  if (!scoreStr && !ungraded) throw new Error(`Dòng ${lineNum}: ô "score" không được để trống.`);
  if (scoreStr && ungraded) throw new Error(`Dòng ${lineNum}: học phần đã có điểm không thể đánh dấu chưa có điểm.`);
  const scoreNum = Number(scoreStr);
  if (!Number.isFinite(scoreNum) || scoreNum < 0 || scoreNum > 10) {
    throw new Error(`Dòng ${lineNum}: điểm "${scoreStr}" không hợp lệ (cần số từ 0 đến 10).`);
  }
  const scoreHundredths = ungraded ? null : Math.round(scoreNum * 100);

  return { studentId, studentName, institution, program, term, code, title, credits, scoreHundredths };
}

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

export function parseTranscriptCsv(csvText) {
  const clean = csvText.replace(/^\uFEFF/, "");
  if (!clean.trim()) throw new Error("Tệp CSV trống.");
  const lines = clean.split(/\r?\n/)
    .map((text, i) => ({ text, lineNum: i + 1 }))
    .filter(({ text }) => text.trim());
  if (lines.length < 2) throw new Error("CSV cần có dòng tiêu đề và ít nhất 1 dòng dữ liệu.");

  const headers = parseCsvLine(lines[0].text).map((h) => h.toLowerCase().trim());
  const required = ["studentid", "studentname", "institution", "program", "term",
    "coursecode", "coursetitle", "credits", "score"];
  const idx = Object.fromEntries(required.map((col) => [col, headers.indexOf(col)]));
  const missing = required.filter((col) => idx[col] === -1);
  if (missing.length) throw new Error(`CSV thiếu cột: ${missing.join(", ")}`);

  // Cột tùy chọn — không bắt buộc
  const detailKeys = [...Object.keys(COURSE_DETAILS), ...Object.keys(TERM_DETAILS)];
  for (const col of ["cumulativegpa", "totalcreditsearned", "graduationstatus", "gradestatus",
    ...detailKeys.map((key) => key.toLowerCase())]) {
    idx[col] = headers.indexOf(col);
  }

  const groups = new Map();
  const errors = [];
  for (const { text, lineNum } of lines.slice(1)) {
    try {
      const row = parseCsvLine(text);
      if (row.length > headers.length) throw new Error("Số ô vượt quá số cột trong tiêu đề.");
      const { code, title, credits, scoreHundredths, ...student } = validateRow(row, idx, lineNum);
      function readDetails(fields) {
        const details = {};
        for (const [key, [, type]] of Object.entries(fields)) {
          const cell = row[idx[key.toLowerCase()]];
          if (cell) details[key] = type === "text" ? cell : Number(cell);
        }
        return details;
      }
      const extra = { ...parseOptionalExtra(row, idx, lineNum), ...readDetails(TERM_DETAILS) };
      const course = { code, title, credits, scoreHundredths, ...readDetails(COURSE_DETAILS) };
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
  return Array.from(groups.values()).map(({ data }) => data);
}

const identityPlaceholders = {
  studentId: "[MSSV]",
  studentName: "[Họ tên]",
  institution: "[Trường]",
  program: "[Ngành]"
};

export function missingCsvIdentityFields(transcript) {
  return Object.keys(identityPlaceholders).filter((field) => transcript[field] === identityPlaceholders[field]);
}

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
