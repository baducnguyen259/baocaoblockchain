import { useRef, useState } from "react";
import csvTemplate from "./bang-diem-mau.csv?raw";
import { createDocument } from "#shared/transcript.js";
import { studentKey } from "../../services/issuance.js";
import { fillCsvIdentity, missingCsvIdentityFields, parseTranscriptCsv } from "../../utils/csv.js";
import { downloadTranscript, formatCourseScore, verificationUrl } from "../../utils/format.js";
import { Feedback } from "../../components/ui/Ui.jsx";
import { QrCode } from "../../components/ui/QrCode.jsx";
import { TranscriptShare } from "../../components/ui/TranscriptShare.jsx";
import { copyVerificationLink, IssuedSet } from "./IssuedSet.jsx";
import { studentFields } from "./studentFields.js";

export function CsvIssuance({ chain, writing, permission, correction, issueBatch, printIssued, onPrintReady }) {
  const [batchFiles, setBatchFiles] = useState([]);
  const [batchIdentity, setBatchIdentity] = useState({});
  const [batchStatus, setBatchStatus] = useState(null);
  const [batchIssued, setBatchIssued] = useState([]);
  const [batchErrors, setBatchErrors] = useState([]);
  const [previewIndex, setPreviewIndex] = useState(0);
  const csvRequest = useRef(0);
  if (correction) return null;
  const preview = batchFiles[previewIndex]?.transcript;
  const missingIdentityFields = new Set(batchFiles.flatMap(({ transcript }) => missingCsvIdentityFields(transcript)));
  const missingCsvIdentity = missingIdentityFields.size > 0;
  const canFillBatchIdentity = missingCsvIdentity &&
    new Set(batchFiles.map(({ transcript }) => transcript.studentId)).size === 1;
  const issuedByStudent = Map.groupBy(batchIssued, studentKey);
  const oneStudent = batchFiles.length > 1 && new Set(batchFiles.map(studentKey)).size === 1;

  async function handleCsvSelect(event) {
    const csvFile = event.target.files[0];
    event.target.value = "";
    if (!csvFile || !chain) return;
    const request = ++csvRequest.current;
    setBatchIssued([]);
    setBatchFiles([]);
    setBatchIdentity({});
    setBatchErrors([]);
    setPreviewIndex(0);
    setBatchStatus({ text: "Đang kiểm tra tệp CSV…" });
    try {
      const text = await csvFile.text();
      if (request !== csvRequest.current) return;
      const transcripts = parseTranscriptCsv(text);
      const docs = transcripts.map((t) => createDocument(t, chain.config.registryId));
      setBatchFiles(docs);
      const students = new Set(transcripts.map(({ studentId }) => studentId));
      setBatchStatus({ text: `${csvFile.name} · ${students.size} sinh viên · ${docs.length} bảng điểm`, tone: "good" });
    } catch (error) {
      if (request !== csvRequest.current) return;
      setBatchErrors(error.errors ?? []);
      setBatchStatus({ text: error.message, tone: "bad" });
    }
  }

  function applyBatchIdentity() {
    if (!chain || writing || !canFillBatchIdentity) return;
    try {
      const completed = batchFiles.map(({ transcript }) => {
        const updated = fillCsvIdentity(transcript, batchIdentity);
        for (const field of missingIdentityFields) {
          if (updated[field] !== batchIdentity[field].trim()) {
            throw new Error("Thông tin vừa nhập khác với một số dòng đã có trong CSV. Hãy kiểm tra lại tệp.");
          }
        }
        return createDocument(updated, chain.config.registryId);
      });
      setBatchFiles(completed);
      setBatchStatus({ text: `Đã điền thông tin sinh viên cho ${completed.length} bảng điểm.`, tone: "good" });
    } catch (error) {
      setBatchStatus({ text: error.message, tone: "bad" });
    }
  }

  return (
    <section className="card" aria-labelledby="batch-title">
      <div className="card-header">
        <h2 id="batch-title">Phát hành hàng loạt (CSV)</h2>
      </div>
      <p className="mb-3 text-sm text-muted">
        Môn 2, 3, 4 tín chỉ lần lượt nhập 1, 2, 3 điểm thành phần (regular1–regular3). Để trống ô dư.
        Nhập điểm cuối kỳ vào finalExam. Dùng dấu chấm thập phân, ví dụ 7.5.
        Tổng kết = 30% trung bình thành phần làm tròn lên 1 chữ số thập phân + 70% điểm cuối kỳ.
      </p>
      <div className="batch-controls">
        <a className="button secondary compact" download="bang-diem-mau.csv"
          href={`data:text/csv;charset=utf-8,%EF%BB%BF${encodeURIComponent(csvTemplate.trim())}`}>Tải CSV mẫu</a>
        <label className="button secondary compact batch-upload">
          Chọn tệp CSV
          <input type="file" accept=".csv,text/csv" className="sr-only" disabled={!chain || writing}
            onChange={handleCsvSelect} />
        </label>
        <button type="button" className="button primary compact"
          disabled={!permission?.allowed || writing || !batchFiles.length || missingCsvIdentity}
          onClick={() => issueBatch(batchFiles, setBatchStatus, () => {
            setBatchIssued(batchFiles);
            setBatchFiles([]);
          })}>
          {oneStudent ? `Phát hành và in PDF ${batchFiles.length} học kỳ`
            : batchFiles.length ? `Phát hành ${batchFiles.length} bảng điểm` : "Phát hành hàng loạt"}
        </button>
      </div>
      <Feedback className="mt-2.5" id="batch-status" status={batchStatus} />
      {canFillBatchIdentity && (
        <div className="mt-3.5 rounded-lg border p-3.5 [&_h3]:mt-0 [&_h3]:mb-3 [&_h3]:text-[1rem] [&_.button]:mt-3">
          <h3>Thông tin sinh viên còn thiếu</h3>
          <div className="field-grid">
            {studentFields.filter(({ name }) => missingIdentityFields.has(name))
              .map(({ name, label, maxLength }) => (
                <label key={name}>
                  {label}
                  <input maxLength={maxLength} disabled={writing}
                    value={batchIdentity[name] ?? ""} onChange={(event) => {
                      const { value } = event.target;
                      setBatchIdentity((current) => ({ ...current, [name]: value }));
                    }} />
                </label>
              ))}
          </div>
          <button type="button" className="button secondary compact"
            disabled={writing || [...missingIdentityFields].some((field) => !batchIdentity[field]?.trim())}
            onClick={applyBatchIdentity}>Áp dụng cho {batchFiles.length} bảng điểm</button>
        </div>
      )}
      {missingCsvIdentity && !canFillBatchIdentity &&
        <p>Điền thông tin còn thiếu cho từng sinh viên trong CSV rồi tải lại để phát hành.</p>}
      {batchErrors.length > 0 && (
        <ul className="max-h-[16rem] overflow-auto ps-6 text-error" aria-label="Lỗi trong tệp CSV">
          {batchErrors.map((error) => <li key={error}>{error}</li>)}
        </ul>
      )}
      {preview && (
        <div className="mt-4 [&_select]:w-full">
          <label>
            Xem trước bảng điểm
            <select value={previewIndex} onChange={(event) => setPreviewIndex(Number(event.target.value))}>
              {batchFiles.map(({ fingerprint, transcript }, index) => (
                <option key={fingerprint} value={index}>
                  {transcript.studentId} · {transcript.studentName} · {transcript.term}
                </option>
              ))}
            </select>
          </label>
          <p>{preview.institution} · {preview.program}</p>
          <button type="button" className="button secondary compact" disabled={missingCsvIdentity || writing}
            onClick={() => onPrintReady(batchFiles.filter((file) => studentKey(file) === studentKey({ transcript: preview }))
              .map((file) => ({ file, draft: true })))}>In PDF bản nháp các kỳ của {preview.studentId}</button>
          <div className="table-scroll">
            <table aria-label="Học phần trong bảng điểm xem trước">
              <thead><tr><th>Mã</th><th>Học phần</th><th>Tín chỉ</th><th>Thành phần</th><th>TB TP</th><th>Cuối kỳ</th><th>Tổng kết</th></tr></thead>
              <tbody>
                {preview.courses.map((course) => (
                  <tr key={course.code}>
                    <td>{course.code}</td><td>{course.title}</td><td>{course.credits}</td>
                    <td>{[course.regular1, course.regular2, course.regular3].filter(v => v !== undefined).join(" · ") || "—"}</td>
                    <td>{course.regularAverage ?? "—"}</td><td>{course.finalExam ?? "—"}</td>
                    <td>{formatCourseScore(course.scoreHundredths) || "Chưa có điểm"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {batchIssued.length > 0 && (
        <div className="mt-3 grid list-none gap-1.5 p-0 [&_li]:flex [&_li]:flex-wrap [&_li]:items-center [&_li]:gap-3 [&_li]:rounded-[7px] [&_li]:bg-soft [&_li]:p-2.5 [&_li]:text-[.9rem] [&_summary]:cursor-pointer [&_summary]:py-2 [&_summary]:text-deep [&_.primary]:w-auto">
          {[...issuedByStudent.entries()].map(([key, files]) => files.length > 1 &&
            <IssuedSet key={key} files={files} origin={chain.config.verificationOrigin}
              onPrint={() => printIssued(files, setBatchStatus)} />)}
          <details open={batchIssued.length === issuedByStudent.size}>
            <summary>Mã QR và tệp JSON từng học kỳ</summary>
            <ul className="mt-3 grid list-none gap-1.5 p-0 [&_li]:flex [&_li]:flex-wrap [&_li]:items-center [&_li]:gap-3 [&_li]:rounded-[7px] [&_li]:bg-soft [&_li]:p-2.5 [&_li]:text-[.9rem] [&_summary]:cursor-pointer [&_summary]:py-2 [&_summary]:text-deep [&_.primary]:w-auto">
              {batchIssued.map((file) => {
                const url = verificationUrl(file);
                const studentFiles = issuedByStudent.get(studentKey(file));
                return (
                  <li key={file.fingerprint}>
                    <QrCode value={url} size={112} />
                    <div>
                      <strong>{file.transcript.studentId} · {file.transcript.studentName} · {file.transcript.term}</strong>
                      <div className="flex flex-wrap items-center gap-x-3.5">
                        <a className="button plain" href={url} target="_blank" rel="noopener">Mở link xác minh</a>
                        <button type="button" className="button plain" onClick={() => copyVerificationLink(url, setBatchStatus)}>
                          Sao chép link
                        </button>
                        <button type="button" className="button plain" onClick={() => downloadTranscript(file)}>
                          Tải JSON
                        </button>
                        {studentFiles.length === 1 && <button type="button" className="button plain"
                          onClick={() => printIssued(studentFiles, setBatchStatus)}>In / Lưu PDF {studentFiles.length} học kỳ</button>}
                      </div>
                      {chain && <TranscriptShare file={file} />}
                    </div>
                  </li>
                );
              })}
            </ul>
          </details>
        </div>
      )}
    </section>
  );
}
