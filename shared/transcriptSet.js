import { concat, decodeBase64, encodeBase64, hexlify } from "ethers";
import { academicTermKey, compareAcademicTerms, MAX_TERMS } from "#shared/academicTerms.js";

/** Kiểm tra các tệp cùng trường, cùng sinh viên và không trùng học kỳ rồi sắp xếp theo thời gian. */
export function orderedFiles(files) {
  if (!files.length || files.length > MAX_TERMS) throw new Error(`Cần chọn từ 1 đến ${MAX_TERMS} học kỳ.`);
  const { studentId, institution } = files[0].transcript;
  const terms = new Set();
  for (const { transcript } of files) {
    if (transcript.studentId !== studentId || transcript.institution !== institution) {
      throw new Error("Hãy chọn các học kỳ của cùng một sinh viên và cùng đơn vị đào tạo.");
    }
    const key = academicTermKey(transcript.term);
    if (terms.has(key)) throw new Error(`Có nhiều bảng điểm cho ${transcript.term}. Hãy chọn một bản mỗi học kỳ.`);
    terms.add(key);
  }
  return [...files].sort((a, b) => compareAcademicTerms(a.transcript.term, b.transcript.term));
}

// Giữ nguyên mã đơn hoặc gộp nhiều mã xác thực thành chuỗi dùng trong URL của mã QR.
export function setCode(files) {
  if (files.length === 1) return files[0].fingerprint;
  const bytes = concat(files.map((file) => file.fingerprint));
  return "set_" + encodeBase64(bytes).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

/** Tách mã đơn hoặc mã bộ thành danh sách mã xác thực, trả về mảng rỗng nếu sai định dạng hoặc trùng mã. */
export function readSetCode(code) {
  if (/^0x[\da-f]{64}$/iu.test(code)) return [code.toLowerCase()];
  if (!/^set_[\w-]+$/u.test(code) || code.length > 4 + Math.ceil(MAX_TERMS * 32 * 4 / 3)) return [];
  const base64 = code.slice(4).replaceAll("-", "+").replaceAll("_", "/");
  if (base64.length % 4 === 1) return [];
  const bytes = decodeBase64(base64.padEnd(Math.ceil(base64.length / 4) * 4, "="));
  if (bytes.length < 64 || bytes.length % 32) return [];
  const hashes = [];
  for (let i = 0; i < bytes.length; i += 32) hashes.push(hexlify(bytes.slice(i, i + 32)));
  return new Set(hashes).size === hashes.length ? hashes : [];
}
