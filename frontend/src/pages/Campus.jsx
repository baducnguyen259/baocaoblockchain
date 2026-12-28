import { Blocks, CheckCircle2, ChevronRight, Download, FileUp, GraduationCap, KeyRound, Search, ShieldCheck, UserPlus, UsersRound } from "lucide-react";
import { useEffect, useState } from "react";
import { formatEther } from "ethers";
import { gpa, gradePointDetails } from "#shared/gpa.js";
import { gradeSummary } from "#shared/transcript.js";
import { compareAcademicTerms } from "#shared/academicTerms.js";
import { officeRequest } from "../services/office.js";
import { pdfFingerprint, verifyDocumentContent } from "../services/verification.js";
import { downloadTranscript, shortHex } from "../utils/format.js";
import { TranscriptShare } from "../components/ui/TranscriptShare.jsx";
import { studentFields } from "./issue/studentFields.js";
import { CredentialFields } from "./auth/CredentialFields.jsx";

const api = (path,data) => officeRequest("campus/" + path,data);
const labels = { students:"Quản lý sinh viên", portal:"Cổng sinh viên", batch:"Xác minh lô & PDF",
  approvals:"Đồng ký phát hành", explorer:"Giao dịch blockchain" };
const fields = [...studentFields, {name:"className",label:"Lớp"}, {name:"faculty",label:"Khoa"},
  {name:"cohort",label:"Khóa học"}, {name:"username",label:"Tên đăng nhập sinh viên"}, {name:"password",label:"Mật khẩu mới"}];

function Courses({ file }) {
  return <table><thead><tr><th>Mã môn</th><th>Học phần</th><th>TC</th><th>Điểm</th></tr></thead>
    <tbody>{file.transcript.courses.map(c => <tr key={c.code}><td>{c.code}</td><td>{c.title}</td>
      <td>{c.credits}</td><td>{c.scoreHundredths === null ? "—" : c.scoreHundredths/100}</td></tr>)}</tbody></table>;
}

function Changes({ before, after }) {
  const a = before.transcript, b = after.transcript;
  const changes = [];
  function compare(old, next, prefix) {
    for (const k of new Set([...Object.keys(old),...Object.keys(next)])) {
      if (k === "courses" || old[k] === next[k]) continue;
      const label = fields.find(f => f.name === k)?.label || ({ term:"Học kỳ",scoreHundredths:"Điểm",title:"Tên môn",credits:"Tín chỉ" })[k] || k;
      const show = v => v == null ? "—" : k === "scoreHundredths" ? v/100 : v;
      changes.push(prefix + label + " · " + show(old[k]) + " → " + show(next[k]));
    }
  }
  compare(a,b,"");
  for (const code of new Set([...a.courses,...b.courses].map(c => c.code))) {
    compare(a.courses.find(c => c.code === code) || {}, b.courses.find(c => c.code === code) || {}, code + " · ");
  }
  return <ul>{changes.map(c => <li key={c}>{c}</li>)}</ul>;
}

