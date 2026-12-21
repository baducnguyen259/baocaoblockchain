import { useState } from "react";
import { appBaseUrl, verificationUrl } from "../../utils/format.js";
import { QrCode } from "./QrCode.jsx";
import { PdfButton } from "./PdfButton.jsx";

async function request(path, value) {
  const response = await fetch(new URL("transcript-sharing/" + path, appBaseUrl()), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value)
  });
  if (!response.ok) throw Error("Liên kết không tồn tại hoặc dịch vụ chia sẻ chưa sẵn sàng.");
  return response.json();
}

export const readSharedTranscript = code => request("read", { code });

export function TranscriptShare({ file }) {
  const key = "shares:" + file.fingerprint;
  const [links,setLinks] = useState(() => JSON.parse(localStorage.getItem(key) || "[]"));
  const [days,setDays] = useState(7);
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  async function manage(action,link) {
    setBusy(true);
    setMessage("");
    try {
      const result = await request(action,link || { file,days });
      const next = action === "create" ? [result,...links] :
        links.map(old => old === link ? { ...old,...result } : old);
      localStorage.setItem(key,JSON.stringify(next));
      setLinks(next);
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  }
  return <div className="transcript-share">
    <PdfButton file={file}/>
    <label>Thời hạn chia sẻ <select className="w-auto" value={days} onChange={e => setDays(Number(e.target.value))}>
      {[1,3,7,30].map(d => <option key={d} value={d}>{d} ngày</option>)}
    </select></label>
    <button type="button" className="button secondary" disabled={busy} onClick={() => manage("create")}>Tạo QR xem điểm</button>
    <small>Ai có link đều xem được điểm. Quản lý link trên trình duyệt này.</small>
    {links.map(link => {
      const url = verificationUrl(file,link.code);
      const active = !link.revoked && link.expiresAt > Date.now();
      return <details key={link.code}>
        <summary>{link.revoked ? "Đã thu hồi" : active ? "Có hiệu lực đến" : "Đã hết hạn"} · {new Date(link.expiresAt).toLocaleString("vi-VN")} · {link.views} lượt xem</summary>
        {active && <><QrCode value={url} size={144}/>
          <input aria-label="Link xem điểm" readOnly value={url} onFocus={e => e.target.select()}/>
          <button type="button" className="button plain" onClick={() => navigator.clipboard.writeText(url).then(() => setMessage("Đã sao chép."),() => setMessage(url))}>Sao chép</button>
          <button type="button" className="button plain" disabled={busy} onClick={() => manage("status",link)}>Cập nhật lượt xem</button>
          <button type="button" className="button plain" disabled={busy} onClick={() => manage("revoke",link)}>Thu hồi link</button></>}
      </details>;
    })}
    {message && <p role="status">{message}</p>}
  </div>;
}
