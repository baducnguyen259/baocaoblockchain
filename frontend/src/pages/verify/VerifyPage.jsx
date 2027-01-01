import { FileUp, ScanLine, ShieldCheck } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { digestDocument, MAX_FILE_BYTES, parseDocument } from "#shared/transcript.js";
import { transcriptSetUrl, verificationUrl } from "../../utils/format.js";
import { MAX_TERMS } from "#shared/academicTerms.js";
import { orderedFiles, readSetCode } from "#shared/transcriptSet.js";
import { Feedback, PageIntro } from "../../components/ui/Ui.jsx";
import { QrCode } from "../../components/ui/QrCode.jsx";
import { readSharedTranscript, TranscriptShare } from "../../components/ui/TranscriptShare.jsx";
import { isShareCode } from "#shared/shareCode.js";
import { pdfFingerprints, readLookupInput, readVerifiedDocument, verifyDocumentContent } from "../../services/verification.js";
import { ChainDetails, DocumentDetails } from "./VerificationDetails.jsx";

const initialStatus = { text: "Chọn tệp để bắt đầu xác minh." };

export function VerifyPage({ active, chain, connectionError, autoFingerprint, autoRegistryId, autoShareCode, onPrintReady }) {
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [lookupInput, setLookupInput] = useState(() => ({
    fingerprint: autoFingerprint || autoShareCode,
    registryId: autoRegistryId,
    shareCode: autoShareCode
  }));
  const [verifying, setVerifying] = useState(false);
  const [status, setStatus] = useState(initialStatus);
  const [result, setResult] = useState(null);
  const [verifiedTerms, setVerifiedTerms] = useState([]);
  const [chainOnlyRecord, setChainOnlyRecord] = useState(null);

  const lookupFingerprint = useCallback(async (rawFingerprint, registryId, inputShareCode) => {
    if (!chain) return;
    setResult(null);
    setVerifiedTerms([]);
    setChainOnlyRecord(null);
    const input = rawFingerprint.trim();
    const shareCode = inputShareCode || (isShareCode(input) ? input : "");
    const fingerprints = readSetCode(input);
    let fp = fingerprints[0];
    if (!fp && !shareCode) {
      setStatus({ text: "Hãy nhập mã xác thực 0x…, mã xem điểm hoặc link xác minh hợp lệ.", tone: "bad" });
      return;
    }
    if (registryId != null && registryId.toLowerCase() !== chain.config.registryId.toLowerCase()) {
      setStatus({ text: "Liên kết thuộc một sổ bảng điểm khác. Hãy mở trang xác minh của sổ đã phát hành.", tone: "bad" });
      return;
    }
    setVerifying(true);
    setStatus({ text: "Đang tra cứu mã xác thực trên blockchain…" });
    try {
      if (fingerprints.length > 1) {
        const records = await Promise.all(fingerprints.map((hash) => chain.lookup(hash)));
        if (records.some((record) => !record || record.revokedAt)) {
          setStatus({ text: "Có học kỳ chưa phát hành, đã thu hồi hoặc đã được thay thế.", tone: "bad" });
          return;
        }
        const files = await Promise.all(fingerprints.map((hash) => readVerifiedDocument(chain, hash)));
        if (files.some((file) => !file)) {
          setChainOnlyRecord(records.map((record, i) => ({ fingerprint: fingerprints[i], record })));
          setStatus({ text: `Có ${records.length} mã còn hiệu lực trên blockchain. Tải lên tệp JSON để đối chiếu sinh viên và điểm từng kỳ.` });
          return;
        }
        try {
          const results = orderedFiles(files).map((file) => ({ file, record: records[files.indexOf(file)] }));
          setVerifiedTerms(results);
          setResult(results[0]);
          setStatus({ text: `Đã xác minh ${results.length} học kỳ trên blockchain.`, tone: "good" });
        } catch (error) {
          setStatus({ text: error.message, tone: "bad" });
        }
        return;
      }
      let sharedFile = null;
      if (shareCode) {
        try {
          const value = await readSharedTranscript(shareCode);
          if (value) sharedFile = parseDocument(value);
        } catch { /* An unavailable or malformed share shows the feedback below. */ }
        if (!sharedFile || sharedFile.registryId !== chain.config.registryId ||
            digestDocument(sharedFile) !== sharedFile.fingerprint || (fp && fp !== sharedFile.fingerprint)) {
          setStatus({ text: "Mã xem điểm đã hết hạn, không tồn tại hoặc không khớp với sổ bảng điểm này.", tone: "bad" });
          return;
        }
        fp = sharedFile.fingerprint;
      }
      const record = await chain.lookup(fp);
      if (!record) {
        setStatus({ text: "Không tìm thấy mã xác thực trên blockchain.", tone: "bad" });
        return;
      }
      const file = sharedFile ?? await readVerifiedDocument(chain, fp);
      if (file) setResult({ file, record, shareCode });
      else setChainOnlyRecord([{ fingerprint: fp, record }]);
      setStatus(record.replacement
        ? { text: "Đã được thay thế. Hãy xác minh bản đính chính.", tone: "bad" }
        : record.revokedAt
        ? { text: "Đã thu hồi. Mã xác thực tồn tại trên blockchain, nhưng bảng điểm không còn hiệu lực.", tone: "bad" }
        : { text: file ? "Hợp lệ. Nội dung bảng điểm khớp với mã đã phát hành."
            : "Hợp lệ trên blockchain. Tải lên tệp JSON tương ứng để đối chiếu chi tiết học phần.", tone: "good" });
    } catch {
      setStatus({ text: "Không đọc được blockchain. Hãy kiểm tra kết nối và thử lại.", tone: "bad" });
    } finally {
      setVerifying(false);
    }
  }, [chain]);

  useEffect(() => {
    if (!autoFingerprint && !autoShareCode) return;
    setLookupInput({ fingerprint: autoFingerprint || autoShareCode, registryId: autoRegistryId, shareCode: autoShareCode });
    lookupFingerprint(autoFingerprint, autoRegistryId, autoShareCode);
  }, [autoFingerprint, autoRegistryId, autoShareCode, lookupFingerprint]);

  function selectFile(event) {
    const files = Array.from(event.target.files);
    setSelectedFiles(files);
    setResult(null);
    setVerifiedTerms([]);
    setChainOnlyRecord(null);
    setStatus(files.length ? { text: `Đã chọn ${files.length} tệp.` } : initialStatus);
  }

  async function verifyUpload() {
    if (!chain || verifying) return;
    setVerifying(true);
    setResult(null);
    setVerifiedTerms([]);
    setChainOnlyRecord(null);
    setStatus({ text: "Đang đối chiếu các tệp bảng điểm…" });
    try {
      if (selectedFiles.some(file => /\.pdf$/i.test(file.name))) {
        if (selectedFiles.length !== 1) throw Error("Dùng mục Xác minh lô & PDF để đối chiếu nhiều tệp PDF.");
        const fingerprints = await pdfFingerprints(selectedFiles[0]);
        if (fingerprints.length > 1) {
          const records = await Promise.all(fingerprints.map(fp => chain.lookup(fp)));
          const invalid = records.filter(record => !record || record.revokedAt).length;
          if (!invalid) setChainOnlyRecord(records.map((record, i) => ({ fingerprint: fingerprints[i], record })));
          setStatus(invalid
            ? { text: `PDF khớp mã băm nhưng có ${invalid}/${records.length} học kỳ không tìm thấy hoặc đã hết hiệu lực.`, tone: "bad" }
            : { text: `PDF khớp mã băm. Cả ${records.length} học kỳ đều còn hiệu lực trên blockchain.`, tone: "good" });
          return;
        }
        const [fingerprint] = fingerprints;
        const record = await chain.lookup(fingerprint);
        if (!record) throw Error("Không tìm thấy mã trên blockchain.");
        setChainOnlyRecord([{ fingerprint, record }]);
        setStatus(record.revokedAt
          ? { text:record.replacement ? "PDF đã được thay thế." : "PDF đã bị thu hồi.", tone:"bad" }
          : { text:"PDF khớp mã băm đã đăng ký. Bảng điểm còn hiệu lực trên blockchain.", tone:"good" });
        return;
      }
      if (selectedFiles.length > MAX_TERMS || selectedFiles.reduce((total, file) => total + file.size, 0) > MAX_FILE_BYTES * MAX_TERMS) {
        throw new Error(`Mỗi lần xác minh tối đa ${MAX_TERMS} học kỳ.`);
      }
      const parsed = await Promise.all(selectedFiles.map(async (file) => {
        try {
          return JSON.parse(await file.text());
        } catch {
          throw new Error(`Tệp ${file.name} không phải JSON hợp lệ.`);
        }
      }));
      const values = parsed.flat();
      if (!values.length || values.length > MAX_TERMS) throw new Error(`Cần chọn từ 1 đến ${MAX_TERMS} học kỳ.`);
      const files = values.map((value) => {
        if (new TextEncoder().encode(JSON.stringify(value)).length > MAX_FILE_BYTES) {
          throw new Error("Mỗi bảng điểm phải có dung lượng tối đa 256 KB.");
        }
        return verifyDocumentContent(value, chain);
      });
      const results = await Promise.all(orderedFiles(files).map(async (file) => {
        const record = await chain.lookup(file.fingerprint);
        if (!record) throw new Error(`Không tìm thấy mã xác thực của ${file.transcript.term} trên blockchain.`);
        if (files.length > 1 && record.revokedAt) {
          throw new Error(`${file.transcript.term} đã ${record.replacement ? "được thay thế" : "thu hồi"}. Hãy chọn bản còn hiệu lực.`);
        }
        return { file, record };
      }));
      const first = results[0];
      setResult(first);
      if (results.length > 1) {
        setVerifiedTerms(results);
        setStatus({ text: `Đã xác minh ${results.length} học kỳ. Có thể in chung thành một PDF.`, tone: "good" });
      } else {
        setStatus(first.record.replacement
          ? { text: "Đã được thay thế. Hãy xác minh bản đính chính.", tone: "bad" }
          : first.record.revokedAt
            ? { text: "Đã thu hồi. Tệp khớp với bản đã phát hành, nhưng bảng điểm không còn hiệu lực.", tone: "bad" }
            : { text: "Hợp lệ. Nội dung tệp khớp với bảng điểm đã được phát hành.", tone: "good" });
      }
    } catch (error) {
      setStatus({ text: error.shortMessage ? "Không đọc được blockchain. Hãy kiểm tra kết nối và thử lại." : error.message, tone: "bad" });
    } finally {
      setVerifying(false);
    }
  }

  return (
    <section id="verify" className="page" aria-labelledby="verify-title" hidden={!active}>
      <PageIntro id="verify-title" title="Xác minh bảng điểm"
        description="Đối chiếu tệp do sinh viên cung cấp với dữ liệu phát hành và thu hồi trên blockchain." />
      <div className="grid grid-cols-1 items-start gap-[18px] min-[861px]:grid-cols-[minmax(255px,.78fr)_minmax(0,1.22fr)]">
        <section className="card" aria-labelledby="upload-title">
          <div className="card-header"><h2 id="upload-title">Tệp bảng điểm</h2></div>
          <label className="upload-area" title={selectedFiles.length === 1 ? selectedFiles[0].name : undefined}>
            <FileUp className="upload-icon"/>
            <span><strong>Chọn JSON hoặc PDF</strong><small className={selectedFiles.length === 1 ? "truncate" : undefined} id="verify-file-name">{selectedFiles.length === 1 ? selectedFiles[0].name
              : selectedFiles.length ? `${selectedFiles.length} tệp đã chọn` : "Một PDF có mã kiểm tra hoặc JSON các kỳ của cùng sinh viên"}</small></span>
            <input type="file" id="verify-file" accept=".json,.pdf,application/json,application/pdf" multiple disabled={verifying}
              onChange={selectFile} />
          </label>
          <button type="button" className="button primary mt-[13px] mb-2" id="verify-submit"
            disabled={!chain || verifying || !selectedFiles.length} onClick={verifyUpload}><ShieldCheck/>Xác minh tệp</button>
          <form className="mt-3 mb-1.5 border-t pt-3 [&_label]:grid [&_label]:gap-1.5 [&_label]:text-[.91rem] [&_label]:font-semibold" onSubmit={(e) => {
            e.preventDefault();
            lookupFingerprint(lookupInput.fingerprint, lookupInput.registryId, lookupInput.shareCode);
          }}>
            <label>
              Tra cứu bằng mã hoặc liên kết
              <div className="flex gap-2 [&_button]:flex-none [&_input]:flex-1 [&_input]:rounded-[7px] [&_input]:border-line [&_input]:bg-soft [&_input]:px-2.5 [&_input]:py-2 [&_input]:font-mono [&_input]:text-[.88rem]">
                <input type="text" placeholder="Dán mã hoặc liên kết" value={lookupInput.fingerprint}
                  disabled={!chain || verifying}
                  onChange={(e) => setLookupInput(readLookupInput(e.target.value))} />
                <button type="submit" className="button secondary compact"
                  disabled={!chain || verifying || !lookupInput.fingerprint.trim()}>Tra cứu</button>
              </div>
            </label>
          </form>
        </section>
        <section className="card" aria-labelledby="result-title">
          <div className="card-header split">
            <h2 id="result-title">Kết quả xác minh</h2>
            {result && onPrintReady && (
              <button type="button" className="button secondary compact"
                onClick={() => onPrintReady(verifiedTerms.length ? verifiedTerms : result)
                  .catch((error) => setStatus({ text: error.message, tone: "bad" }))}>
                {verifiedTerms.length ? `In ${verifiedTerms.length} học kỳ / Lưu PDF` : "In / Lưu PDF"}
              </button>
            )}
          </div>
          {!result && !chainOnlyRecord && !connectionError && status === initialStatus && (
            <div className="empty-state min-h-[180px] min-[861px]:min-h-[340px]"><ScanLine/><strong>Chờ bảng điểm</strong>
              <p>Chọn tệp hoặc nhập mã để kiểm tra đơn vị cấp và hiệu lực của bảng điểm.</p>
            </div>
          )}
          {(status !== initialStatus || connectionError) && <Feedback className={status?.tone === "good" && !connectionError ? "border-l-4 border-l-[#0da47b]" : status?.tone === "bad" || connectionError ? "border-l-4 border-l-danger" : ""} id="verify-status" status={connectionError ? { text: connectionError, tone: "bad" } : status} />}
          {result && (
            <>
              {verifiedTerms.length > 0 && <label className="mt-2.5 mb-1 grid w-full gap-1.5 text-[.91rem] font-semibold [&_select]:bg-soft">
                Xem học kỳ
                <select className="min-w-0 max-w-full truncate" value={result.file.fingerprint} onChange={(event) =>
                  setResult(verifiedTerms.find(({ file }) => file.fingerprint === event.target.value))}>
                  {verifiedTerms.map(({ file }) => <option key={file.fingerprint} value={file.fingerprint}>{file.transcript.term}</option>)}
                </select>
              </label>}
              <DocumentDetails {...result} />
              {chain && !result.shareCode && !result.record.revokedAt &&
                <TranscriptShare key={result.file.fingerprint} file={result.file} />}
              <div className="mt-4 flex items-center gap-3.5 rounded-[9px] border bg-soft p-3 [&_p]:mt-1 [&_p]:text-[.86rem] [&_p]:text-muted">
                <QrCode value={verifiedTerms.length
                  ? transcriptSetUrl(verifiedTerms.map(({ file }) => file), chain.config.verificationOrigin)
                  : verificationUrl(result.file, result.shareCode)} size={verifiedTerms.length ? 152 : 84} />
                <div>
                  <strong>Mã QR xác minh</strong>
                  <p>{verifiedTerms.length ? `Quét để xác minh ${verifiedTerms.length} học kỳ.`
                    : "Quét để mở trực tiếp bản ghi này trên blockchain."}</p>
                </div>
              </div>
            </>
          )}
          {chainOnlyRecord && <ChainDetails key={chainOnlyRecord[0].fingerprint} entries={chainOnlyRecord} registryId={chain.config.registryId} />}
        </section>
      </div>
    </section>
  );
}
