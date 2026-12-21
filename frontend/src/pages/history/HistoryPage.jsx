import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { hashStudentId } from "#shared/transcript.js";
import { dateFormat, shortHex, verificationUrl } from "../../utils/format.js";
import { Feedback, PageIntro } from "../../components/ui/Ui.jsx";
import "./history.css";

const loadingStatus = { text: "Đang tải nhật ký…" };
const PAGE_SIZE = 10;

export function HistoryPage({ active, chain, connectionError, account, mayIssue, writing, setWriting, issuances, onCorrect }) {
  const [records, setRecords] = useState([]);
  const [status, setStatus] = useState(loadingStatus);
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState("all");
  const [page, setPage] = useState(1);
  const [nameStatus, setNameStatus] = useState(null);
  const request = useRef(0);
  const dialog = useRef(null);
  const cancel = useRef(null);
  const selected = useRef(null);

  const refresh = useCallback(async (showLoading = true) => {
    if (!chain) return;
    const id = ++request.current;
    if (showLoading) setStatus(loadingStatus);
    try {
      const history = await chain.history();
      if (id !== request.current) return;
      setRecords(history);
      if (showLoading) setStatus(history.length ? null : { text: "Chưa có bảng điểm nào." });
    } catch {
      if (id === request.current) setStatus({ text: "Không đọc được nhật ký blockchain.", tone: "bad" });
    }
  }, [chain]);

  useEffect(() => {
    if (active) refresh();
  }, [active, refresh, issuances]);

  // Lắng nghe sự kiện on-chain thời gian thực
  useEffect(() => {
    if (!active || !chain) return;
    return chain.subscribe(() => refresh(false));
  }, [active, chain, refresh]);

  const filteredRecords = useMemo(() => {
    const q = search.trim();
    const qLower = q.toLowerCase();
    const studentHash = q && chain && !chain.isLive ? hashStudentId(q, chain.config.registryId) : null;
    return records.filter((rec) => {
      if (filterMode === "active" && rec.revokedAt) return false;
      if (filterMode === "revoked" && !rec.revokedAt) return false;
      if (filterMode === "mine" && rec.issuer !== account) return false;
      if (q) {
        const matchFp = rec.fingerprint.toLowerCase().includes(qLower);
        const matchStudent = studentHash && rec.studentIdHash?.toLowerCase() === studentHash;
        if (!matchFp && !matchStudent) return false;
      }
      return true;
    });
  }, [records, search, filterMode, account, chain]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRecords = filteredRecords.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  async function copy(fingerprint) {
    try {
      await navigator.clipboard.writeText(fingerprint);
      setStatus({ text: "Đã sao chép mã xác thực.", tone: "good" });
    } catch {
      setStatus({ text: fingerprint });
    }
  }

  function askToRevoke(fingerprint) {
    selected.current = fingerprint;
    dialog.current.returnValue = "";
    dialog.current.showModal();
    cancel.current.focus();
  }

  async function confirmRevoke(event) {
    const fingerprint = selected.current;
    selected.current = null;
    if (!fingerprint || event.currentTarget.returnValue !== "revoke" || writing) return;
    setWriting(true);
    setStatus({ text: "Đang ghi trạng thái thu hồi lên blockchain…" });
    try {
      await chain.revoke(account, fingerprint);
      setStatus({ text: "Đã thu hồi bảng điểm.", tone: "good" });
      await refresh(false);
    } catch {
      setStatus({ text: "Không xác nhận được thu hồi. Hãy làm mới nhật ký để kiểm tra lại.", tone: "bad" });
    } finally {
      setWriting(false);
    }
  }

  async function saveIssuerName(event) {
    event.preventDefault();
    if (writing || !chain?.supportsIssuerNames || account !== chain.administrator) return;
    const values = new FormData(event.currentTarget);
    const address = values.get("issuer").trim();
    const name = values.get("name").trim();
    setWriting(true);
    setNameStatus({ text: "Đang chờ blockchain xác nhận tên đơn vị…" });
    try {
      if (!await chain.canIssue(address)) throw new Error("Ví chưa được cấp quyền phát hành.");
      await chain.setIssuerName(account, address, name);
      setNameStatus({ text: name ? "Đã xác nhận tên đơn vị cho ví phát hành." : "Đã xóa tên đơn vị của ví.", tone: "good" });
    } catch (error) {
      setNameStatus({ text: error.shortMessage ?? error.message, tone: "bad" });
    } finally {
      setWriting(false);
    }
  }

  return (
    <section id="history" className="page" aria-labelledby="history-title" hidden={!active}>
      <PageIntro id="history-title" title="Nhật ký bảng điểm"
        description="Theo dõi các giao dịch phát hành và trạng thái thu hồi của từng bảng điểm.">
        <button type="button" className="button secondary" disabled={!chain || writing}
          onClick={() => refresh()}>Làm mới</button>
      </PageIntro>
      <section className="card history-card" aria-labelledby="records-title">
        <div className="card-header history-header">
          <h2 id="records-title">Bảng điểm đã ghi nhận ({filteredRecords.length})</h2>
          <div className="history-filters">
            <input type="search" className="history-search"
              placeholder={chain?.isLive ? "Tìm mã xác thực…" : "Tìm mã SV hoặc mã xác thực…"}
              aria-label={chain?.isLive ? "Tìm theo mã xác thực" : "Tìm theo mã sinh viên hoặc mã xác thực"}
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
            <select aria-label="Lọc trạng thái" value={filterMode}
              onChange={(e) => { setFilterMode(e.target.value); setPage(1); }}>
              <option value="all">Tất cả</option>
              <option value="active">Còn hiệu lực</option>
              <option value="revoked">Đã thu hồi</option>
              <option value="mine">Do tài khoản này cấp</option>
            </select>
          </div>
        </div>
        <Feedback id="history-status" status={connectionError ? { text: connectionError, tone: "bad" } : status} />
        {pagedRecords.length > 0 && (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Mã xác thực</th><th scope="col">Phát hành</th><th scope="col">Thời gian</th>
                  <th scope="col">Trạng thái</th><th scope="col">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {pagedRecords.map(({ fingerprint, issuer, issuedAt, revokedAt, transactionHash, replacement }) => {
                  const mayRevoke = account === chain.administrator || (mayIssue && account === issuer);
                  return (
                    <tr key={fingerprint}>
                      <td>
                        <button type="button" className="copy-button" title="Sao chép mã xác thực"
                          aria-label={`Sao chép mã xác thực ${shortHex(fingerprint)}`}
                          onClick={() => copy(fingerprint)}>
                          <code className="fingerprint" title={fingerprint}>{shortHex(fingerprint)}</code>
                        </button>
                        <small className="transaction-id" title={transactionHash}>Giao dịch {shortHex(transactionHash)}</small>
                      </td>
                      <td><span className="monospace" title={issuer}>{shortHex(issuer)}</span></td>
                      <td>{dateFormat.format(issuedAt * 1000)}</td>
                      <td>
                        <span className={revokedAt ? "pill revoked" : "pill active"}>
                          {replacement ? "Đã được thay thế" : revokedAt ? "Đã thu hồi" : "Hiệu lực"}
                        </span>
                      </td>
                      <td>
                        <div className="history-actions">
                          {!revokedAt && mayRevoke && <button type="button" className="button button-revoke" disabled={writing}
                            onClick={() => askToRevoke(fingerprint)}>Thu hồi</button>}
                          {!revokedAt && chain.supportsCorrections && mayIssue && account === issuer &&
                            <button type="button" className="button secondary compact" disabled={writing}
                              onClick={() => onCorrect({ fingerprint, issuer })}>Đính chính</button>}
                          {replacement && <a className="button plain" target="_blank" rel="noopener"
                            href={verificationUrl({ fingerprint: replacement, registryId: chain.config.registryId })}>Xem bản mới</a>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {totalPages > 1 && (
          <div className="history-pagination">
            <button type="button" className="button secondary compact"
              disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}>Trang trước</button>
            <span>Trang {safePage} / {totalPages}</span>
            <button type="button" className="button secondary compact"
              disabled={safePage >= totalPages} onClick={() => setPage(safePage + 1)}>Trang sau</button>
          </div>
        )}
      </section>
      {chain?.supportsIssuerNames && account === chain.administrator && (
        <section className="card issuer-settings" aria-labelledby="issuer-settings-title">
          <h2 id="issuer-settings-title">Xác nhận tên đơn vị cấp</h2>
          <form className="field-grid" onSubmit={saveIssuerName}>
            <label>Địa chỉ ví đã có quyền phát hành
              <input name="issuer" required pattern="0x[0-9a-fA-F]{40}" defaultValue={account} disabled={writing} />
            </label>
            <label>Tên trường hoặc phòng đào tạo
              <input name="name" maxLength={80} placeholder="Để trống để xóa tên đã xác nhận" disabled={writing} />
            </label>
            <button type="submit" className="button secondary" disabled={writing}>Lưu tên đơn vị</button>
          </form>
          <Feedback id="issuer-name-status" status={nameStatus} />
        </section>
      )}
      <dialog ref={dialog} className="history-dialog" aria-labelledby="revoke-title" onClose={confirmRevoke}>
        <form method="dialog">
          <h2 id="revoke-title">Thu hồi bảng điểm</h2>
          <p>Bảng điểm đã thu hồi sẽ không còn được xác minh là hợp lệ. Thao tác được ghi lại trên blockchain.</p>
          <div className="dialog-actions">
            <button type="submit" className="button secondary" value="cancel" ref={cancel}>Hủy</button>
            <button type="submit" className="button danger" value="revoke">Xác nhận thu hồi</button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
