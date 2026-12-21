import { useState } from "react";
import { ArrowRight, FileCheck2, GraduationCap, Landmark } from "lucide-react";
import { Feedback } from "../../components/ui/Ui.jsx";
import { officeRequest } from "../../services/office.js";
import { CredentialFields } from "./CredentialFields.jsx";
import illustration from "./ledger.svg";
import "./access.css";

export function OfficeLogin({ loading, onLogin, navigate }) {
  const [student,setStudent] = useState(false);
  const [busy,setBusy] = useState(false);
  const [status,setStatus] = useState(null);

  async function login(event) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setStatus(null);
    try {
      const session = await officeRequest(student ? "campus/login" : "login", Object.fromEntries(fields));
      if (student) navigate("portal");
      else onLogin(session);
    } catch (error) {
      setStatus({ text:error.message, tone:"bad" });
    } finally { setBusy(false); }
  }

  return <section id="login" aria-labelledby="login-title">
    <div className="access-cover">
      <img src={illustration} alt="" />
      <div><h2>Bảng điểm số trên blockchain</h2>
        <p>Phát hành, lưu trữ và xác minh kết quả học tập.</p></div>
    </div>
    <div className="access-pane">
      <div className="login-body">
        <h1 id="login-title">Đăng nhập</h1>
        <p>{student ? "Dùng tài khoản sinh viên do phòng đào tạo cấp." : "Dành cho cán bộ phòng đào tạo và giáo vụ."}</p>
        <div className="role-switch" role="group" aria-label="Loại tài khoản">
          {["Cán bộ","Sinh viên"].map((label,i) => <button key={label} type="button" disabled={busy}
            aria-pressed={student === Boolean(i)} onClick={() => {setStudent(Boolean(i)); setStatus(null);}}>
            {i ? <GraduationCap/> : <Landmark/>}{label}</button>)}
        </div>
        <form onSubmit={login} key={String(student)}>
          <CredentialFields/>
          <Feedback id="office-login-status" status={status}/>
          <button className="button primary" type="submit" disabled={busy || loading}>
            {busy ? "Đang đăng nhập…" : loading ? "Đang kiểm tra phiên…" : "Đăng nhập"}<ArrowRight/></button>
        </form>
        <div className="guest-access">
          <p>Không cần đăng nhập</p>
          <button className="button secondary" onClick={() => navigate("verify")}><FileCheck2/>Xác minh bảng điểm</button>
          <button className="button plain" onClick={() => navigate("batch")}>Xác minh nhiều tệp</button>
        </div>
      </div>
    </div>
  </section>;
}
