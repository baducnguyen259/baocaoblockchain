import { useState } from "react";
import { ArrowRight, FileCheck2, GraduationCap, Landmark } from "lucide-react";
import { Feedback } from "../../components/ui/Ui.jsx";
import { officeRequest } from "../../services/office.js";
import { CredentialFields } from "./CredentialFields.jsx";
import illustration from "./ledger.svg";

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

  return <section className="min-h-svh bg-surface min-[821px]:grid min-[821px]:grid-cols-[49fr_51fr]" id="login" aria-labelledby="login-title">
    <div className="relative isolate grid content-center justify-items-center bg-[radial-gradient(ellipse_at_58%_40%,#287ff4,#0b53c9_56%,#063892)] py-[110px] text-center text-white max-[821px]:hidden before:absolute before:inset-0 before:-z-1 before:bg-[linear-gradient(#bbe8ff1c_1px,transparent_1px),linear-gradient(90deg,#bbe8ff1c_1px,transparent_1px)] before:bg-size-[46px_46px] before:[mask-image:radial-gradient(ellipse,black_24%,transparent_78%)]">
      <img className="w-[min(100%,74vh,830px)] animate-[settle_.65s_ease-out] [mask-image:linear-gradient(90deg,transparent,#000_10%_90%,transparent)]" src={illustration} alt="" />
      <div><h2 className="mx-3 mt-3 mb-[9px] text-[clamp(1.5rem,2.22vw,2.6rem)] tracking-[-.045em]">Bảng điểm số trên blockchain</h2>
        <p className="px-5 leading-[1.6] text-[#dcefff]">Phát hành, lưu trữ và xác minh kết quả học tập.</p></div>
    </div>
    <div className="grid place-items-center px-9 pt-28 pb-[68px] max-[821px]:min-h-svh max-[821px]:px-[22px] max-[821px]:pt-[108px] max-[821px]:pb-[100px]">
      <div className="w-full max-w-[415px] min-w-0">
        <h1 className="text-[2.27rem] max-[421px]:text-[1.9rem]" id="login-title">Đăng nhập</h1>
        <p className="mt-2.5 mb-[26px] leading-[1.6] text-muted">{student ? "Dùng tài khoản sinh viên do phòng đào tạo cấp." : "Dành cho cán bộ phòng đào tạo và giảng viên."}</p>
        <div className="mb-[26px] flex gap-1 rounded-xl bg-canvas p-1" role="group" aria-label="Loại tài khoản">
          {["Cán bộ","Sinh viên"].map((label,i) => <button className="access-button flex-1 rounded-[9px] text-[.93rem] aria-pressed:bg-surface aria-pressed:font-semibold aria-pressed:text-primary aria-pressed:shadow-[0_1px_5px_#10386b20]" key={label} type="button" disabled={busy}
            aria-pressed={student === Boolean(i)} onClick={() => {setStudent(Boolean(i)); setStatus(null);}}>
            {i ? <GraduationCap/> : <Landmark/>}{label}</button>)}
        </div>
        <form className="grid gap-5" onSubmit={login} key={String(student)}>
          <CredentialFields/>
          <Feedback id="office-login-status" status={status}/>
          <button className="button primary mt-[5px] min-h-[49px] text-[1rem]" type="submit" disabled={busy || loading}>
            {busy ? "Đang đăng nhập…" : loading ? "Đang kiểm tra phiên…" : "Đăng nhập"}<ArrowRight/></button>
        </form>
        <div className="text-center">
          <p className="mt-7 mb-[22px] flex items-center gap-4 text-[.84rem] text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">Không cần đăng nhập</p>
          <button className="button secondary min-h-[49px] w-full text-[1rem]" onClick={() => navigate("verify")}><FileCheck2/>Xác minh bảng điểm</button>
          <button className="button plain mt-2 text-[.88rem]" onClick={() => navigate("batch")}>Xác minh nhiều tệp</button>
        </div>
      </div>
    </div>
  </section>;
}
