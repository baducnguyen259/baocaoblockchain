import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Minus, Plus, Printer, Scan } from "lucide-react";
import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?worker&url";
import { transcriptSetUrl } from "../../utils/format.js";
import { createTranscriptPdf } from "./transcriptPdf.js";

GlobalWorkerOptions.workerSrc = workerUrl;

// Tạo nút công cụ có biểu tượng và nhãn cho trình đọc màn hình.
function Tool({ label, icon: Icon, ...props }) {
  return <button type="button" className="button icon w-9" title={label} aria-label={label} {...props}><Icon/></button>;
}

// Vẽ trang PDF ở độ phân giải cao để chữ vẫn rõ khi phóng to.
function renderPage(sheet, canvas) {
  const viewport = sheet.getViewport({ scale: 2.5 });
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  return sheet.render({ canvas, viewport });
}

// Cho phép xem từng trang, tải xuống và in PDF của toàn bộ học kỳ của sinh viên.
export default function PdfPreview({ files, issued, chain, canExport }) {
  const [pdf, setPdf] = useState(null);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(100);
  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState("");
  const canvas = useRef(null);
  const frame = useRef(null);

  useEffect(() => {
    // Theo dõi tài liệu và URL cần giải phóng khi đổi tệp hoặc đóng bản xem trước.
    let disposed = false, task, url;
    // Kiểm tra hiệu lực của các kỳ đã phát hành rồi tạo PDF có liên kết xác minh, bỏ qua bước xác minh với bản nháp.
    async function prepare() {
      if (issued) {
        const records = await Promise.all(files.map(file => chain.lookup(file.fingerprint)));
        if (records.some(record => !record || record.revokedAt)) {
          throw new Error("Có học kỳ chưa được xác nhận hoặc đã bị thu hồi. Hãy kiểm tra lại các học kỳ trong tệp.");
        }
      }
      if (disposed) return;
      const link = issued ? transcriptSetUrl(files, chain.config.verificationOrigin) : null;
      const blob = await createTranscriptPdf(files, link);
      const data = await blob.arrayBuffer();
      if (disposed) return;
      task = getDocument({ data });
      const document = await task.promise;
      if (disposed) return;
      url = URL.createObjectURL(blob);
      setPdf({ document, url });
    }
    const timer = setTimeout(() => prepare().catch(e => {
      if (!disposed) setError(e.message || "Không thể tạo PDF.");
    }), 150);
    return () => {
      disposed = true;
      clearTimeout(timer);
      task?.destroy();
      if (url) URL.revokeObjectURL(url);
    };
  }, [files, issued, chain]);

  useEffect(() => {
    if (!pdf) return;
    // Hủy lượt vẽ cũ khi chuyển trang để tránh hai lượt cùng ghi lên canvas.
    let disposed = false, render;
    pdf.document.getPage(page).then(sheet => {
      if (disposed) return;
      render = renderPage(sheet, canvas.current);
      return render.promise;
    }).catch(() => {
      if (!disposed) setError("Không thể hiển thị trang PDF.");
    });
    return () => { disposed = true; render?.cancel(); };
  }, [pdf, page]);

  // Chỉ dựng toàn bộ các trang khi in, tránh phụ thuộc trình đọc PDF của trình duyệt.
  async function printPages() {
    setPrinting(true);
    setPrintError("");
    const target = frame.current;
    const body = target.contentDocument.body;
    body.replaceChildren();
    try {
      for (let i = 1; i <= pdf.document.numPages; i++) {
        const sheet = await pdf.document.getPage(i);
        if (!target.isConnected) return;
        // PDF.js nạp phông vào trang chính, nên vẽ xong trước khi chuyển canvas sang iframe.
        const page = document.createElement("canvas");
        await renderPage(sheet, page).promise;
        body.appendChild(page);
      }
      if (!target.isConnected) return;
      target.contentWindow.onafterprint = () => body.replaceChildren();
      target.contentWindow.print();
    } catch {
      setPrintError("Không thể mở bản in. Bạn có thể tải PDF để in.");
    } finally {
      setPrinting(false);
    }
  }

  if (error) return <p role="alert" className="p-5 text-error">{error}</p>;
  if (!pdf) return <p role="status" className="p-5 text-muted">Đang tạo bản xem trước…</p>;
  const { studentId, term } = files[0].transcript;
  const filename = [studentId, files.length === 1 ? term : files.length + "-hoc-ky", issued ? "QR" : "nhap"].join("-");
  return <div className="min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-surface p-2 text-sm tabular-nums">
      <div className="flex items-center gap-2">
        <Tool label="Trang trước" icon={ChevronLeft} disabled={page === 1} onClick={() => setPage(page - 1)} />
        <span aria-live="polite">{page} / {pdf.document.numPages}</span>
        <Tool label="Trang sau" icon={ChevronRight} disabled={page === pdf.document.numPages} onClick={() => setPage(page + 1)} />
      </div>
      <div className="flex items-center gap-1">
        <Tool label="Thu nhỏ" icon={Minus} disabled={zoom <= 50} onClick={() => setZoom(zoom - 25)} />
        <span className="w-12 text-center">{zoom}%</span>
        <Tool label="Phóng to" icon={Plus} disabled={zoom >= 250} onClick={() => setZoom(zoom + 25)} />
        <Tool label="Vừa chiều rộng" icon={Scan} onClick={() => setZoom(100)} />
      </div>
    </div>
    <div key={page} className="max-h-[68vh] overflow-auto bg-[#dbe6f2] p-3" tabIndex={0}>
      <canvas ref={canvas} role="img" aria-label={`Bảng điểm A4, trang ${page}`}
        style={{ width: zoom + "%" }} className="mx-auto block aspect-[297/210] max-w-none bg-white shadow-md" />
    </div>
    <div className="batch-controls justify-end border-t bg-surface p-3">
      {printError && <span role="alert" className="text-error">{printError}</span>}
      <button type="button" className="button secondary compact" disabled={!canExport || printing}
        onClick={printPages}><Printer/>{printing ? "Đang chuẩn bị in…" : "In bảng điểm"}</button>
      <a className="button secondary compact" href={canExport ? pdf.url : undefined} aria-disabled={!canExport}
        download={filename + ".pdf"}><Download/>Tải PDF</a>
    </div>
    <iframe ref={frame} title="Bản PDF để in" className="absolute size-0" tabIndex={-1} aria-hidden="true"
      srcDoc="<style>@page{size:A4 landscape;margin:0}body{margin:0}canvas{display:block;width:296.9mm;height:209.9mm}canvas+canvas{break-before:page}</style><body></body>" />
  </div>;
}
