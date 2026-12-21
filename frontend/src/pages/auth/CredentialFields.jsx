import { useState } from "react";
import { Eye, EyeOff, LockKeyhole, UserRound } from "lucide-react";

export function CredentialFields() {
  const [show,setShow] = useState(false);
  return <>
    <label className="credential">Tên đăng nhập
      <span><UserRound/><input name="username" autoComplete="username" maxLength={64} required placeholder="Nhập tên đăng nhập"/></span>
    </label>
    <div className="credential">
      <label htmlFor="login-password">Mật khẩu</label>
      <span><LockKeyhole/><input id="login-password" name="password" type={show ? "text" : "password"}
        autoComplete="current-password" maxLength={256} required placeholder="Nhập mật khẩu"/>
        <button className="access-button w-[46px] flex-none" type="button" aria-label={show ? "Ẩn mật khẩu" : "Hiện mật khẩu"} onClick={() => setShow(!show)}>
          {show ? <EyeOff/> : <Eye/>}</button>
      </span>
    </div>
  </>;
}