function Results({ person, chain, onPrint }) {
  const [rows,setRows] = useState([]);
  const [error,setError] = useState("");
  useEffect(() => {
    let current = true;
    setRows([]);
    setError("");
    Promise.all(person.files.map(async item => {
      const file = verifyDocumentContent(item.file,chain);
      const record = await chain.lookup(file.fingerprint);
      if (!record) throw Error("Không tìm thấy hồ sơ trên sổ.");
      return { ...item,record };
    })).then(list => {
      if (current) setRows(list.sort((a,b) => compareAcademicTerms(a.file.transcript.term,b.file.transcript.term)));
    }).catch(e => { if (current) setError(e.message); });
    return () => { current = false; };
  },[person,chain]);
  const active = rows.filter(row => !row.record.revokedAt);
  const courses = active.flatMap(row => row.file.transcript.courses);
  const { average } = gradeSummary(courses);
  const { value,rank } = gradePointDetails(courses);
  return <section className="card student-results clear-both">
    <div className="flex flex-wrap items-center gap-3.5 [&_p]:text-[.9rem] min-[651px]:[&_.button]:ml-auto">
      <GraduationCap className="size-12 rounded-[14px] bg-tint p-[9px] text-primary"/>
      <div><h2>{person.studentName} · {person.studentId}</h2>
        <p>{[person.institution,person.program,person.faculty,person.className,person.cohort].filter(Boolean).join(" · ")}</p></div>
      {active.length > 0 && <button className="button secondary" onClick={() => onPrint(active).catch(e => setError(e.message))}>In các kỳ còn hiệu lực</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {!person.files.length && <p>Chưa có bảng điểm đã xác nhận.</p>}
    {active.length > 0 && <>
      <dl className="cumulative">
        <div><dt>Trung bình hệ 10</dt><dd>{average?.toFixed(2) ?? "—"}</dd></div>
        <div><dt>GPA tích lũy hệ 4</dt><dd>{value?.toFixed(2) ?? "—"}</dd></div>
        <div><dt>Xếp loại tham khảo</dt><dd>{rank}</dd></div>
      </dl>
      <details className="border-0 bg-transparent p-0 text-[.9rem] [&_summary]:m-0"><summary>Cách tính GPA</summary>
        <p>Tính theo tín chỉ của mọi lần học có điểm còn hiệu lực. A ≥ 8,5 · B ≥ 7 · C ≥ 5,5 · D ≥ 4 · F dưới 4 tương ứng 4–0.</p>
      </details>
    </>}
    {rows.length > 0 && <h3>Bảng điểm từng kỳ</h3>}
    {rows.map(({file,record}) => <details key={file.fingerprint}>
      <summary>{file.transcript.term} · {record.replacement ? "Đã đính chính" : record.revokedAt ? "Đã thu hồi" : gpa(file.transcript.courses)}</summary>
      <Courses file={file}/>
      <p className="my-[18px] text-[.9rem]">Mã xác thực · <code>{file.fingerprint}</code></p>
      <button className="button secondary" onClick={() => downloadTranscript(file)}>Tải JSON</button>
      {!record.revokedAt && <TranscriptShare file={file}/>}
    </details>)}
    <h3>Lịch sử chỉnh sửa</h3>
    {!rows.some(row => row.record.replacement) && <small>Chưa có bản thay thế.</small>}
    {rows.filter(row => row.record.replacement).map(({file,record}) => {
      const next = rows.find(r => r.file.fingerprint === record.replacement);
      const edit = next?.edit?.previous === file.fingerprint ? next.edit : null;
      return <article key={file.fingerprint}>
        <strong>{file.transcript.term} · {new Date(record.revokedAt*1000).toLocaleString("vi-VN")}</strong>
        <p>{edit?.operator || record.issuer} · {edit?.reason || "Chưa có lý do trong kho hồ sơ"}</p>
        <small>{shortHex(file.fingerprint)} → {shortHex(record.replacement)}</small>
        {next && <Changes before={file} after={next.file}/>}
      </article>;
    })}
  </section>;
}

function Students(props) {
  const { run, portal, manageStudents } = props;
  const [people,setPeople] = useState([]);
  const [person,setPerson] = useState(null);
  const [query,setQuery] = useState("");
  const [ready,setReady] = useState(false);
  async function refresh() {
    if (portal) setPerson(await api("me"));
    else setPeople(await api("students"));
    setReady(true);
  }
  useEffect(() => { run(refresh); },[]);
  function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    run(async () => {
      await api(portal ? "login" : "profile",data);
      setPerson(null);
      await refresh();
      return portal ? "" : "Đã lưu hồ sơ sinh viên.";
    });
  }
  if (!ready) return null;
  if (portal) return person ? <>
    <button className="button secondary student-exit mt-3 min-[651px]:float-right min-[651px]:mt-0" onClick={() => run(async () => { await api("logout",{}); setPerson(null); })}>Đăng xuất sinh viên</button>
    <Results {...props} person={person}/>
  </> : <form className="card mx-auto my-[6vh] max-w-[460px] p-[clamp(20px,3vw,36px)]" onSubmit={submit}>
    <GraduationCap className="size-12 rounded-[14px] bg-tint p-[9px] text-primary"/><h2>Đăng nhập xem điểm</h2><p>Dùng tài khoản do phòng đào tạo cấp.</p>
    <CredentialFields/>
    <button className="button primary">Đăng nhập sinh viên</button>
  </form>;
  const filtered = people.filter(p => fields.some(f => String(p[f.name] || "").toLowerCase().includes(query.trim().toLowerCase())));
  return <>
    <section className="card">
      <div className="flex flex-wrap items-center gap-3 [&_.primary]:w-auto max-[651px]:[&_.button]:flex-auto"><label className="relative flex! min-w-0 flex-[1_1_260px] items-center [&_svg]:absolute [&_svg]:left-3.5 [&_svg]:text-muted [&_input]:pl-11"><Search/><input aria-label="Tìm sinh viên" placeholder="Tìm mã, tên, lớp, khoa, khóa" value={query} onChange={e => setQuery(e.target.value)}/></label>
        <button className="button secondary" onClick={() => run(async () => { await refresh(); setPerson(null); })} disabled={!!person}>Làm mới</button>
        {manageStudents && <button className="button primary" onClick={() => setPerson({})}><UserPlus/>Thêm sinh viên</button>}</div>
      {filtered.length ? <small>{filtered.length} sinh viên {manageStudents ? "trong sổ" : "cùng khoa"}</small> : !person && <div className="empty-state">
        <UsersRound/><strong>{people.length ? "Không tìm thấy sinh viên" : "Chưa có hồ sơ sinh viên"}</strong>
        <p>{people.length ? "Thử tìm bằng mã sinh viên hoặc tên khác." : manageStudents ? "Thêm sinh viên hoặc phát hành bảng điểm để tạo hồ sơ đầu tiên." : "Hãy liên hệ Phòng đào tạo để kiểm tra khoa được phân công."}</p>
      </div>}
      {filtered.map(p => <button className="grid grid-cols-[1fr_1fr_1fr_auto] items-center gap-2.5 rounded-xl border bg-soft p-4 text-left text-ink hover:border-primary [&_strong]:text-deep max-[651px]:grid-cols-[minmax(0,1fr)_auto] max-[651px]:[&_svg]:col-start-2 max-[651px]:[&_svg]:row-[1/4]" key={JSON.stringify([p.institution,p.studentId])} onClick={() => setPerson(p)}>
        <strong>{p.studentName} · {p.studentId}</strong><span>{[p.institution,p.className,p.faculty,p.cohort].filter(Boolean).join(" · ")}</span>
        <span>{p.files.length} bản{manageStudents && ` · ${p.username || "Chưa cấp tài khoản"}`}</span><ChevronRight/>
      </button>)}
    </section>
    {person && !manageStudents && <button className="button secondary w-fit" onClick={() => setPerson(null)}>Đóng hồ sơ</button>}
    {person && manageStudents && <form className="card" key={JSON.stringify([person.institution,person.studentId])} onSubmit={submit}>
      <h2>{person.studentId ? "Hồ sơ và tài khoản" : "Thêm sinh viên"}</h2>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-4 [&_label]:min-w-0">{fields.map(({name,label},i) => <label key={name}>{label}
        <input name={name} required={i<4} readOnly={!!person.studentId && i<2} type={name==="password" ? "password" : "text"}
          autoComplete={name==="password" ? "new-password" : "off"} defaultValue={person[name] || ""}/>
      </label>)}</div>
      <small>Để trống mật khẩu nếu giữ nguyên. Mật khẩu mới cần ít nhất 8 ký tự. Sửa hồ sơ không thay đổi bảng điểm đã cấp.</small>
      {person.username && <label><input className="justify-self-start" type="checkbox" name="disable"/> Khóa tài khoản sinh viên</label>}
      <div className="flex flex-wrap items-center gap-3 [&_.primary]:w-auto max-[651px]:[&_.button]:flex-auto"><button className="button primary">Lưu hồ sơ</button><button type="button" className="button secondary" onClick={() => setPerson(null)}>Đóng</button></div>
    </form>}
    {person?.files && <Results {...props} person={person}/>}
  </>;
}

