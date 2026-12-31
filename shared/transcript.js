import { hexlify, randomBytes, sha256, toUtf8Bytes } from "ethers";

export const MAX_FILE_BYTES = 256 * 1024;
export const MAX_COURSES = 60;
const HEX32 = /^0x[\da-f]{64}$/u;
const BASIC_EXTRAS = ["cumulativeGpa", "totalCreditsEarned", "graduationStatus"];

// The column keys are shared by CSV import, the signed document, and the print layout.
export const COURSE_DETAILS = {
  sequence: ["STT", "integer", 9999],
  regular1: ["Thường xuyên 1", "decimal", 10],
  regular2: ["Thường xuyên 2", "decimal", 10],
  regular3: ["Thường xuyên 3", "decimal", 10],
  regular4: ["Thường xuyên 4", "decimal", 10],
  regularAverage: ["TB thường kỳ", "decimal", 10],
  examEligible: ["Được dự thi", "text", 40],
  finalExam: ["Cuối kỳ", "decimal", 10],
  letterGrade: ["Điểm chữ", "text", 8],
  note: ["Ghi chú", "text", 100],
  passed: ["Đạt", "text", 40]
};
export const TERM_DETAILS = {
  termGpa10: ["Điểm trung bình học kỳ hệ 10", "decimal", 10],
  termGpa4: ["Điểm trung bình học kỳ hệ 4", "decimal", 4],
  cumulativeGpa4: ["Điểm trung bình tích lũy (hệ 4)", "decimal", 4],
  registeredCredits: ["Tổng số tín chỉ đã đăng ký", "integer", 9999],
  passedCredits: ["Tổng số tín chỉ đạt", "integer", 9999],
  debtCredits: ["Tổng số tín chỉ nợ tính đến hiện tại", "integer", 9999],
  cumulativeStanding: ["Xếp loại học lực tích lũy", "text", 60],
  termStanding: ["Xếp loại học lực học kỳ", "text", 60],
  academicStatus: ["Xử lý học vụ", "text", 100]
};

/** Từ chối dữ liệu thiếu trường bắt buộc hoặc chứa trường ngoài danh sách cho phép. */
function requireFields(value, names, optional = BASIC_EXTRAS) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Tệp bảng điểm có trường dữ liệu thiếu hoặc không đúng định dạng.");
  }
  // Cho phép các trường bổ sung tùy chọn trong transcript, nhưng không được có trường lạ
  const knownExtra = Object.keys(value).filter((k) => !names.includes(k));
  if (names.some((name) => !Object.hasOwn(value, name)) ||
      knownExtra.some((k) => !optional.includes(k))) {
    throw new Error("Tệp bảng điểm có trường dữ liệu thiếu hoặc không đúng định dạng.");
  }
}

/** Kiểm tra độ dài và loại bỏ đầu vào rỗng, có khoảng trắng ở hai đầu hoặc ký tự điều khiển. */
function text(value, label, maxLength = 100) {
  if (typeof value !== "string" || !value.trim() || value !== value.trim() ||
      value.length > maxLength || /[\u0000-\u001f\u007f]/u.test(value)) {
    throw new Error(`${label} không đúng định dạng (tối đa ${maxLength} ký tự).`);
  }
  return value;
}

