import { useState } from "react";
import { officeRequest } from "../../services/office.js";

export function PdfButton({ file }) {
  const [status,setStatus] = useState("");
  async function download() {
    setStatus("Đang tạo PDF…");
    try {
      const { data } = await officeRequest("campus/pdf",file);
      const anchor = document.createElement("a");
      anchor.href = "data:application/pdf;base64," + data;
      anchor.download = file.transcript.studentId + "-" + file.fingerprint.slice(2,10) + ".pdf";
      anchor.click();
      setStatus("");
    } catch (error) { setStatus(error.message); }
  }
  return <><button type="button" className="button secondary" onClick={download}>Tải PDF có mã kiểm tra</button>{status && <small>{status}</small>}</>;
}