function Approvals({ chain, account, admin, run, writing }) {
  const [dual,setDual] = useState(null);
  const [queue,setQueue] = useState([]);
  async function refresh() {
    const enabled = await chain.dual();
    setDual(enabled);
    const list = [];
    for (const item of await api("queue")) {
      item.files.forEach(file => verifyDocumentContent(file,chain));
      if (enabled && await chain.pending(item)) list.push(item);
      else if (await chain.lookup(item.id)) await api("finalize",{ id:item.id });
    }
    setQueue(list);
  }
  useEffect(() => { if (chain.supportsDual) run(refresh); },[]);
  if (!chain.supportsDual) return <p>Hợp đồng hiện tại chưa hỗ trợ đồng ký. Cần triển khai phiên bản mới.</p>;
  return <section className="card">
    <h2 className="flex items-center gap-2.5 [&_svg]:text-primary"><KeyRound/>{dual === null ? "Đang kiểm tra…" : dual ? "Yêu cầu hai ví" : "Đang dùng một ví"}</h2>
    <p>Khi bật, mỗi lần cấp hoặc đính chính cần một ví đề xuất và một ví khác có quyền phát hành xác nhận. Đổi chế độ sẽ hủy các đề xuất đang chờ.</p>
    <div className="flex flex-wrap items-center gap-3 [&_.primary]:w-auto max-[651px]:[&_.button]:flex-auto">
      {admin && dual !== null && <button className="button primary" disabled={writing} onClick={() => {
        if (confirm("Đổi chế độ và hủy các đề xuất đang chờ?")) run(async () => { await chain.policy(account,!dual); await refresh(); },true);
      }}>{dual ? "Tắt" : "Bật"} đồng ký</button>}
      <button className="button secondary" onClick={() => run(refresh)}>Làm mới</button>
    </div>
    <h3>Chờ chữ ký thứ hai · {queue.length}</h3>
    {dual && !queue.length && <div className="empty-state"><ShieldCheck/><strong>Không có đề xuất chờ ký</strong></div>}
    {queue.map(item => <article key={item.id}>
      <p>Ví đề xuất · {item.issuer}</p>
      {item.previous && <p>Thay thế {item.previous} · {item.reason}</p>}
      {item.files.map(file => <details key={file.fingerprint}><summary>{file.transcript.studentName} · {file.transcript.studentId} · {file.transcript.term}</summary>
        <p>{file.transcript.institution} · {file.transcript.program} · {file.fingerprint}</p>
        <Courses file={file}/><button className="button secondary" onClick={() => downloadTranscript(file)}>Tải bản đề xuất</button></details>)}
      <button disabled={writing || !account || account === item.issuer} className="button primary" onClick={() => run(async () => {
        await chain.approve(account,item);
        await api("finalize",{id:item.id});
        await refresh();
        return "Đã đồng ký và phát hành.";
      },true)}>{account === item.issuer ? "Chờ ví khác ký" : "Xác nhận phát hành"}</button>
    </article>)}
  </section>;
}

