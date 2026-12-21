import { useEffect, useState } from "react";
import { Archive, Blocks, BookOpenCheck, ChevronRight, FileCheck2, Files, GraduationCap,
  Landmark, LogIn, LogOut, Menu, Moon, NotebookPen, ScrollText, Signature, Sun,
  UserRoundCog, UsersRound, Wallet, X } from "lucide-react";
import { Feedback } from "../ui/Ui.jsx";
import "./layout.css";

const groups = [
  ["Đào tạo", [
    ["login", "Đăng nhập cán bộ", LogIn],
    ["issue", "Phát hành", NotebookPen],
    ["students", "Sinh viên", UsersRound],
    ["records", "Hồ sơ", Archive],
    ["approvals", "Đồng ký", Signature],
    ["registrars", "Giáo vụ", UserRoundCog]
  ]],
  ["Tra cứu", [
    ["portal", "Cổng sinh viên", GraduationCap],
    ["verify", "Xác minh", FileCheck2],
    ["batch", "Xác minh lô & PDF", Files]
  ]],
  ["Blockchain", [
    ["explorer", "Giao dịch", Blocks],
    ["history", "Nhật ký", ScrollText]
  ]]
];

function getInitialTheme() {
  const saved = localStorage.getItem("theme");
  if (saved === "dark" || saved === "light") return saved;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function AppShell({ route, onRouteChange, showIssue, manageRegistrars, networkLabel, connected,
  account, isLive, connectingLive, walletError, onConnectMetaMask, staff, onLogout, writing, children }) {
  const [theme, setTheme] = useState(getInitialTheme);
  const [open, setOpen] = useState(false);
  const login = route === "login";
  const visible = { login: !staff, issue: showIssue, students: staff, records: isLive && staff,
    approvals: staff, registrars: manageRegistrars, portal: true, verify: true, batch: true,
    explorer: true, history: !isLive || staff };
  const [group, items] = groups.find(([, list]) => list.some(([id]) => id === route));
  const title = items.find(([id]) => id === route)[1];

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  }, [theme]);

  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [route]);

  const network = <div className="network">
    <span className={connected ? "signal online" : "signal"} />
    <div><strong>{isLive ? "Sepolia Testnet" : "Ethereum cục bộ"}</strong>
      <small role="status">{networkLabel}</small></div>
  </div>;
  const brand = <div className="brand"><span><BookOpenCheck size={25}/></span>
    <div>Sổ bảng điểm<small>Blockchain</small></div></div>;
  const toggle = <button className="tool" type="button" aria-label={theme === "dark" ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}
    onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? <Sun/> : <Moon/>}</button>;

  return <div className={login ? "shell access" : "shell"} onKeyDown={e => { if (e.key === "Escape") setOpen(false); }}>
    <a className="skip" href="#content">Đến nội dung chính</a>
    {login ? <header className="access-bar">{brand}
      <div className="topbar-actions">
        <button className="access-link" onClick={() => onRouteChange("explorer")}><Blocks/>Giao dịch</button>
        {toggle}
      </div>
    </header> : <aside className="sidebar">
      {brand}
      <button className="tool menu-toggle" aria-label="Menu chức năng" aria-controls="navigation" aria-expanded={open}
        onClick={() => setOpen(!open)}>{open ? <X/> : <Menu/>}</button>
      <nav className={open ? "navigation expanded" : "navigation"} id="navigation" aria-label="Chức năng">
        {groups.map(([name,list]) => <section key={name}>
          <h2>{name}</h2>
          {list.filter(([id]) => visible[id]).map(([id,label,Icon]) =>
            <button key={id} type="button" aria-current={route === id ? "page" : undefined}
              onClick={() => { setOpen(false); onRouteChange(id); }}>
              <Icon/>{label}
            </button>)}
        </section>)}
      </nav>
      {network}
    </aside>}
    <main className="app-main" id="content" tabIndex={-1}>
      {!login && <header className="topbar">
        <div className="trail"><Landmark/>{group}<ChevronRight size={15}/><strong>{title}</strong></div>
        <div className="topbar-actions">
          {isLive && staff && route !== "verify" && (!account ?
            <button type="button" className="button secondary" disabled={writing || connectingLive}
              onClick={onConnectMetaMask}><Wallet/>{connectingLive ? "Đang kết nối…" : "Kết nối MetaMask"}</button> :
            <span title={account}>MetaMask {account.slice(0,6)}…{account.slice(-4)}</span>)}
          {toggle}
          {staff ? <>
            <div className="staff"><span>{staff.username[0].toUpperCase()}</span>
              <div><strong>{staff.username}</strong><small>{manageRegistrars ? "Phòng đào tạo" : "Giáo vụ"}</small></div></div>
            <button type="button" className="tool" aria-label="Đăng xuất" title="Đăng xuất" disabled={writing} onClick={onLogout}><LogOut/></button>
          </> : route !== "portal" && <button className="button secondary" onClick={() => onRouteChange("login")}><LogIn/>Đăng nhập</button>}
        </div>
      </header>}
      {walletError && <Feedback id="wallet-status" status={{ text: walletError, tone: "bad" }} />}
      {children}
    </main>
    {login && <footer className="access-footer">{network}</footer>}
  </div>;
}
