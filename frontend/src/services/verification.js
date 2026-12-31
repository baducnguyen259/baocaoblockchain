import { sha256 } from "ethers";
import { officeRequest } from "./office.js";
import { digestDocument, parseDocument } from "#shared/transcript.js";
import { isShareCode } from "#shared/shareCode.js";

// Tra toàn bộ mã học kỳ đã đăng ký theo đúng nội dung nhị phân của PDF.
export async function pdfFingerprints(file) {
  if (file.size > 8*1024*1024) throw Error("Tệp vượt 8 MB");
  const digest = sha256(new Uint8Array(await file.arrayBuffer())).slice(2);
  const match = await officeRequest("campus/pdf-check",{ digest });
  if (!match) throw Error("PDF chưa đăng ký hoặc đã thay đổi");
  return match.fingerprints ?? [match.fingerprint];
}

export function verifyDocumentContent(value, chain) {
  const file = parseDocument(value);
  if (digestDocument(file) !== file.fingerprint) {
    throw new Error("Nội dung đã bị thay đổi. Mã xác thực tính từ tệp không khớp với mã đi kèm.");
  }
  if (file.registryId !== chain.config.registryId) {
    throw new Error("Tệp thuộc một sổ bảng điểm khác. Hãy xác minh trên mạng đã phát hành tệp.");
  }
  return file;
}

export function readLookupInput(value) {
  const text = value.trim();
  if (/^https?:\/\//iu.test(text)) {
    try {
      const { searchParams, hash } = new URL(text);
      const fingerprint = searchParams.get("f");
      const shareCode = hash.slice(1);
      if (isShareCode(shareCode)) {
        return { fingerprint: fingerprint?.trim() || shareCode, registryId: searchParams.get("r"), shareCode };
      }
      if (fingerprint) return { fingerprint: fingerprint.trim(), registryId: searchParams.get("r") };
    } catch {
      // Let the lookup show the format error for an invalid link.
    }
  }
  return { fingerprint: value, registryId: null };
}

export async function readVerifiedDocument(chain, fingerprint) {
  try {
    const value = await chain.readDocument?.(fingerprint);
    if (!value) return null;
    const file = parseDocument(value);
    if (file.registryId === chain.config.registryId && file.fingerprint === fingerprint && digestDocument(file) === fingerprint) {
      return file;
    }
  } catch {
    // Blockchain status remains available if the document store is unavailable.
  }
  return null;
}
