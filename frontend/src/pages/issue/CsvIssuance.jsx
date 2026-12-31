import { lazy, Suspense, useMemo, useRef, useState } from "react";
import { compareAcademicTerms } from "#shared/academicTerms.js";
import { createDocument } from "#shared/transcript.js";
import { studentKey } from "../../services/issuance.js";
import { fillCsvIdentity, missingCsvIdentityFields, parseTranscriptCsv } from "../../utils/csv.js";
import { downloadTranscript, formatCourseScore, verificationUrl } from "../../utils/format.js";
import { Feedback } from "../../components/ui/Ui.jsx";
import { QrCode } from "../../components/ui/QrCode.jsx";
import { TranscriptShare } from "../../components/ui/TranscriptShare.jsx";
import { copyVerificationLink, IssuedSet } from "./IssuedSet.jsx";
import { studentFields } from "./studentFields.js";

const PdfPreview = lazy(() => import("./PdfPreview.jsx"));

// Chọn các kỳ để xem và xuất PDF của một sinh viên mà vẫn giữ nguyên danh sách phát hành.
function StudentPreview({ files, issued, chain, canExport }) {
  const [excluded, setExcluded] = useState([]);
  const selected = useMemo(() => files.filter(file => !excluded.includes(file.fingerprint)), [files, excluded]);
  const { studentId, studentName, program } = files[0].transcript;
  const all = selected.length === files.length;
  return <>
    <div className="grid items-start gap-4 min-[761px]:grid-cols-[minmax(210px,25%)_minmax(0,1fr)]">
      <div className="min-w-0 wrap-anywhere">
        <strong className="block text-lg">{studentName}</strong>
        <p className="text-sm text-muted">{studentId} · {program}</p>
        <div className="mt-4 flex items-center justify-between gap-2 border-y py-2 text-sm">
          <strong>Chọn kỳ in ({selected.length}/{files.length})</strong>
          <button type="button" className="font-semibold text-deep hover:underline"
            onClick={() => setExcluded(all ? files.map(f => f.fingerprint) : [])}>{all ? "Bỏ chọn hết" : "Chọn tất cả"}</button>
        </div>
        <div className="mt-2 grid max-h-[53vh] gap-1 overflow-auto max-[761px]:max-h-44">
          {files.map(({ fingerprint, transcript }) => {
            const checked = !excluded.includes(fingerprint);
            return <label key={fingerprint} className="flex cursor-pointer items-center gap-3 rounded-lg p-3 hover:bg-soft has-checked:bg-tint">
              <input className="size-4 shrink-0 accent-primary" type="checkbox" checked={checked}
                onChange={() => setExcluded(checked ? [...excluded, fingerprint] : excluded.filter(id => id !== fingerprint))}/>
              <span className="flex-1">{transcript.term}</span>
              <small className="text-muted">{transcript.courses.length} môn</small>
            </label>;
          })}
        </div>
      </div>
      <div className="min-w-0 overflow-hidden rounded-xl border bg-soft">
        {selected.length ? <Suspense fallback={<p className="p-5" role="status">Đang tải trình xem PDF…</p>}>
          <PdfPreview key={issued + selected.map(f => f.fingerprint).join()} files={selected}
            chain={chain} issued={issued} canExport={canExport}/>
        </Suspense> : <p className="p-8 text-center text-muted">Chọn ít nhất một học kỳ để xem trước PDF.</p>}
      </div>
    </div>
    {selected.map(({ fingerprint, transcript }) => (
      <details key={fingerprint} className="mt-3 border-t pt-3">
        <summary className="cursor-pointer text-deep">Chi tiết điểm · {transcript.term}</summary>
        <div className="table-scroll">
          <table aria-label={`Học phần ${transcript.term}`}>
            <thead><tr><th>Mã</th><th>Học phần</th><th>Tín chỉ</th><th>Thành phần</th><th>TB TP</th><th>Cuối kỳ</th><th>Tổng kết</th></tr></thead>
            <tbody>
              {transcript.courses.map((course) => (
                <tr key={course.code}>
                  <td>{course.code}</td><td>{course.title}</td><td>{course.credits}</td>
                  <td>{[course.regular1, course.regular2, course.regular3, course.regular4].filter(v => v !== undefined).join(" · ") || "—"}</td>
                  <td>{course.regularAverage ?? "—"}</td><td>{course.finalExam ?? "—"}</td>
                  <td>{formatCourseScore(course.scoreHundredths) || "Chưa có điểm"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    ))}
  </>;
}

// Nhóm bảng điểm theo sinh viên, sắp xếp theo học kỳ và cho phép phát hành cả lô.
export function CsvIssuance({ chain, writing, permission, correction, issueBatch }) {
  const [batchFiles, setBatchFiles] = useState([]);
  const [batchIdentity, setBatchIdentity] = useState({});
  const [batchStatus, setBatchStatus] = useState(null);
  const [batchIssued, setBatchIssued] = useState([]);
  const [batchErrors, setBatchErrors] = useState([]);
  const [previewIndex, setPreviewIndex] = useState(0);
  const csvRequest = useRef(0);
  const current = batchFiles.length ? batchFiles : batchIssued;
  const groups = useMemo(() => [...Map.groupBy(current, studentKey).values()].map(files =>
    files.sort((a, b) => compareAcademicTerms(a.transcript.term, b.transcript.term))), [current]);
  if (correction) return null;
  const preview = groups[previewIndex];
  const missingIdentityFields = new Set(batchFiles.flatMap(({ transcript }) => missingCsvIdentityFields(transcript)));
  const missingCsvIdentity = missingIdentityFields.size > 0;
  const canFillBatchIdentity = missingCsvIdentity &&
    new Set(batchFiles.map(({ transcript }) => transcript.studentId)).size === 1;

  // Đọc CSV và bỏ qua kết quả cũ nếu người dùng đã chọn tệp khác.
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

  // Điền thông tin còn thiếu và kiểm tra tính nhất quán giữa các kỳ của cùng sinh viên.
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
    <section className="card mt-5" aria-labelledby="batch-title">
      <div className="card-header">
        <h2 id="batch-title">Phát hành hàng loạt (CSV)</h2>
      </div>
      <div className="batch-controls">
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
          {batchFiles.length ? `Phát hành toàn bộ ${batchFiles.length} bảng điểm` : "Phát hành hàng loạt"}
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
        <section className="mt-5 border-t pt-4" aria-label="Xem trước PDF">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h3 className="m-0 text-base font-semibold">Xem trước PDF · {batchIssued.length ? "Đã phát hành" : "Bản nháp"}</h3>
            {groups.length > 1 && <select aria-label="Chọn sinh viên xem trước" value={previewIndex}
              onChange={event => setPreviewIndex(Number(event.target.value))}>
              {groups.map(([{ fingerprint, transcript }], index) =>
                <option key={fingerprint} value={index}>{transcript.studentId} · {transcript.studentName}</option>)}
            </select>}
          </div>
          <StudentPreview key={preview[0].fingerprint} files={preview} issued={batchIssued.length > 0}
            chain={chain} canExport={!missingCsvIdentity && !writing}/>
        </section>
      )}
      {batchIssued.length > 0 && (
        <div className="mt-3 grid list-none gap-1.5 p-0 [&_li]:flex [&_li]:flex-wrap [&_li]:items-center [&_li]:gap-3 [&_li]:rounded-[7px] [&_li]:bg-soft [&_li]:p-2.5 [&_li]:text-[.9rem] [&_summary]:cursor-pointer [&_summary]:py-2 [&_summary]:text-deep [&_.primary]:w-auto">
          {groups.map(files => files.length > 1 &&
            <IssuedSet key={files[0].fingerprint} files={files} origin={chain.config.verificationOrigin} />)}
          <details open={batchIssued.length === groups.length}>
            <summary>Mã QR và tệp JSON từng học kỳ</summary>
            <ul className="mt-3 grid list-none gap-1.5 p-0 [&_li]:flex [&_li]:flex-wrap [&_li]:items-center [&_li]:gap-3 [&_li]:rounded-[7px] [&_li]:bg-soft [&_li]:p-2.5 [&_li]:text-[.9rem] [&_summary]:cursor-pointer [&_summary]:py-2 [&_summary]:text-deep [&_.primary]:w-auto">
              {batchIssued.map((file) => {
                const url = verificationUrl(file);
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
