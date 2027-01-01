import { ShortText } from "../../components/ui/ShortText.jsx";
import { useEffect, useRef, useState } from "react";
import { Feedback, PageIntro } from "../../components/ui/Ui.jsx";
import { officeRequest } from "../../services/office.js";
import { dateFormat, downloadTranscript, shortHex } from "../../utils/format.js";
import { issueDocument } from "../../services/issuance.js";
import { verifyDocumentContent } from "../../services/verification.js";
import { restoreTransactions } from "../../services/reconciliation.js";

const labels = { revoking:"Chờ thu hồi bản cũ", ready:"Đã thu hồi · Chờ cấp bản mới", waiting:"Chờ ký hoặc chưa nhận mã", sent:"Đã gửi · Chờ xác nhận", failed:"Giao dịch thất bại",
  mismatch:"Ví phát hành không khớp", cancelled:"Đã hủy", confirmed:"Đã xác nhận" };

export function OfficeRecords({ admin, active, issuances, wallet, chain, account, writing, setWriting, onIssued }) {
  const registryId = chain?.config.registryId;
  const [records, setRecords] = useState([]);
  const [cursor, setCursor] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);

  const online = useRef(true);
  const [connection, setConnection] = useState("Đang kiểm tra kết nối…");
  const working = useRef(false);
  const [recovering, setRecovering] = useState(false);

  // Kiểm tra khi đăng nhập, có mạng trở lại và định kỳ để phát hiện cả khi Docker hoặc RPC khởi động lại.
  useEffect(() => {
    let current = true;
    // Chạy lại các bước đọc mã và đối soát mà không gửi giao dịch mới.
    async function recover() {
      if (working.current) return;
      if (!navigator.onLine) {
        setConnection("Mất mạng · Sẽ tự đối soát khi có kết nối");
        return;
      }
      working.current = true;
      setRecovering(true);
      try {
        const health = await officeRequest("health");
        if (!current) return;
        if (!health.blockchain) {
          online.current = false;
          setConnection("Database đã kết nối · Blockchain chưa phản hồi");
          return;
        }
        if (registryId) await restoreTransactions(registryId, wallet);
        if (!current) return;
        const result = await officeRequest("confirm", { all:true, automatic:true });
        if (!current) return;
        setConnection(result.unavailable
          ? `Có ${result.unavailable} mã chưa tra được · Sẽ tự thử lại`
          : "Database và blockchain đã kết nối · Kiểm tra lúc " + new Date().toLocaleTimeString("vi-VN"));
        if (result.total || !online.current) setRevision(value => value + 1);
        online.current = true;
        if (result.confirmed) setStatus({ text:`Đã tự đối soát ${result.confirmed} hồ sơ.`, tone:"good" });
      } catch {
        online.current = false;
        if (current) setConnection("Chưa kết nối được máy chủ, database hoặc RPC · Sẽ tự thử lại");
      } finally {
        if (current) { working.current = false; setRecovering(false); }
      }
    }
    // Giữ dữ liệu đang xem trong lúc trình duyệt mất mạng.
    function offline() {
      online.current = false;
      setConnection("Mất mạng · Sẽ tự đối soát khi có kết nối");
    }
    const initial = setTimeout(recover, 0);
    const timer = setInterval(recover, 45000);
    window.addEventListener("online",recover);
    window.addEventListener("offline",offline);
    return () => {
      current = false;
      clearTimeout(initial);
      clearInterval(timer);
      working.current = false;
      window.removeEventListener("online",recover);
      window.removeEventListener("offline",offline);
    };
  }, [wallet, registryId]);

  useEffect(() => {
    if (!active) return;
    let current = true;
    setBusy(true);
    officeRequest(`documents${cursor}`).then(({ rows, hasMore }) => {
      if (!current) return;
      setRecords(rows);
      setHasMore(hasMore);
    }).catch((error) => {
      if (current) { online.current = false; setStatus({ text: error.message, tone: "bad" }); }
    }).finally(() => {
      if (current) setBusy(false);
    });
    return () => { current = false; };
  }, [active, cursor, issuances, revision]);

  // Nạp đúng tệp đã lưu trước khi ký lại, kể cả khi đã đóng trình duyệt giữa hai giao dịch.
  async function resume(fingerprint, previous) {
    if (working.current || writing || busy) return;
    if (account !== wallet) {
      setStatus({text:"Hãy kết nối đúng ví đã phát hành bản gốc.",tone:"bad"});
      return;
    }
    working.current = true;
    setWriting(true);
    setBusy(true);
    try {
      await restoreTransactions(registryId,wallet);
      const file = verifyDocumentContent(await officeRequest("documents/" + fingerprint),chain);
      if (file.fingerprint !== fingerprint) throw new Error("Mã tệp không khớp hồ sơ.");
      const { studentName, studentId, term } = file.transcript;
      if (!window.confirm(`Tiếp tục đính chính ${term} của ${studentName} (${studentId})? Bản cũ phải được thu hồi trước khi ký cấp bản mới.`)) return;
      setStatus({text:"Đang kiểm tra trạng thái hai bản trên blockchain…"});
      const { saved } = await issueDocument(chain,account,file,previous,
        () => setStatus({text:"Đang chờ xác nhận bản mới…"}),
        () => setStatus({text:"Xác nhận thu hồi bản cũ trên MetaMask, sau đó ký cấp bản mới."}));
      setStatus(saved ? {text:"Đã thu hồi bản cũ và xác nhận bản đính chính.",tone:"good"}
        : {text:"Đã phát hành bản mới. Hãy đối soát để xác nhận trong kho."});
      onIssued();
    } catch (error) {
      setStatus({text:error.code === "ACTION_REJECTED" ? "Đã từ chối ký. Bản mới vẫn chờ xử lý." : error.message,tone:"bad"});
    } finally {
      working.current = false;
      setWriting(false);
      setBusy(false);
      setRevision(value => value + 1);
    }
  }

  // Đối soát cả sổ theo phạm vi của ví hoặc thao tác trên một hồ sơ cụ thể.
  async function act(fingerprint, action) {
    if (busy) return;
    if (working.current) { setStatus({ text:"Đang tự đối soát, vui lòng chờ." }); return; }
    if (action === "cancel" && !window.confirm("Chỉ hủy nếu bạn đã kiểm tra MetaMask và chắc chắn không còn giao dịch đang chờ. Hủy hồ sơ này?")) return;
    working.current = true;
    setBusy(true);
    setStatus(null);
    try {
      if (action === "download") {
        downloadTranscript(await officeRequest(`documents/${fingerprint}`));
        return;
      }
      if (registryId) await restoreTransactions(registryId, wallet);
      if (action === "cancel") {
        await officeRequest("cancel", { fingerprints:[fingerprint] });
        setStatus({ text:"Đã hủy hồ sơ chờ. Nhật ký vẫn được giữ lại.", tone:"good" });
      } else {
        const result = await officeRequest("confirm", fingerprint ? { fingerprints:[fingerprint] } : { all:true });
        setStatus({ text: result.total
          ? `Đã kiểm tra ${result.total} hồ sơ · Xác nhận ${result.confirmed} · Còn chờ ${result.pending} · Thất bại ${result.failed} · Chưa tra được ${result.unavailable}`
          : "Không có hồ sơ chờ đối soát của ví này.",
          tone:result.failed || result.unavailable ? "bad" : result.pending ? undefined : "good" });
      }
      setRevision(value => value + 1);
    } catch (error) {
      setStatus({ text: error.message, tone: "bad" });
    } finally {
      working.current = false;
      setBusy(false);
    }
  }

  return (
    <section id="records" className="page" hidden={!active} aria-labelledby="office-records-title">
      <PageIntro id="office-records-title" title="Hồ sơ bảng điểm"
        description={admin ? "Xem hồ sơ bảng điểm của Phòng đào tạo và các giảng viên." : "Xem và tải bảng điểm của tất cả sinh viên trong khoa được phân công."}>
        <div className="flex flex-wrap gap-2">
        <button className="button primary" disabled={busy || recovering} onClick={() => act(null,"all")}>Đối soát toàn bộ</button>
        <button className="button secondary" disabled={busy || recovering} onClick={() => {
          setStatus(null);
          setCursor("");
          setRevision(value => value + 1);
        }}>Làm mới</button>
        </div>
      </PageIntro>
      <section className="card">
        <p className="mb-2 text-sm text-muted" role="status">{recovering ? "Đang kiểm tra kết nối và hồ sơ chờ…" : connection}</p>
        <p className="mb-3 text-sm">Đối soát toàn bộ kiểm tra các hồ sơ chờ của ví đang đăng nhập trên tất cả các trang. Không cần ký lại.</p>
        <Feedback id="office-records-status" status={status} />
        {!records.length && <p>{busy ? "Đang tải hồ sơ…" : "Chưa có hồ sơ bảng điểm."}</p>}
        {records.length > 0 && <div className="table-scroll">
          <table aria-label="Hồ sơ bảng điểm">
            <thead>
              <tr><th>Sinh viên</th><th>Học kỳ</th><th>Người lưu</th><th>Mã xác thực</th><th>Đối soát</th><th>Thao tác</th></tr>
            </thead>
            <tbody>
              {records.map(({ fingerprint, studentId, studentName, term, createdBy, wallet: owner, confirmedAt, state, txHash, audit, checkedAt, previous, revokeHash }) => (
                <tr key={fingerprint}>
                  <td><ShortText>{`${studentId} · ${studentName}`}</ShortText></td>
                  <td><ShortText>{term}</ShortText></td><td><span className="short-text" tabIndex={0} title={`${createdBy} · ${owner}`}>{createdBy}</span></td>
                  <td><code title={fingerprint}>{shortHex(fingerprint)}</code></td>
                  <td>
                    <strong>{labels[state] ?? "Chờ xác nhận"}</strong>
                    {confirmedAt && <div>{dateFormat.format(new Date(confirmedAt))}</div>}
                    {previous && <div title={previous}>Bản gốc {shortHex(previous)}</div>}
                    {revokeHash && <a className="block underline" href={`https://sepolia.etherscan.io/tx/${revokeHash}`} target="_blank" rel="noopener noreferrer">Giao dịch thu hồi</a>}
                    {txHash && <a className="block underline" href={`https://sepolia.etherscan.io/tx/${txHash}`} target="_blank" rel="noopener noreferrer" title={txHash}>Giao dịch {shortHex(txHash)}</a>}
                    {audit?.length > 0 && <details className="mt-1 text-sm">
                      <summary className="cursor-pointer">Nhật ký</summary>
                      {audit.map((entry,index) => <p key={index}>{dateFormat.format(new Date(entry.at))} · {entry.action === "auto" ? "Tự động · " : entry.action === "check" ? "Đối soát · " : ""}{labels[entry.state]}</p>)}
                      {checkedAt && <small>Kiểm tra gần nhất {dateFormat.format(new Date(checkedAt))}</small>}
                    </details>}
                  </td>
                  <td><div className="flex flex-wrap gap-1.5">
                    {confirmedAt
                      ? <button className="button secondary compact" type="button" disabled={busy || recovering}
                        onClick={() => act(fingerprint, "download")}>Tải JSON</button>
                      : owner === wallet
                        ? <>
                          {previous && chain?.twoStepCorrection && ["revoking","ready","waiting","failed"].includes(state) &&
                            <button type="button" className="button primary compact" disabled={busy || recovering || writing}
                              onClick={() => resume(fingerprint,previous)}>Tiếp tục đính chính</button>}
                          <button className="button secondary compact" type="button" disabled={busy || recovering}
                            onClick={() => act(fingerprint, "check")}>{state === "cancelled" ? "Kiểm tra lại trên chuỗi" : "Đối soát"}</button>
                          {(state === "waiting" || (state === "failed" && !previous) || (state === "revoking" && !revokeHash)) && <button className="button secondary compact text-error" type="button"
                            disabled={busy || recovering} onClick={() => act(fingerprint, "cancel")}>Hủy hồ sơ chờ</button>}
                        </>
                        : <span>Chờ người lưu đối soát</span>}
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
        {(cursor || hasMore) && <div className="mt-3.5 flex flex-wrap items-center justify-end gap-3 text-[.9rem] text-muted">
          <button className="button secondary compact" type="button" disabled={busy || !cursor}
            onClick={() => setCursor("")}>Về trang đầu</button>
          <button className="button secondary compact" type="button" disabled={busy || !hasMore}
            onClick={() => {
              const { createdAt, fingerprint } = records.at(-1);
              setCursor(`?${new URLSearchParams({ before: createdAt, cursor: fingerprint })}`);
            }}>Trang sau</button>
        </div>}
      </section>
    </section>
  );
}
