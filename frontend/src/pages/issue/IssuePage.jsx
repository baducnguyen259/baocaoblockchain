import { BookOpen, CalendarDays, Contact, FileOutput, Plus, Printer, ShieldCheck, UserSearch } from "lucide-react";
import { cumulativeGpa4, gradedTerms, gradeLabel, gradePointDetails } from "#shared/gpa.js";
import { useRef, useState } from "react";
import { COURSE_DETAILS, createDocument, digestDocument, gradeSummary, MAX_COURSES, MAX_FILE_BYTES,
  parseDocument, transcriptFields } from "#shared/transcript.js";
import { academicTermKey, MAX_TERMS } from "#shared/academicTerms.js";
import { downloadTranscript, scoreFormat, verificationUrl } from "../../utils/format.js";
import { orderedFiles } from "#shared/transcriptSet.js";
import { Feedback, PageIntro } from "../../components/ui/Ui.jsx";
import { QrCode } from "../../components/ui/QrCode.jsx";
import { TranscriptShare } from "../../components/ui/TranscriptShare.jsx";
import { officeRequest } from "../../services/office.js";
import { issueDocument, issueDocuments, stageDocuments, studentKey } from "../../services/issuance.js";
import { CsvIssuance } from "./CsvIssuance.jsx";
import { copyVerificationLink, IssuedSet } from "./IssuedSet.jsx";
import { studentFields } from "./studentFields.js";
import { calculateScores, componentKeys } from "../../utils/courseScores.js";

const numericExtraFields = [
  { name: "totalCreditsEarned", label: "Tổng tín chỉ tích lũy (tùy chọn)", placeholder: "120", type: "number", min: 0, max: 9999, step: 1 }
];

const courseFields = [
  { name: "code", label: "Mã học phần", placeholder: "BC101", maxLength: 24 },
  { name: "title", label: "Tên học phần", placeholder: "Tên học phần", maxLength: 100 },
  { name: "credits", label: "Số tín chỉ", placeholder: "2–4, 8", type: "number", min: 2, max: 8, step: 1 },
  { name: "score", label: "Tổng kết / 10", placeholder: "—", type: "number", min: 0, max: 10, step: 0.01 }
];

// Tạo dòng nhập từ học phần có sẵn hoặc mặc định 2 tín chỉ cho môn mới.
function courseRow(id, course, focus = false) {
  return {
    id,
    focus,
    code: course?.code ?? "",
    title: course?.title ?? "",
    credits: String(course?.credits ?? 2),
    original: Boolean(course),
    score: course?.scoreHundredths == null ? "" : String(course.scoreHundredths / 100),
    ungraded: course?.scoreHundredths === null,
    details: Object.fromEntries(Object.keys(COURSE_DETAILS).filter((key) => course?.[key] !== undefined)
      .map((key) => [key, course[key]]))
  };
}

// Chuẩn hóa dữ liệu nhập và đổi điểm tổng kết sang số nguyên theo đơn vị 0,01 điểm.
function readCourses(rows) {
  return rows.map(({ code, title, credits, score, ungraded, details }) => ({
    code: code.trim(), title: title.trim(),
    credits: credits === "" ? NaN : Number(credits),
    scoreHundredths: score === "" ? (ungraded ? null : NaN) : Math.round(Number(score) * 100),
    ...details
  }));
}