function Explorer({ chain,run }) {
  const [page,setPage] = useState(null);
  const [search,setSearch] = useState("");
  const load = end => run(async () => setPage(await chain.explorer(end)));
  useEffect(() => { load(); },[]);
  return <section className="card">
    <div className="flex flex-wrap items-center gap-3 [&_.primary]:w-auto max-[651px]:[&_.button]:flex-auto"><label className="relative flex! min-w-0 flex-[1_1_260px] items-center [&_svg]:absolute [&_svg]:left-3.5 [&_svg]:text-muted [&_input]:pl-11"><Search/><input type="search" aria-label="Tìm giao dịch" value={search} onChange={e => setSearch(e.target.value)} placeholder="Tìm ví, giao dịch, khối"/></label>
      <button className="button secondary" onClick={() => load()}>Mới nhất</button></div>
    {page && <><small>Khối {page.start} – {page.last} · {chain.config.address}</small>
      {page.rows.filter(r => JSON.stringify(r).toLowerCase().includes(search.toLowerCase())).map(r => <article className="px-5! py-3! max-[651px]:p-2.5! [&_dl_div]:my-2 [&_dl_div]:grid [&_dl_div]:items-baseline [&_dl_div]:gap-[3px] [&_dl_div]:text-[.92rem] min-[651px]:[&_dl_div]:grid-cols-[120px_minmax(0,1fr)] min-[651px]:[&_dl_div]:gap-2.5 [&_dt]:text-muted [&_dd]:m-0 [&_code]:font-mono [&_code]:text-[.93rem]" key={r.hash}>
        <div className="flex flex-wrap items-center gap-2.5 [&_svg]:text-primary [&_time]:text-[.85rem] [&_time]:text-muted min-[651px]:[&_time]:ml-auto"><Blocks/><strong>Khối #{r.block}</strong><time>{new Date(r.time*1000).toLocaleString("vi-VN")}</time></div>
        <dl>
          <div><dt>Sự kiện</dt><dd>{[...new Set(r.events)].join(", ")}</dd></div>
          <div><dt>Phí</dt><dd>{formatEther(r.fee)} ETH ({r.gas} gas)</dd></div>
          <div><dt>Ví gửi</dt><dd><code>{r.from}</code></dd></div>
          <div><dt>Mã giao dịch</dt><dd><code>{r.hash}</code></dd></div>
        </dl>
      </article>)}
      {page.start > chain.config.deploymentBlock && <button className="button secondary" onClick={() => load(page.start-1)}>Khối trước</button>}</>}
  </section>;
}

