import { useEffect, useState } from "react";
import { Feedback, PageIntro } from "../../components/ui/Ui.jsx";
import { officeRequest } from "../../services/office.js";
import { dateFormat, downloadTranscript, shortHex } from "../../utils/format.js";

export function OfficeRecords({ admin, active, issuances, wallet }) {
  const [records, setRecords] = useState([]);
  const [cursor, setCursor] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null);

  useEffect(() => {
    if (!active) return;
    let current = true;
    setBusy(true);
    officeRequest(`documents${cursor}`).then(({ rows, hasMore }) => {
      if (!current) return;
      setRecords(rows);
      setHasMore(hasMore);
    }).catch((error) => {
      if (current) setStatus({ text: error.message, tone: "bad" });
    }).finally(() => {
      if (current) setBusy(false);
    });
    return () => { current = false; };
  }, [active, cursor, issuances, revision]);

  async function act(fingerprint, download) {
    setBusy(true);
    setStatus(null);
    try {
      if (download) {
        downloadTranscript(await officeRequest(`documents/${fingerprint}`));
      } else {
        const { confirmed } = await officeRequest("confirm", { fingerprints: [fingerprint] });
        setStatus(confirmed ? { text: "Đã đối soát với blockchain.", tone: "good" }
          : { text: "Chưa có giao dịch phát hành của ví này cho hồ sơ." });
        setRevision((value) => value + 1);
      }
    } catch (error) {
      setStatus({ text: error.message, tone: "bad" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="records" className="page" hidden={!active} aria-labelledby="office-records-title">
      <PageIntro id="office-records-title" title="Hồ sơ bảng điểm"
        description={admin ? "Xem hồ sơ bảng điểm của Phòng đào tạo và các giảng viên." : "Xem và tải bảng điểm của tất cả sinh viên trong khoa được phân công."}>
        <button className="button secondary" disabled={busy} onClick={() => {
          setStatus(null);
          setCursor("");
          setRevision(value => value + 1);
        }}>Làm mới</button>
      </PageIntro>
      <section className="card">
        <Feedback id="office-records-status" status={status} />
        {!records.length && <p>{busy ? "Đang tải hồ sơ…" : "Chưa có hồ sơ bảng điểm."}</p>}
        {records.length > 0 && <div className="table-scroll">
          <table aria-label="Hồ sơ bảng điểm">
            <thead>
              <tr><th>Sinh viên</th><th>Học kỳ</th><th>Người lưu</th><th>Mã xác thực</th><th>Đối soát</th><th>Thao tác</th></tr>
            </thead>
            <tbody>
              {records.map(({ fingerprint, studentId, studentName, term, createdBy, wallet: owner, confirmedAt }) => (
                <tr key={fingerprint}>
                  <td>{studentId} · {studentName}</td><td>{term}</td><td title={owner}>{createdBy}</td>
                  <td><code title={fingerprint}>{shortHex(fingerprint)}</code></td>
                  <td>{confirmedAt ? dateFormat.format(new Date(confirmedAt)) : "Chờ xác nhận"}</td>
                  <td><div className="flex flex-wrap gap-1.5">
                    {confirmedAt
                      ? <button className="button secondary compact" type="button" disabled={busy}
                        onClick={() => act(fingerprint, true)}>Tải JSON</button>
                      : owner === wallet
                        ? <button className="button secondary compact" type="button" disabled={busy}
                          onClick={() => act(fingerprint, false)}>Đối soát</button>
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