// Quản lý việc nhập, phát hành và đính chính bảng điểm theo học kỳ.
export function IssuePage({ manageStudents, active, chain, connectionError, account, permission, writing, setWriting, onIssued, onPrintReady,
  correction, onCancelCorrection }) {
  const [reason, setReason] = useState("");
  const [profiles,setProfiles] = useState([]);
  const [student, setStudent] = useState({});
  const [terms, setTerms] = useState(() => [{ term: "", rows: [courseRow(0)] }]);
  const [termIndex, setTermIndex] = useState(0);
  const currentTerm = terms[termIndex];
  const { rows } = currentTerm;
  const [issuedTerms, setIssuedTerms] = useState([]);
  const [issuing, setIssuing] = useState(false);
  const [status, setStatus] = useState(null);
  const [issued, setIssued] = useState(null);
  const [original, setOriginal] = useState(null);
  const correctionDigest = correction?.fingerprint;
  const hasOriginal = Boolean(original && original.fingerprint === correctionDigest);
  const maySubmit = permission?.allowed && !writing &&
    (!correction || (hasOriginal && account === correction.issuer));
  const nextCourse = useRef(1);
  const pending = useRef(null);

  const previews = terms.map(({ rows }) => ({
    courses: readCourses(rows).filter(({ credits, scoreHundredths }) =>
      Number.isInteger(credits) && credits >= 1 && credits <= 30 &&
      (scoreHundredths === null || (Number.isFinite(scoreHundredths) && scoreHundredths >= 0 && scoreHundredths <= 1000))
    )
  }));
  const cumulative = cumulativeGpa4(previews);
  const validCourses = previews[termIndex].courses;
  const summary = gradeSummary(validCourses);
  const { value, rank } = gradePointDetails(validCourses);
  let feedback = status;
  if (connectionError && !status) feedback = { text: connectionError, tone: "bad" };
  else if (chain?.isLive && !account && !status) feedback = { text: "Kết nối MetaMask trên Sepolia để phát hành." };
  else if (permission?.failed) feedback = { text: "Không kiểm tra được quyền phát hành.", tone: "bad" };
  else if (permission && !permission.allowed && !status) feedback = { text: "Tài khoản này chỉ có quyền xác minh." };

  // Chỉ cập nhật các trường thay đổi của học kỳ đang chọn.
  function editTerm(changes) {
    setTerms((all) => all.map((term, index) => index === termIndex ? { ...term, ...changes } : term));
  }

  // Tách thông tin sinh viên và đưa dữ liệu học kỳ vào biểu mẫu.
  function loadTranscript({ courses, ...fields }) {
    const identity = {};
    for (const { name } of studentFields) {
      identity[name] = fields[name];
      delete fields[name];
    }
    setStudent(identity);
    setTerms([{ ...fields, rows: courses.map((course) => courseRow(nextCourse.current++, course)) }]);
    setTermIndex(0);
    setIssuedTerms([]);
  }

  // Thêm một dòng học phần vào kỳ hiện tại và chuyển con trỏ tới dòng mới.
  function addCourse() {
    const row = courseRow(nextCourse.current++, undefined, true);
    editTerm({ rows: [...rows, row] });
  }

  // Cập nhật học phần và tính lại điểm khi thay đổi số tín chỉ hoặc các cột điểm đầu vào.
  function updateCourse(id, name, value) {
    editTerm({ rows: rows.map(row => {
      if (row.id !== id) return row;
      if (name === "code" || name === "title" || name === "score") return { ...row, [name]: value };
      const credits = name === "credits" ? value : row.credits;
      const details = { ...row.details };
      if (name === "credits") delete details.regularAverage;
      else details[name] = value === "" ? undefined : Number(value);
      const keys = componentKeys(Number(credits));
      for (const key of ["regular1", "regular2", "regular3", "regular4"]) {
        if (!keys.includes(key)) delete details[key];
      }
      const { regularAverage, score } = calculateScores(Number(credits), details);
      return { ...row, credits, details: { ...details, regularAverage }, score, original: false, ungraded: false };
    }) });
  }

  // Thoát chế độ đính chính và xóa dữ liệu đã nạp từ bản gốc.
  function closeCorrection() {
    setReason("");
    if (hasOriginal) {
      setStudent({});
      setTerms([{ term: "", rows: [courseRow(nextCourse.current++)] }]);
      setTermIndex(0);
    }
    setOriginal(null);
    pending.current = null;
    setStatus(null);
    onCancelCorrection();
  }

  // Kiểm tra bảng điểm gốc có khớp với bản cần đính chính trước khi nạp vào biểu mẫu.
  async function loadOriginal(read) {
    setWriting(true);
    try {
      const file = parseDocument(await read());
      if (file.registryId !== chain.config.registryId || file.fingerprint !== correctionDigest ||
          digestDocument(file) !== correctionDigest) {
        throw new Error("Tệp JSON không khớp với bảng điểm cần đính chính.");
      }
      setOriginal(file);
      loadTranscript(file.transcript);
      setIssued(null);
      setStatus({ text: "Đã nạp bản gốc. Sửa thông tin cần đính chính rồi phát hành." });
    } catch (error) {
      setStatus({ text: error.message || "Không đọc được bản gốc.", tone: "bad" });
    } finally {
      setWriting(false);
    }
  }

  // Kiểm tra từng học kỳ và chuyển tới kỳ đầu tiên có lỗi để người dùng sửa.
  function readTranscripts() {
    const info = Object.fromEntries(studentFields.map(({ name }) => [name, (student[name] ?? "").trim()]));
    const seen = new Set();
    const transcripts = terms.map(({ rows, term, ...extra }, index) => {
      try {
        if (rows.some(row => !row.original && !componentKeys(Number(row.credits)).length)) {
          throw new Error("Số tín chỉ phải là 2, 3, 4 hoặc 8.");
        }
        for (const key of Object.keys(extra)) {
          if (extra[key] === "") delete extra[key];
        }
        const transcript = transcriptFields({ ...info, ...extra, term: term.trim(), courses: readCourses(rows) });
        const key = academicTermKey(transcript.term);
        if (seen.has(key)) throw new Error("Tên học kỳ bị trùng. Hãy kiểm tra tên kỳ và năm học.");
        seen.add(key);
        return transcript;
      } catch (error) {
        setTermIndex(index);
        throw new Error(`${term.trim() || `Học kỳ thứ ${index + 1}`} · ${error.message}`);
      }
    });
    return gradedTerms(transcripts);
  }

  // Xử lý yêu cầu in nháp hoặc phát hành từ biểu mẫu nhập điểm.
  async function issue(event) {
    event.preventDefault();
    if (event.nativeEvent.submitter?.name === "printDraft") {
      try {
        await onPrintReady(readTranscripts().map((transcript) => ({ file: { transcript }, draft: true })));
        setStatus(null);
      } catch (error) {
        setStatus({ text: error.message, tone: "bad" });
      }
      return;
    }
    if (!maySubmit) return;
    let file;
    try {
      const transcripts = readTranscripts();
      if (transcripts.length > 1) {
        const key = JSON.stringify([chain.config.registryId, account, transcripts]);
        const files = pending.current?.key === key ? pending.current.files :
          transcripts.map((transcript) => createDocument(transcript, chain.config.registryId));
        pending.current = { key, files };
        setIssuing(true);
        try {
          await issueBatch(files, setStatus, () => {
            setIssued(null);
            setIssuedTerms(files);
            pending.current = null;
          }, true);
        } finally {
          setIssuing(false);
        }
        return;
      }
      const draft = createDocument(transcripts[0], chain.config.registryId);
      const previous = pending.current;
      const sameDraft = previous?.account === account && previous.correctionDigest === correctionDigest &&
        JSON.stringify(previous.file.transcript) === JSON.stringify(draft.transcript);
      if (correction && JSON.stringify(original.transcript) === JSON.stringify(draft.transcript)) {
        throw new Error("Hãy sửa nội dung bảng điểm trước khi cấp bản đính chính.");
      }
      file = sameDraft ? previous.file : draft;
      pending.current = { account, file, correctionDigest };
    } catch (error) {
      setStatus({ text: error.message, tone: "bad" });
      return;
    }
    setIssuing(true);
    setWriting(true);
    setStatus({ text: chain.isLive ? "Đang lưu hồ sơ vào kho phòng đào tạo…" : "Đang gửi giao dịch…" });
    let staged = !chain.isLive;
    try {
      await prepare([file],correctionDigest);
      staged = true;
      if (chain.isLive) setStatus({ text: "Đã lưu hồ sơ. Đang chuẩn bị giao dịch…" });
      const { record, saved } = await issueDocument(chain, account, file, correctionDigest,
        () => setStatus({ text: "Đang chờ blockchain xác nhận…" }),
        () => setStatus({ text: "Xác nhận thu hồi bản cũ trên MetaMask. Sau khi thu hồi thành công, ký lần hai để cấp bản mới." }));
      setIssued({ file, record });
      setIssuedTerms([]);
      pending.current = null;
      if (correction) closeCorrection();
      setStatus(saved === false
        ? { text: chain.isLive ? "Đã phát hành. Vào Hồ sơ để đối soát với blockchain hoặc tải JSON tại đây."
          : "Đã phát hành. Kho demo chưa lưu được chi tiết, hãy tải JSON để xác minh điểm." }
        : { text: correction ? "Đã cấp bản đính chính và đánh dấu bản cũ là đã thay thế."
          : "Đã xác nhận trên blockchain. Bạn có thể tải tệp hoặc in PDF để gửi cho sinh viên.", tone: "good" });
      onIssued();
    } catch (error) {
      if (staged && correctionDigest && chain.twoStepCorrection) {
        setStatus({ text: "Bản mới đang chờ. Vào Hồ sơ → Tiếp tục đính chính để kiểm tra và thực hiện bước còn thiếu. " +
          (error.code === "ACTION_REJECTED" ? "Bạn đã từ chối ký." : error.message), tone:"bad" });
        return;
      }
      setStatus({ text: !staged || error.status || error.message.includes("lý do") ? error.message : error.code === "ACTION_REJECTED" ? "Đã từ chối giao dịch. Vào Hồ sơ để hủy bản chờ trước khi nhập lại."
        : "Chưa xác nhận được phát hành. Vào Hồ sơ để đối soát trước khi thử lại.", tone: "bad" });
    } finally {
      setIssuing(false);
      setWriting(false);
    }
  }

  // Chuẩn bị tài liệu trước khi phát hành và yêu cầu lý do nếu đang đính chính.
  async function prepare(files, previous) {
    if (previous && !reason.trim()) throw new Error("Hãy nhập lý do đính chính.");
    await stageDocuments(chain,files,previous,reason.trim());
    if (!chain.isLive) await officeRequest("campus/prepare",{ files, previous, reason:previous ? reason : "" });
  }

  // Kiểm tra các kỳ theo từng sinh viên, phát hành cả lô và mở bản in nếu được yêu cầu.
  async function issueBatch(files, report, onSuccess, printAfterIssue = false) {
    if (!chain || writing || !permission?.allowed || !files.length) return;
    const groups = Map.groupBy(files, studentKey);
    try {
      for (const group of groups.values()) orderedFiles(group);
    } catch (error) {
      report({ text: error.message, tone: "bad" });
      return;
    }
    setWriting(true);
    report({ text: chain.isLive ? "Đang lưu hồ sơ vào kho phòng đào tạo…"
      : `Đang phát hành ${files.length} bảng điểm trong 1 giao dịch…` });
    let staged = !chain.isLive;
    try {
      await prepare(files,null);
      staged = true;
      if (chain.isLive) report({ text: "Đã lưu hồ sơ. Đang chuẩn bị giao dịch…" });
      const saved = await issueDocuments(chain, account, files, () =>
        report({ text: "Đang chờ blockchain xác nhận giao dịch hàng loạt…" }));
      onSuccess();
      report(saved === false
        ? { text: chain.isLive ? `Đã phát hành ${files.length} bảng điểm. Vào Hồ sơ để đối soát với blockchain.`
          : `Đã phát hành ${files.length} bảng điểm. Nếu link thiếu chi tiết, hãy dùng tệp JSON tương ứng.` }
        : { text: groups.size === 1 && files.length > 1
          ? `Đã phát hành ${files.length} học kỳ trong một giao dịch. Bạn có thể in PDF bên dưới.`
          : `Đã phát hành thành công ${files.length} bảng điểm!`, tone: "good" });
      onIssued();
      if (printAfterIssue && groups.size === 1 && files.length > 1) await printIssued(files, report);
    } catch (error) {
      report({ text: staged && chain.isLive ? (error.code === "ACTION_REJECTED"
        ? "Đã từ chối ký. Vào Hồ sơ để hủy các bản chờ trước khi nhập lại."
        : "Chưa xác nhận được cả lô. Vào Hồ sơ để đối soát toàn bộ trước khi thử lại.")
        : error.message, tone: "bad" });
    } finally {
      setWriting(false);
    }
  }

  // Tra cứu bản ghi trên blockchain cho từng kỳ trước khi tạo bản in đã phát hành.
  async function printIssued(files, report) {
    try {
      const results = await Promise.all(files.map(async (file) => {
        const record = await chain.lookup(file.fingerprint);
        if (!record) throw new Error(`Chưa tìm thấy bản phát hành cho ${file.transcript.term}.`);
        return { file, record };
      }));
      await onPrintReady(results);
    } catch (error) {
      report({ text: `Đã phát hành. Hãy in lại PDF. ${error.message}`, tone: "bad" });
    }
  }

  return (
    <section id="issue" className="page" aria-labelledby="issue-title" hidden={!active}>
      <PageIntro id="issue-title" title="Phát hành bảng điểm"
        description="Nhập kết quả học tập, ghi mã xác thực lên blockchain và tải tệp để gửi cho sinh viên." />
      {correction && (
        <section className="card" aria-label="Bảng điểm gốc">
          <h2>Cấp bản đính chính</h2>
          {chain?.twoStepCorrection && <p>Sepolia cần hai lần ký trên MetaMask. Lần đầu thu hồi bản cũ, lần sau cấp bản mới.
            Khi bản cũ đã bị thu hồi, sinh viên phải chờ bản mới được cấp. Nếu gián đoạn, vào Hồ sơ để tiếp tục.</p>}
          <label>Lý do đính chính<input maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>
          <p className="font-mono wrap-anywhere">{correctionDigest}</p>
          <div className="batch-controls">
            {chain?.readDocument && <button type="button" className="button secondary" disabled={writing}
              onClick={() => loadOriginal(() => chain.readDocument(correctionDigest))}>Nạp bản gốc từ demo</button>}
            {chain?.isLive && <button type="button" className="button secondary" disabled={writing}
              onClick={() => loadOriginal(() => officeRequest(`documents/${correctionDigest}`))}>Nạp bản gốc từ kho hồ sơ</button>}
            <label className="button secondary batch-upload">
              Chọn JSON bản gốc
              <input type="file" accept=".json,application/json" className="sr-only max-[621px]:not-sr-only max-[621px]:mb-[3px] max-[621px]:block max-[621px]:text-[.83rem] max-[621px]:text-muted" disabled={writing}
                onChange={(event) => {
                  const file = event.target.files[0];
                  event.target.value = "";
                  if (file) loadOriginal(async () => {
                    if (file.size > MAX_FILE_BYTES) throw new Error("Hãy chọn tệp JSON tối đa 256 KB.");
                    return JSON.parse(await file.text());
                  });
                }} />
            </label>
            <button type="button" className="button plain" disabled={writing} onClick={closeCorrection}>Hủy đính chính</button>
          </div>
        </section>
      )}

      <form onSubmit={issue}>
        <div className="grid grid-cols-1 items-start gap-5 min-[1001px]:grid-cols-[minmax(0,1fr)_minmax(274px,30%)]">
          <div className="form-stack">
            <section className="card" aria-labelledby="student-title">
              <div className="card-header split"><h2 id="student-title"><Contact/>Thông tin sinh viên</h2>
                {!correction && <button type="button" className="button secondary compact" disabled={writing}
                  onClick={async () => {
                    try {
                      const list = await officeRequest("campus/students");
                      setProfiles(list.map(({files,...profile}) => profile));
                      setStatus(list.length ? null : { text:manageStudents ? "Chưa có hồ sơ. Thêm tại mục Sinh viên." : "Chưa có sinh viên cùng khoa. Hãy liên hệ Phòng đào tạo." });
                    } catch (error) { setStatus({ text:error.message,tone:"bad" }); }
                  }}><UserSearch/>Tra hồ sơ</button>}
              </div>
              {!manageStudents && !correction && <p className="mb-4 text-muted">Chọn Tra hồ sơ để nhập điểm cho sinh viên cùng khoa.</p>}
              {!correction && profiles.length > 0 && <label className="mb-4 grid gap-2">Chọn sinh viên
                <select className="min-w-0 max-w-full truncate" disabled={writing} value="" onChange={e => setStudent(profiles[Number(e.target.value)])}>
                  <option value="" disabled>Chọn hồ sơ để điền thông tin</option>
                  {profiles.map((p,i) => <option key={i} value={i}>{p.studentId} · {p.studentName} · {p.institution}</option>)}
                </select>
              </label>}
              <div className="field-grid">
                {studentFields.map(({ name, label, ...input }) => (
                  <label key={name}>
                    {label}
                    <input name={name} {...input} required readOnly={!manageStudents || issuing || (hasOriginal && name === "studentId")} value={student[name] ?? ""}
                      onChange={(event) => {
                        const { value } = event.target;
                        setStudent((current) => ({ ...current, [name]: value }));
                      }} />
                  </label>
                ))}
              </div>
            </section>
            <section className="card" aria-labelledby="extra-title">
              <div className="card-header split">
                <h2 id="extra-title"><CalendarDays/>Học kỳ</h2>
                {!correction && <button type="button" className="button secondary compact"
                  disabled={issuing || terms.length >= MAX_TERMS} onClick={() => {
                    setTerms([...terms, { term: "", rows: [courseRow(nextCourse.current++)] }]);
                    setTermIndex(terms.length);
                  }}><Plus/>Thêm học kỳ</button>}
              </div>
              <div className="field-grid">
                {terms.length > 1 && <label>Học kỳ đang nhập
                  <select value={termIndex} disabled={issuing} onChange={(event) => setTermIndex(Number(event.target.value))}>
                    {terms.map(({ term }, index) => <option key={index} value={index}>{index + 1} · {term || "Chưa đặt tên"}</option>)}
                  </select>
                </label>}
                <label className={terms.length === 1 ? "span-two" : undefined}>Tên học kỳ và năm học
                  <input name="term" value={currentTerm.term} maxLength={60} required readOnly={issuing}
                    placeholder="Học kỳ 1 · 2025–2026" onChange={(event) => editTerm({ term: event.target.value })} />
                </label>
                {terms.length > 1 && <button type="button" className="button plain" disabled={issuing}
                  onClick={() => {
                    setTerms(terms.filter((_, index) => index !== termIndex));
                    setTermIndex(Math.min(termIndex, terms.length - 2));
                  }}>Xóa học kỳ đang nhập</button>}
                <label>GPA tích lũy (hệ 4)
                  <input readOnly value={cumulative === null ? "—" : cumulative.toFixed(2) + " / 4"} />
                </label>
                {numericExtraFields.map(({ name, label, ...input }) => (
                  <label key={name}>
                    {label}
                    <input name={name} {...input} readOnly={issuing} value={currentTerm[name] ?? ""}
                      onChange={(event) => editTerm({ [name]: event.target.value })} />
                  </label>
                ))}
                <label className="span-two">
                  Trạng thái tốt nghiệp (tùy chọn)
                  <select name="graduationStatus" disabled={issuing} value={currentTerm.graduationStatus ?? ""}
                    onChange={(event) => editTerm({ graduationStatus: event.target.value })}>
                    <option value="">Chưa chọn</option>
                    <option value="Đang học">Đang học</option>
                    <option value="Đủ điều kiện tốt nghiệp">Đủ điều kiện tốt nghiệp</option>
                    <option value="Đã tốt nghiệp">Đã tốt nghiệp</option>
                  </select>
                </label>
              </div>
            </section>
            <section className="card" aria-labelledby="courses-title">
              <div className="card-header split">
                <h2 id="courses-title"><BookOpen/>Học phần</h2>
                <button type="button" className="button secondary compact" onClick={addCourse}
                  disabled={issuing || rows.length >= MAX_COURSES}><Plus/>Thêm học phần</button>
              </div>
              <div className="course-grid mb-[7px] text-[.84rem] font-semibold text-muted max-[621px]:hidden" aria-hidden="true">
                <span>Mã học phần</span><span>Tên học phần</span><span>Tín chỉ</span><span>Tổng kết</span><span />
              </div>
              <div className="grid gap-y-2">
                {rows.map((row) => (
                  <div className="course-grid [&_input]:font-normal max-[621px]:grid-cols-[minmax(0,.82fr)_minmax(0,1fr)_44px] max-[621px]:gap-y-[7px] max-[621px]:border-b max-[621px]:pb-[9px] max-[621px]:[&>label:nth-child(2)]:col-[2/4]" key={row.id}>
                    {courseFields.map(({ name, label, ...input }) => (
                      <label key={name}>
                        <span className="sr-only max-[621px]:not-sr-only max-[621px]:mb-[3px] max-[621px]:block max-[621px]:text-[.83rem] max-[621px]:text-muted">{label}</span>
                        <input name={name} {...input} required={name !== "score" || !row.ungraded} value={row[name]}
                          readOnly={issuing || (name === "score" && !(row.original && !componentKeys(Number(row.credits)).length))}
                          {...(name === "credits" && row.original ? { min: 1, max: 30 } : {})}
                          autoFocus={row.focus && name === "code"}
                          onChange={(event) => updateCourse(row.id, name, event.target.value)} />
                      </label>
                    ))}
                    <button type="button" className="button icon max-[621px]:self-end" aria-label="Xóa học phần" title="Xóa học phần"
                      disabled={issuing || rows.length === 1}
                      onClick={() => editTerm({ rows: rows.filter(({ id }) => id !== row.id) })}>×</button>
                    {componentKeys(Number(row.credits)).length > 0 && (
                      <div className="col-span-full my-2 grid gap-2 rounded-lg bg-soft p-3 text-sm">
                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          {[...componentKeys(Number(row.credits)), "finalExam"].map((key, index) => (
                            <label key={key}>{key === "finalExam" ? "Cuối kỳ" : key === "regularAverage" ? "Điểm TB" : `Thành phần ${index + 1}`}
                              <input type="number" name={key} min="0" max="10" step="0.01" placeholder="0–10"
                                required={!row.original} readOnly={issuing} value={row.details[key] ?? ""}
                                onChange={event => updateCourse(row.id, key, event.target.value)} />
                            </label>
                          ))}
                        </div>
                        {row.score !== "" && <strong>{gradeLabel(Math.round(Number(row.score) * 100))}</strong>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </div>

          <aside className="form-stack min-[1001px]:sticky min-[1001px]:top-[18px] has-[#issued-actions]:static! min-[621px]:max-[1001px]:grid-cols-[minmax(0,1fr)_minmax(0,.7fr)] min-[621px]:max-[1001px]:items-start">
            <section className="card p-(--pad) [--pad:22px] max-[1051px]:[--pad:17px]" aria-labelledby="overview-title">
              <div className="-mx-(--pad) -mt-(--pad) rounded-t-[15px] bg-[linear-gradient(112deg,#104db5,#1072e2)] p-(--pad) text-white">
                <h2 id="overview-title">Tổng kết học kỳ</h2>
                <dl className="mt-5 grid grid-cols-2 text-[.9rem] text-[#e8f5ff] [&_dd]:m-0 [&_dd]:mt-1.5 [&_strong]:text-[1.75rem] [&_strong]:tracking-tight [&_strong]:text-white">
                  <div><dt>Trung bình</dt><dd><strong id="summary-grade">{summary.average === null ? "—" : scoreFormat.format(summary.average)}</strong> / 10</dd></div>
                  <div className="border-l border-[#ffffff60] pl-[18px]"><dt>GPA dự tính</dt><dd><strong>{value === null ? "—" : scoreFormat.format(value)}</strong> / 4</dd></div>
                </dl>
              </div>
              <dl className="mt-3 mb-[17px] grid [&>div]:flex [&>div]:items-center [&>div]:justify-between [&>div]:gap-2.5 [&>div]:border-b [&>div]:py-[11px] [&>div:last-child]:border-b-0 [&_dt]:text-[.91rem] [&_dt]:text-muted [&_dd]:m-0 [&_dd]:text-right [&_dd]:font-semibold [&_dd]:tabular-nums">
                <div><dt>Học phần</dt><dd>{rows.length}</dd></div>
                <div><dt>Tín chỉ</dt><dd>{summary.credits}</dd></div>
                <div><dt>Xếp loại dự tính</dt><dd>{rank}</dd></div>
              </dl>
              <button className="button primary" type="submit" disabled={!maySubmit}><FileOutput/>
                {issuing ? "Đang phát hành…" : correction ? "Phát hành bản đính chính" :
                  terms.length > 1 ? `Phát hành và in PDF ${terms.length} học kỳ` : "Phát hành bảng điểm"}
              </button>
              {!correction && <button className="button secondary mt-2 w-full" type="submit" name="printDraft" disabled={writing}>
                <Printer/>In bản nháp ({terms.length} kỳ)
              </button>}
              <Feedback className="mt-[11px]" id="issue-status" status={feedback} />
              {issuedTerms.length > 0 && !correction && <div id="issued-actions" className="mt-3 grid gap-2 [&>button]:w-full">
                <IssuedSet files={issuedTerms} origin={chain.config.verificationOrigin}
                  onPrint={() => printIssued(issuedTerms, setStatus)} />
              </div>}
              {issued && (
                <div id="issued-actions" className="mt-3 grid gap-2 [&>button]:w-full">
                  <div className="issued-qr">
                    <QrCode value={verificationUrl(issued.file)} size={112} />
                    <small>Quét mã để xác minh</small>
                  </div>
                  <button type="button" className="button secondary" onClick={() => downloadTranscript(issued.file)}>
                    Tải bảng điểm JSON
                  </button>
                  <button type="button" className="button secondary" onClick={() => onPrintReady(issued)
                    .catch((error) => setStatus({ text: error.message, tone: "bad" }))}>
                    In / Lưu PDF
                  </button>
                  <button type="button" className="button plain"
                    onClick={() => copyVerificationLink(verificationUrl(issued.file), setStatus)}>
                    Sao chép link xác minh
                  </button>
                  {chain && <TranscriptShare key={issued.file.fingerprint} file={issued.file} />}
                </div>
              )}
            </section>
            <div className="flex gap-[9px] rounded-[9px] bg-tint p-[15px] text-deep [&_svg]:mt-px [&_p]:text-[.9rem] [&_p]:leading-[1.45]">
              <ShieldCheck/>
              <p>Blockchain lưu mã xác thực, địa chỉ phát hành và trạng thái. {chain?.isLive
                ? "Hồ sơ chi tiết được lưu trong kho phòng đào tạo." : "Họ tên và điểm nằm trong tệp JSON của sinh viên."}</p>
            </div>
          </aside>
        </div>
      </form>
      <CsvIssuance chain={chain} writing={writing} permission={permission} correction={correction}
        issueBatch={issueBatch} />
    </section>
  );
}