/** Kiểm tra giá trị là số nguyên trong khoảng cho phép, tính cả hai đầu mút. */
function integer(value, min, max, label) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${label} phải nằm trong khoảng ${min} đến ${max}.`);
  }
  return value;
}

/** Kiểm tra các trường tùy chọn có mặt và làm tròn số thập phân đến hai chữ số. */
function optionalDetails(value, fields) {
  const details = {};
  for (const [key, [label, type, max]] of Object.entries(fields)) {
    const item = value[key];
    if (item === undefined) continue;
    if (type === "text") details[key] = text(item, label, max);
    else if (type === "integer") details[key] = integer(item, 0, max, label);
    else {
      if (!Number.isFinite(item) || item < 0 || item > max) {
        throw new Error(`${label} phải nằm trong khoảng 0 đến ${max}.`);
      }
      details[key] = Math.round(item * 100) / 100;
    }
  }
  return details;
}

/** Kiểm tra thông tin sinh viên, học kỳ và học phần rồi dựng lại bảng điểm theo cấu trúc chuẩn. */
export function transcriptFields(value) {
  requireFields(value, ["institution", "studentId", "studentName", "program", "term", "courses"],
    [...BASIC_EXTRAS, ...Object.keys(TERM_DETAILS)]);
  if (!Array.isArray(value.courses) || value.courses.length < 1 || value.courses.length > MAX_COURSES) {
    throw new Error(`Bảng điểm cần có từ 1 đến ${MAX_COURSES} học phần.`);
  }
  const codes = new Set();
  const courses = value.courses.map((course) => {
    requireFields(course, ["code", "title", "credits", "scoreHundredths"],
      [...BASIC_EXTRAS, ...Object.keys(COURSE_DETAILS)]);
    const code = text(course.code, "Mã học phần", 24);
    const key = code.toUpperCase();
    if (codes.has(key)) throw new Error(`Mã học phần ${code} bị trùng.`);
    codes.add(key);
    return {
      code,
      title: text(course.title, "Tên học phần"),
      credits: integer(course.credits, 1, 30, "Số tín chỉ"),
      scoreHundredths: course.scoreHundredths === null ? null : integer(course.scoreHundredths, 0, 1000, "Điểm quy đổi"),
      ...optionalDetails(course, COURSE_DETAILS)
    };
  });

  // Các trường học vụ bổ sung (không bắt buộc, không ảnh hưởng fingerprint nếu bỏ qua)
  const extra = {};
  if (value.cumulativeGpa !== undefined && value.cumulativeGpa !== null) {
    const gpa = Number(value.cumulativeGpa);
    if (!Number.isFinite(gpa) || gpa < 0 || gpa > 10) {
      throw new Error("GPA tích lũy phải nằm trong khoảng 0–10.");
    }
    extra.cumulativeGpa = Math.round(gpa * 100) / 100;
  }
  if (value.totalCreditsEarned !== undefined && value.totalCreditsEarned !== null) {
    extra.totalCreditsEarned = integer(Number(value.totalCreditsEarned), 0, 9999, "Tổng tín chỉ tích lũy");
  }
  if (value.graduationStatus !== undefined && value.graduationStatus !== null) {
    extra.graduationStatus = text(String(value.graduationStatus), "Trạng thái tốt nghiệp", 60);
  }

  return {
    institution: text(value.institution, "Đơn vị đào tạo"),
    studentId: text(value.studentId, "Mã sinh viên", 32),
    studentName: text(value.studentName, "Họ và tên"),
    program: text(value.program, "Chương trình đào tạo"),
    term: text(value.term, "Học kỳ", 60),
    courses,
    ...extra,
    ...optionalDetails(value, TERM_DETAILS)
  };
}

/**
 * Băm mã sinh viên với registryId làm pepper để tránh tra cứu chéo giữa các sổ.
 *
 * Lưu ý về bảo mật: registryId là thông tin công khai trên chuỗi. Hàm này
 * ngăn việc dùng rainbow table toàn cục, nhưng không ngăn được brute-force
 * trên mã SV nếu không gian mã nhỏ. Trước khi triển khai dữ liệu thật,
 * cân nhắc HMAC với khóa bí mật của trường (không lưu on-chain).
 *
 * @param {string} studentId   - Mã sinh viên gốc
 * @param {string} registryId  - bytes32 hex của sổ bảng điểm (0x...)
 * @returns {string|null} bytes32 hex hash, hoặc null nếu studentId rỗng
 */
export function hashStudentId(studentId, registryId) {
  const normalized = String(studentId ?? "").trim().toUpperCase();
  if (!normalized) return null;
  if (!registryId) throw new Error("hashStudentId: cần truyền registryId làm pepper.");
  // Format: registryId (bytes32 hex) + ":" + mã SV đã chuẩn hóa
  return sha256(toUtf8Bytes(`${registryId}:${normalized}`));
}

/** Tính mã SHA-256 từ phiên bản, mã sổ, nonce và bảng điểm đã chuẩn hóa. */
export function digestDocument(document) {
  const payload = {
    version: document.version,
    registryId: document.registryId,
    nonce: document.nonce,
    transcript: transcriptFields(document.transcript)
  };
  return sha256(toUtf8Bytes(JSON.stringify(payload)));
}

/** Tạo tệp bảng điểm với nonce ngẫu nhiên và mã xác thực riêng. */
export function createDocument(transcript, registryId) {
  const document = {
    version: 1,
    registryId,
    nonce: hexlify(randomBytes(32)),
    transcript: transcriptFields(transcript)
  };
  return { ...document, fingerprint: digestDocument(document) };
}

/** Kiểm tra cấu trúc tệp và định dạng các mã trước khi chuẩn hóa nội dung bảng điểm. */
export function parseDocument(value) {
  requireFields(value, ["version", "registryId", "nonce", "transcript", "fingerprint"]);
  if (value.version !== 1 || [value.registryId, value.nonce, value.fingerprint]
      .some((item) => typeof item !== "string" || !HEX32.test(item))) {
    throw new Error("Phiên bản hoặc mã xác thực trong tệp bảng điểm không hợp lệ.");
  }
  return { ...value, transcript: transcriptFields(value.transcript) };
}

/** Cộng tín chỉ của mọi môn và chỉ tính trung bình hệ 10 trên các môn đã có điểm. */
export function gradeSummary(courses) {
  const credits = courses.reduce((sum, course) => sum + course.credits, 0);
  const graded = courses.filter(({ scoreHundredths }) => scoreHundredths !== null);
  const gradedCredits = graded.reduce((sum, course) => sum + course.credits, 0);
  const weighted = graded.reduce((sum, course) => sum + course.scoreHundredths * course.credits, 0);
  return { credits, average: gradedCredits === 0 ? null : weighted / (gradedCredits * 100) };
}
