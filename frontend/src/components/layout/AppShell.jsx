import { useEffect, useState } from "react";
import { Archive, Blocks, BookOpenCheck, ChevronRight, FileCheck2, Files, GraduationCap,
  Landmark, LogIn, LogOut, Menu, Moon, NotebookPen, ScrollText, Signature, Sun,
  UserRoundCog, UsersRound, Wallet, X } from "lucide-react";
import { Feedback } from "../ui/Ui.jsx";
const tool = "inline-flex size-11 items-center justify-center rounded-[10px] text-muted hover:bg-soft hover:text-primary";
const actions = "ml-auto flex flex-wrap items-center justify-end gap-3 text-[.88rem] max-[651px]:gap-1.5";
const caption = "mt-[3px] block text-[.78rem] font-normal tracking-normal text-muted";

const groups = [
  ["Đào tạo", [
    ["login", "Đăng nhập cán bộ", LogIn],
    ["wallet", "Ví giảng viên", Wallet],
    ["issue", "Phát hành", NotebookPen],
    ["students", "Sinh viên", UsersRound],
    ["records", "Hồ sơ", Archive],
    ["approvals", "Đồng ký", Signature],
    ["registrars", "Giảng viên", UserRoundCog]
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
  account, isLive, connectingLive, walletError, walletMismatch, onChooseWallet, onConnectMetaMask, staff, onLogout, writing, children }) {
  const [theme, setTheme] = useState(getInitialTheme);
  const [open, setOpen] = useState(false);
  const login = route === "login";
  const visible = { login: !staff, wallet: staff?.pending, issue: showIssue, students: showIssue, records: isLive && showIssue,
    approvals: showIssue, registrars: manageRegistrars, portal: true, verify: true, batch: true,
    explorer: true, history: !isLive || showIssue };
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

  const network = <div className={`network flex items-center gap-[13px] text-[.82rem] ${login ? "" : "mt-auto border-t px-2.5 pt-5 max-[921px]:col-start-2 max-[921px]:row-start-1 max-[921px]:m-0 max-[921px]:border-0 max-[921px]:p-0 max-[651px]:mr-3 max-[651px]:[&>div]:sr-only"}`}>
    <span className={`size-[9px] rounded-full ${connected ? "bg-[#0ec594] shadow-[0_0_0_4px_#0ec59422]" : "bg-[#e49537]"}`} />
    <div><strong>{isLive ? "Sepolia Testnet" : "Ethereum cục bộ"}</strong>
      <small className={caption} role="status">{networkLabel}</small></div>
  </div>;
  const brand = <div className={`brand flex items-center gap-3 text-[1.1rem] leading-[1.3] font-bold tracking-[-.04em] max-[651px]:gap-[9px] max-[651px]:text-[1rem] ${login ? "" : "min-[921px]:px-2.5"}`}>
    <span className="grid size-11 place-items-center rounded-xl bg-[#125fce] text-white max-[651px]:size-[38px]"><BookOpenCheck className="size-[25px]"/></span>
    <div>Sổ bảng điểm<small className="mt-[3px] block text-[.83rem] font-normal tracking-normal text-muted">Blockchain</small></div></div>;
  const toggle = <button className={tool} type="button" aria-label={theme === "dark" ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}
    onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? <Sun/> : <Moon/>}</button>;

  return <div className={login ? "shell relative min-[821px]:[&_.brand]:text-white min-[821px]:[&_.network]:text-white min-[821px]:[&_.brand_small]:text-[#cde6ff] min-[821px]:[&_.network_small]:text-[#cde6ff] min-[821px]:[&_.brand_span]:bg-white min-[821px]:[&_.brand_span]:text-[#1256bf]" : "shell min-h-svh min-[921px]:grid min-[921px]:grid-cols-[222px_minmax(0,1fr)] min-[1151px]:grid-cols-[248px_minmax(0,1fr)]"} onKeyDown={e => { if (e.key === "Escape") setOpen(false); }}>
    <a className="fixed -top-[100px] left-2.5 z-10 bg-surface p-2.5 text-primary focus:top-2.5" href="#content">Đến nội dung chính</a>
    {login ? <header className="absolute inset-x-0 top-8 z-1 flex items-center justify-between px-[clamp(28px,4vw,80px)] max-[821px]:top-[18px] max-[821px]:px-5 max-[421px]:px-3.5">{brand}
      <div className={`${actions} max-[421px]:gap-0`}>
        <button className="access-button max-[821px]:text-[.85rem] max-[421px]:[&_svg]:hidden" onClick={() => onRouteChange("explorer")}><Blocks/>Giao dịch</button>
        {toggle}
      </div>
    </header> : <aside className="sticky top-0 flex h-svh flex-col gap-[30px] overflow-auto border-r bg-surface px-4 pt-[25px] pb-5 max-[1151px]:px-2.5 max-[921px]:relative max-[921px]:grid max-[921px]:h-auto max-[921px]:grid-cols-[1fr_auto_auto] max-[921px]:items-center max-[921px]:gap-[15px] max-[921px]:border-r-0 max-[921px]:border-b max-[921px]:px-(--gutter) max-[921px]:py-3 max-[651px]:gap-1">
      {brand}
      <button className={`${tool} col-start-3 row-start-1 bg-canvas min-[921px]:hidden`} aria-label="Menu chức năng" aria-controls="navigation" aria-expanded={open}
        onClick={() => setOpen(!open)}>{open ? <X/> : <Menu/>}</button>
      <nav className={`col-span-full gap-3 min-[921px]:grid min-[921px]:gap-[25px] ${open ? "grid min-[651px]:max-[921px]:grid-cols-3" : "hidden"}`} id="navigation" aria-label="Chức năng">
        {groups.map(([name,list]) => <section key={name}>
          <h2 className="mx-3.5 mb-[7px] text-[.78rem] font-medium text-muted">{name}</h2>
          {list.filter(([id]) => visible[id]).map(([id,label,Icon]) =>
            <button key={id} type="button" className="mt-[3px] flex min-h-11 w-full items-center gap-3 rounded-[10px] px-[13px] py-2.5 text-left font-medium text-ink hover:bg-soft hover:text-primary aria-[current=page]:bg-tint aria-[current=page]:font-semibold aria-[current=page]:text-primary max-[1151px]:text-[.89rem]" aria-current={route === id ? "page" : undefined}
              onClick={() => { setOpen(false); onRouteChange(id); }}>
              <Icon className={route === id ? "text-inherit" : "text-muted"}/>{label}
            </button>)}
        </section>)}
      </nav>
      {network}
    </aside>}
    <main className="min-w-0 outline-none" id="content" tabIndex={-1}>
      {!login && <header className="flex min-h-[76px] items-center justify-between gap-4 border-b bg-surface px-(--gutter) py-3 max-[921px]:min-h-[58px] max-[921px]:py-1.5">
        <div className="flex items-center gap-3 text-[.88rem] text-muted min-[921px]:max-[1151px]:hidden max-[651px]:hidden"><Landmark/>{group}<ChevronRight size={15}/><strong className="font-medium text-ink">{title}</strong></div>
        <div className={actions}>
          {isLive && staff && route !== "verify" && route !== "wallet" && (!account ?
            <button type="button" className="button secondary" disabled={writing || connectingLive}
              onClick={onConnectMetaMask}><Wallet/>{connectingLive ? "Đang kết nối…" : "Kết nối MetaMask"}</button> :
            <span title={account}>MetaMask {account.slice(0,6)}…{account.slice(-4)}</span>)}
          {toggle}
          {staff ? <>
            <div className="flex items-center gap-3 border-l pl-[18px] text-[.88rem] max-[651px]:gap-2 max-[651px]:pl-2.5"><span className="grid size-[38px] place-items-center rounded-full bg-tint font-bold text-primary max-[651px]:size-8">{staff.username[0].toUpperCase()}</span>
              <div><strong className="block max-w-[18ch] truncate text-[.89rem] max-[651px]:max-w-[13ch]">{staff.username}</strong><small className={caption}>{manageRegistrars ? "Phòng đào tạo" : "Giảng viên"}</small></div></div>
            <button type="button" className={tool} aria-label="Đăng xuất" title="Đăng xuất" disabled={writing} onClick={onLogout}><LogOut/></button>
          </> : route !== "portal" && <button className="button secondary" onClick={() => onRouteChange("login")}><LogIn/>Đăng nhập</button>}
        </div>
      </header>}
      {walletMismatch && route !== "verify" && <Feedback className="mx-(--gutter) my-3 flex flex-wrap items-center justify-between gap-3"
        id="wallet-mismatch" status={{ tone: "bad", text: <>
          <span className="min-w-0">Để ký giao dịch, hãy chọn ví đã liên kết <code>{staff.wallet}</code>.</span>
          <button type="button" className="button secondary compact" disabled={writing || connectingLive} onClick={onChooseWallet}>
            <Wallet/>{connectingLive ? "Đang chọn tài khoản…" : "Chọn tài khoản khác"}
          </button>
        </> }} />}
      {walletError && <Feedback className="mx-(--gutter) my-3" id="wallet-status" status={{ text: walletError, tone: "bad" }} />}
      {children}
    </main>
    {login && <footer className="absolute inset-x-0 bottom-7 z-1 w-fit px-[clamp(28px,4vw,80px)] max-[821px]:bottom-5 max-[821px]:mx-auto max-[821px]:px-0">{network}</footer>}
  </div>;
}
