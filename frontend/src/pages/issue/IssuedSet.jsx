import { ShortText } from "../../components/ui/ShortText.jsx";
import { QrCode } from "../../components/ui/QrCode.jsx";
import { downloadTranscriptSet, transcriptSetUrl } from "../../utils/format.js";

// Hiển thị mã QR xác minh chung, nút tải JSON và tùy chọn in nhiều kỳ.
export function IssuedSet({ files, origin, onPrint }) {
  const url = transcriptSetUrl(files, origin);
  const { studentId, studentName } = files[0].transcript;
  return (
    <div className="issued-qr">
      <strong className="min-w-0 max-w-full"><ShortText>{`${studentId} · ${studentName}`}</ShortText></strong>
      <QrCode value={url} size={176} />
      <a href={url} target="_blank" rel="noopener">Xác minh {files.length} học kỳ</a>
      {onPrint && <button type="button" className="button primary" onClick={onPrint}>
        In / Lưu PDF {files.length} học kỳ có QR
      </button>}
      <button type="button" className="button plain" onClick={() => downloadTranscriptSet(files)}>
        Tải JSON {files.length} học kỳ
      </button>
    </div>
  );
}

// Sao chép liên kết xác minh và thông báo kết quả cho người dùng.
export async function copyVerificationLink(url, setFeedback) {
  try {
    await navigator.clipboard.writeText(url);
    setFeedback({ text: "Đã sao chép liên kết xác minh.", tone: "good" });
  } catch {
    setFeedback({ text: url });
  }
}
