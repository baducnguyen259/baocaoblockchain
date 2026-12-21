import { useEffect, useState } from "react";
import { Feedback, PageIntro } from "../../components/ui/Ui.jsx";
import { officeRequest } from "../../services/office.js";
import { shortHex } from "../../utils/format.js";

export function RegistrarPage({ chain, account, writing, setWriting }) {
  const [registrars, setRegistrars] = useState([]);
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let current = true;
    setLoading(true);
    officeRequest("registrars").then(async (users) => {
      const rows = await Promise.all(users.map(async (user) => ({
        ...user, allowed: await chain.canIssue(user.wallet)
      })));
      if (current) setRegistrars(rows);
    }).catch(() => {
      if (current) setStatus({ text: "Chưa tải được danh sách giảng viên. Hãy làm mới để thử lại.", tone: "bad" });
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [chain, revision]);

  async function grant(user) {
    setStatus({ text: chain.isLive ? "Xác nhận cấp quyền phát hành trong MetaMask…" : "Đang cấp quyền trên blockchain…" });
    try {
      if (!await chain.canIssue(user.wallet)) await chain.grantIssuer(account, user.wallet);
      setStatus({ text: `Giảng viên ${user.username} đã có thể đăng nhập và phát hành bảng điểm.`, tone: "good" });
    } catch {
      setStatus({ text: `Đã lưu tài khoản ${user.username}. Hãy kiểm tra trạng thái trong danh sách và bấm Cấp quyền nếu còn chờ.`, tone: "bad" });
    } finally {
      setRevision((value) => value + 1);
    }
  }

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
        username: fields.get("username"), password: fields.get("password"), wallet: fields.get("wallet")
      });
      form.reset();
      await grant(user);
    } catch (error) {
      setStatus({ text: error.message, tone: "bad" });
      setRevision((value) => value + 1);
    } finally {
      setWriting(false);
    }
  }

  return (
    <section id="registrars" className="page" aria-labelledby="registrar-title">
      <PageIntro id="registrar-title" title="Tài khoản giảng viên"
        description="Giảng viên được phát hành bảng điểm và chỉ có thể thu hồi, đính chính bảng điểm do chính mình cấp." />
      <div className="form-stack">
        <form className="card field-grid" onSubmit={create}>
          <h2 className="span-two">Cấp tài khoản</h2>
          <label className={chain.isLive ? undefined : "span-two"}>Tên đăng nhập
            <input name="username" autoComplete="off" required minLength={3} maxLength={64}
              placeholder="Ví dụ: giangvien.cntt" disabled={writing} />
          </label>
          {chain.isLive && <label>Địa chỉ ví MetaMask của giảng viên
            <input name="wallet" placeholder="0x…" required maxLength={42} disabled={writing} />
          </label>}
          <label>Mật khẩu
            <input type="password" name="password" autoComplete="new-password" placeholder="Tối thiểu 8 ký tự"
              required minLength={8} maxLength={256} disabled={writing} />
          </label>
          <label>Nhập lại mật khẩu
            <input type="password" name="repeatPassword" autoComplete="new-password"
              required minLength={8} maxLength={256} disabled={writing} />
          </label>
          {!chain.isLive && <p className="span-two">Mỗi tài khoản giảng viên được liên kết với một ví riêng.</p>}
          <button className="button primary" disabled={writing || loading} type="submit">Cấp tài khoản giảng viên</button>
          <div className="span-two"><Feedback id="registrar-status" status={status} /></div>
        </form>
        <section className="card">
          <div className="card-header split">
            <h2>Danh sách giảng viên</h2>
            <button type="button" className="button secondary compact" disabled={writing || loading}
              onClick={() => { setStatus(null); setRevision((value) => value + 1); }}>Làm mới</button>
          </div>
          {loading ? <p>Đang tải danh sách…</p> : <div className="table-scroll">
            <table aria-label="Danh sách giảng viên">
              <thead><tr><th>Tên đăng nhập</th><th>Ví liên kết</th><th>Quyền phát hành</th></tr></thead>
              <tbody>{registrars.map((user) => <tr key={user.username}>
                <td>{user.username}</td>
                <td><code title={user.wallet}>{shortHex(user.wallet)}</code></td>
                <td>{user.allowed ? <span className="pill bg-tint text-deep">Đã cấp quyền</span> :
                  <button type="button" className="button secondary compact" disabled={writing}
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
