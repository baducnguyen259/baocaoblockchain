import { ShortText } from "../../components/ui/ShortText.jsx";
import { useEffect, useState } from "react";
import { Feedback, PageIntro } from "../../components/ui/Ui.jsx";
import { officeRequest } from "../../services/office.js";

export function RegistrarPage({ chain, account, writing, setWriting }) {
  const [faculties, setFaculties] = useState([]);
  const [registrars, setRegistrars] = useState([]);
  const [admin, setAdmin] = useState(null);
  const [issuerWallet, setIssuerWallet] = useState("");
  const [issuerStatus, setIssuerStatus] = useState(null);
  const issuers = [admin, ...registrars].filter(user => user?.wallet);
  const issuer = issuers.find(user => user.wallet === issuerWallet) ?? admin;
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    officeRequest("registrars").then(async ({ users, faculties, admin }) => {
      if (current) setAdmin(admin);
      if (current) setFaculties(faculties);
      const rows = await Promise.all(users.map(async (user) => ({
        ...user, allowed: user.wallet && await chain.canIssue(user.wallet)
      })));
      if (current) setRegistrars(rows);
    }).catch(() => {
      if (current) setStatus({ text: "Chưa tải được danh sách giảng viên. Hãy làm mới để thử lại.", tone: "bad" });
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [chain, revision]);

  // Lưu danh tính công khai gắn với ví đã chọn.
  async function saveIssuer(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setWriting(true);
    try {
      await officeRequest("registrars/issuer", {
        username: issuer.username, wallet: issuer.wallet,
        fullName: fields.get("fullName"), position: fields.get("position")
      });
      setIssuerStatus({ text: "Đã cập nhật thông tin người cấp.", tone: "good" });
      setRevision(value => value + 1);
    } catch (error) {
      setIssuerStatus({ text: error.message, tone: "bad" });
    } finally {
      setWriting(false);
    }
  }

  // Cấp quyền cho ví sau khi giảng viên đã được phân công khoa.
  async function grant(user) {
    setStatus({ text: chain.isLive ? "Xác nhận cấp quyền phát hành trong MetaMask…" : "Đang cấp quyền trên blockchain…" });
    try {
      if (!await chain.canIssue(user.wallet)) await chain.setIssuerAccess(account, user.wallet, true);
      setStatus({ text: `Giảng viên ${user.username} đã có thể đăng nhập và phát hành bảng điểm.`, tone: "good" });
    } catch {
      setStatus({ text: `Đã lưu tài khoản ${user.username}. Hãy kiểm tra trạng thái trong danh sách và bấm Cấp quyền nếu còn chờ.`, tone: "bad" });
    } finally {
      setRevision((value) => value + 1);
    }
  }

  // Cho phép thử lại riêng giao dịch thu hồi nếu khoa đã được gỡ trước đó.
  async function revoke(user, removed = false) {
    if (!removed && !window.confirm(`Thu hồi quyền phát hành của ${user.username} trên ví ${user.wallet}?`)) return;
    setWriting(true);
    try {
      setStatus({ text: "Đang thu hồi quyền phát hành trên blockchain…" });
      if (await chain.canIssue(user.wallet)) await chain.setIssuerAccess(account, user.wallet, false);
      setStatus({ text: (removed ? "Đã gỡ khoa và thu hồi" : "Đã thu hồi") + " quyền phát hành của " + user.username + ".", tone: "good" });
    } catch {
      setStatus({ text: (removed ? "Đã gỡ khoa. " : "") + "Chưa xác nhận được giao dịch thu hồi quyền ví. Làm mới và bấm Thu hồi quyền nếu ví vẫn được cấp quyền.", tone: "bad" });
    } finally {
      setRevision(value => value + 1);
      setWriting(false);
    }
  }

  // Chặn truy cập theo khoa trước khi yêu cầu ký giao dịch thu hồi quyền ví.
  async function updateFaculty(user, faculty) {
    const { username } = user;
    if (faculty === null && !window.confirm(`Gỡ ${user.faculty} khỏi tài khoản ${username}? Giảng viên sẽ mất quyền truy cập dữ liệu khoa này. Tài khoản và ví vẫn được giữ nguyên. Nếu ví có quyền phát hành, bạn cần xác nhận thu hồi quyền trên blockchain.`)) return;
    setWriting(true);
    try {
      await officeRequest("registrars/faculty", { username, faculty, previousFaculty: user.faculty });
      if (faculty === null && user.wallet) {
        await revoke(user, true);
        return;
      }
      setStatus({ text: faculty === null ? `Đã gỡ ${user.faculty} khỏi ${username}.` : `Đã gán ${faculty} cho ${username}.`, tone: "good" });
      setRevision(value => value + 1);
    } catch (error) {
      setStatus({ text: error.message, tone: "bad" });
    } finally {
      setWriting(false);
    }
  }

  // Tạo tài khoản và cấp quyền ngay nếu sổ demo đã gán ví.
  async function create(event) {
    event.preventDefault();
    if (writing) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    if (fields.get("password") !== fields.get("repeatPassword")) {
      setStatus({ text: "Mật khẩu nhập lại chưa khớp.", tone: "bad" });
      return;
    }
    setWriting(true);
    setStatus({ text: "Đang tạo tài khoản giảng viên…" });
    try {
      const user = await officeRequest("registrars", {
        username: fields.get("username"), password: fields.get("password"), faculty: fields.get("faculty")
      });
      form.reset();
      if (chain.isLive) {
        setStatus({ text: `Đã tạo tài khoản ${user.username}. Giảng viên có thể đăng nhập để liên kết ví.`, tone: "good" });
        setRevision((value) => value + 1);
      } else await grant(user);
    } catch (error) {
      setStatus({ text: error.message, tone: "bad" });
      setRevision((value) => value + 1);
    } finally {
      setWriting(false);
    }
  }

  const facultyOptions = <>
    <option value="" disabled>Chọn khoa</option>
    {faculties.map(name => <option key={name} value={name}>{name}</option>)}
  </>;

  return (
    <section id="registrars" className="page" aria-labelledby="registrar-title">
      <PageIntro id="registrar-title" title="Tài khoản giảng viên"
        description="Giảng viên được tra cứu sinh viên, xem và tải tất cả bảng điểm trong khoa được phân công." />
      <div className="form-stack">
        <form className="card field-grid" onSubmit={create}>
          <h2 className="span-two">Cấp tài khoản</h2>
          <label>Tên đăng nhập
            <input name="username" autoComplete="off" required minLength={3} maxLength={64}
              placeholder="Ví dụ: giangvien.cntt" disabled={writing} />
          </label>
          <label className="min-w-0">Khoa
            <select name="faculty" required defaultValue="" disabled={writing || loading} className="w-full min-w-0">
              {facultyOptions}
            </select>
          </label>
          {!loading && !faculties.length && <p className="span-two">Hãy nhập khoa trong hồ sơ sinh viên trước khi cấp tài khoản.</p>}
          <label>Mật khẩu
            <input type="password" name="password" autoComplete="new-password" placeholder="Tối thiểu 8 ký tự"
              required minLength={8} maxLength={256} disabled={writing} />
          </label>
          <label>Nhập lại mật khẩu
            <input type="password" name="repeatPassword" autoComplete="new-password"
              required minLength={8} maxLength={256} disabled={writing} />
          </label>
          <p className="span-two">{chain.isLive
            ? "Giảng viên tự liên kết ví sau khi đăng nhập. Làm mới danh sách để kiểm tra địa chỉ ví và cấp quyền phát hành."
            : "Mỗi tài khoản giảng viên được liên kết với một ví riêng."}</p>
          <button className="button primary" disabled={writing || loading || !faculties.length} type="submit">Cấp tài khoản giảng viên</button>
          <div className="span-two"><Feedback id="registrar-status" status={status} /></div>
        </form>
        {issuer && <form className="card field-grid" onSubmit={saveIssuer}>
          <h2 className="span-two">Thông tin người cấp bảng điểm</h2>
          <p className="span-two">Họ tên và chức vụ hiện tại sẽ hiển thị công khai khi quét QR, kể cả với bảng điểm đã cấp bằng ví này.</p>
          <label className="span-two min-w-0">Tài khoản và ví ký
            <select className="w-full min-w-0 truncate" value={issuer.wallet} disabled={writing || loading}
              onChange={event => { setIssuerWallet(event.target.value); setIssuerStatus(null); }}>
              {issuers.map(user => <option key={user.wallet} value={user.wallet}>{user.username} · {user.wallet}</option>)}
            </select>
          </label>
          <label key={issuer.wallet + "-name"}>Họ và tên người cấp
            <input name="fullName" required maxLength={120} defaultValue={issuer.fullName ?? ""} disabled={writing || loading} />
          </label>
          <label key={issuer.wallet + "-position"}>Chức vụ
            <input name="position" required maxLength={120} defaultValue={issuer.position ?? ""} disabled={writing || loading} />
          </label>
          <button className="button primary" disabled={writing || loading}>Lưu thông tin người cấp</button>
          <Feedback id="issuer-status" status={issuerStatus} />
        </form>}
        <section className="card">
          <div className="card-header split">
            <h2>Danh sách giảng viên</h2>
            <button type="button" className="button secondary compact" disabled={writing || loading}
              onClick={() => { setStatus(null); setRevision((value) => value + 1); }}>Làm mới</button>
          </div>
          {loading ? <p>Đang tải danh sách…</p> : <div className="table-scroll">
            <table aria-label="Danh sách giảng viên">
              <thead><tr><th>Tên đăng nhập</th><th>Khoa</th><th>Ví liên kết</th><th>Quyền phát hành</th></tr></thead>
              <tbody>{registrars.map((user) => <tr key={user.username}>
                <td><ShortText>{user.username}</ShortText></td>
                <td>{user.faculty ? <div className="flex flex-wrap items-center gap-2">
                  <ShortText>{user.faculty}</ShortText>
                  <button type="button" className="button secondary compact" disabled={writing}
                    onClick={() => updateFaculty(user, null)}>Gỡ khoa</button>
                </div> : <form className="flex items-center gap-2" onSubmit={event => {
                  event.preventDefault();
                  updateFaculty(user, new FormData(event.currentTarget).get("faculty"));
                }}>
                  <select aria-label={`Khoa của ${user.username}`} className="w-[148px] min-w-[130px] min-h-9 max-[691px]:w-[130px] truncate px-2 py-1.5 text-[.85rem] max-[691px]:min-h-11" name="faculty" required defaultValue="" disabled={writing}>
                    {facultyOptions}
                  </select>
                  <button className="button secondary compact min-h-9 shrink-0 px-2.5 py-1.5 whitespace-nowrap max-[691px]:min-h-11" disabled={writing || !faculties.length}>Gán khoa</button>
                </form>}</td>
                <td>{user.wallet ? <code className="break-all">{user.wallet}</code> : "Chưa liên kết"}</td>
                <td>{!user.wallet ? "Chờ liên kết ví" : user.allowed ? <div className="flex flex-wrap items-center gap-2">
                  <span className="pill bg-tint text-deep">{user.faculty ? "Đã cấp quyền" : "Ví còn quyền · Chưa có khoa"}</span>
                  <button type="button" className="button secondary compact" disabled={writing || account !== chain.administrator}
                    onClick={() => revoke(user)}>Thu hồi quyền</button>
                </div> : !user.faculty ? "Chưa có khoa · Ví không có quyền" :
                  <button type="button" className="button secondary compact" disabled={writing || account !== chain.administrator}
                    onClick={async () => {
                      setWriting(true);
                      try { await grant(user); } finally { setWriting(false); }
                    }}>Cấp quyền</button>}</td>
              </tr>)}</tbody>
            </table>
          </div>}
        </section>
      </div>
    </section>
  );
}