function Batch({ chain,run }) {
  const [results,setResults] = useState([]);
  const [busy,setBusy] = useState(false);
  async function verify(files) {
    setBusy(true);
    const list = [];
    setResults([]);
    for (const file of files) {
      let fp = "";
      try {
        if (file.size > 8*1024*1024) throw Error("Tệp vượt 8 MB");
        const pdf = /\.pdf$/i.test(file.name);
        const values = pdf ? [null] : [JSON.parse(await file.text())].flat();
        if (!values.length) throw Error("Tệp rỗng");
        for (const [i,value] of values.entries()) {
          const name = values.length > 1 ? file.name + " #" + (i+1) : file.name;
          fp = "";
          try {
            fp = pdf ? await pdfFingerprint(file) : verifyDocumentContent(value,chain).fingerprint;
            const r = await chain.lookup(fp);
            list.push([name,fp,!r ? "Chưa phát hành" : r.replacement ? "Đã thay thế" : r.revokedAt ? "Đã thu hồi" : "Hợp lệ"]);
          } catch (e) { list.push([name,fp,e.shortMessage || e.message]); }
        }
      } catch (e) { list.push([file.name,fp,e instanceof SyntaxError ? "JSON không hợp lệ" : e.shortMessage || e.message]); }
      setResults([...list]);
    }
    setBusy(false);
  }
  function csv() {
    const rows = [["Tệp","Mã xác thực","Kết quả"],...results];
    const text = rows.map(row => row.map(s => '"' + s.replace(/^[\s=+@-]/,"'$&").replaceAll('"','""') + '"').join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff",text],{type:"text/csv"}));
    a.download = "xac-minh.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href),1000);
  }
  return <section className="card">
    <h2>Đối chiếu nhiều sinh viên</h2>
    <p>Chọn các tệp JSON một hoặc nhiều kỳ hoặc PDF từ nút “Tải PDF có mã kiểm tra”. PDF lưu qua hộp thoại in chưa đăng ký mã băm.</p>
    <label className="upload-area">
      <FileUp className="upload-icon"/><span><strong>Chọn tệp bảng điểm</strong><small>JSON hoặc PDF, tối đa 8 MB mỗi tệp</small></span>
      <input type="file" aria-label="Chọn nhiều tệp JSON hoặc PDF" accept=".json,.pdf" multiple disabled={busy} onChange={e => run(() => verify([...e.target.files]))}/>
    </label>
    {(busy || results.length > 0) && <strong className="flex items-center gap-2.5 [&_svg]:text-primary"><CheckCircle2/>{busy ? "Đang kiểm tra…" : "Hợp lệ"} · {results.filter(r => r[2]==="Hợp lệ").length}/{results.length}</strong>}
    {results.map(([name,fp,result],i) => <article key={i}><strong>{name} · {result}</strong><p>{fp}</p></article>)}
    {!!results.length && <button disabled={busy} className="button secondary" onClick={csv}><Download/>Xuất CSV</button>}
  </section>;
}

export function Campus(props) {
  const {route, chain, setWriting} = props;
  const [status,setStatus] = useState("");
  async function run(action,write=false) {
    if (write) setWriting(true);
    setStatus("Đang xử lý…");
    try { setStatus(await action() || ""); }
    catch (e) { setStatus(e.shortMessage || e.message); }
    finally { if (write) setWriting(false); }
  }
  const Panel = { portal:Students,students:Students,batch:Batch,approvals:Approvals,explorer:Explorer }[route];
  return <section className="page campus wrap-anywhere" id={route}>
    <h1 className="min-[651px]:[.page:has(.student-exit)_&]:inline-block">{route === "students" && !props.manageStudents ? "Tra cứu sinh viên" : labels[route]}</h1>
    {status && <p className="rounded-[10px] bg-tint p-3" role="status">{status}</p>}
    {chain ? <Panel {...props} run={run} portal={route==="portal"}/> : <p>Đang chờ kết nối blockchain…</p>}
  </section>;
}
