import { courseGrade, cumulativeGpa4, gpa, gradedTerms, gradeLabel } from "#shared/gpa.js";
import { COURSE_DETAILS, gradeSummary, TERM_DETAILS } from "#shared/transcript.js";
import { dateFormat, formatCourseScore, scoreFormat } from "../../utils/format.js";
import "./print.css";

function CumulativeGpa({ terms }) {
  const active = terms.filter(({ record }) => !record?.revokedAt).map(({ file }) => file.transcript);
  const value = terms.length === 1 && active.length ? gradedTerms(active)[0].cumulativeGpa4 ?? null : cumulativeGpa4(active);
  return <div><dt>GPA tích lũy (hệ 4)</dt><dd>{value === null ? "—" : value.toFixed(2) + " / 4"}</dd></div>;
}

/**
 * Component chỉ hiển thị khi in (@media print).
 * Render bảng điểm đầy đủ: thông tin sinh viên, bảng học phần,
 * mã xác thực blockchain và QR Code link xác minh.
 */
export function PrintTranscript({ data }) {
  if (!data) return null;
  const terms = Array.isArray(data) ? data : [data];
  if (terms.length === 1) return <PrintTerm data={terms[0]} />;

  const { file, qrSrc, url, draft } = terms[0];
  const { institution, studentName, studentId } = file.transcript;
  const qrSize = terms.length > 12 ? 196 : 152;
  const detailed = terms.some(({ file }) => hasDetails(file.transcript));
  return (
    <div className={`print-sheet ps-combined${detailed ? " print-sheet-detailed" : ""}`} aria-hidden="true">
      <header className="ps-header">
        <div className="min-w-0 flex-1 wrap-anywhere">
          <p className="mb-[4pt] text-[13pt] font-bold uppercase">{institution}</p>
          <h1>BẢNG ĐIỂM TỔNG HỢP</h1>
          <dl className="ps-info">
            <div><dt>Họ và tên</dt><dd>{studentName}</dd></div>
            <div><dt>Mã sinh viên</dt><dd>{studentId}</dd></div>
            <CumulativeGpa terms={terms} />
          </dl>
          {draft && <p className="mb-[3pt] text-[9pt] font-bold tracking-[.5pt] uppercase">Bản nháp · Chưa phát hành trên blockchain</p>}
        </div>
        {qrSrc && <div className="ps-qr">
          <a href={url}><img src={qrSrc} width={qrSize} height={qrSize} alt="QR xác minh" /></a>
          <small>Quét để xác minh {terms.length} học kỳ</small>
        </div>}
      </header>
      {terms.map(({ file, record }) => (
        <section className="mb-[12pt] break-inside-avoid [&_h2]:mb-[4pt] [&_h2]:break-after-avoid [&_h2]:text-[12pt]" key={file.fingerprint ?? file.transcript.term}>
          <h2>{file.transcript.term}</h2>
          {record?.revokedAt > 0 && <p className="my-[3pt] text-[10pt] font-bold text-[#c00]">
            {record.replacement ? "ĐÃ ĐƯỢC THAY THẾ" : "ĐÃ THU HỒI"}
          </p>}
          {hasDetails(file.transcript)
            ? <DetailedCourses transcript={file.transcript} combined />
            : <Courses courses={file.transcript.courses} />}
        </section>
      ))}
    </div>
  );
}

const regularFields = ["regular1", "regular2", "regular3", "regular4"];
const detailAfterRegular = ["regularAverage", "examEligible", "finalExam"];
const summaryFields = [
  ["termGpa10", TERM_DETAILS.termGpa10], ["termGpa4", TERM_DETAILS.termGpa4],
  ["registeredCredits", TERM_DETAILS.registeredCredits], ["totalCreditsEarned", ["Tổng số tín chỉ tích lũy", "integer"]],
  ["passedCredits", TERM_DETAILS.passedCredits], ["debtCredits", TERM_DETAILS.debtCredits],
  ["cumulativeStanding", TERM_DETAILS.cumulativeStanding], ["termStanding", TERM_DETAILS.termStanding],
  ["academicStatus", TERM_DETAILS.academicStatus]
];

function printValue(value, type) {
  return value == null ? "" : type === "decimal" ? scoreFormat.format(value) : value;
}

function hasDetails(transcript) {
  return Object.keys(TERM_DETAILS).some((key) => transcript[key] !== undefined) ||
    transcript.courses.some((course) => Object.keys(COURSE_DETAILS).some((key) => course[key] !== undefined));
}

function DetailedCourses({ transcript: source, combined }) {
  const [transcript] = gradedTerms([source]);
  const termSummary = summaryFields.filter(([key]) => transcript[key] != null &&
    (!combined || key === "termGpa10" || key === "termGpa4"));
  const detailHeader = (key) => <th key={key} scope="col" rowSpan={2}>{COURSE_DETAILS[key][0]}</th>;
  const detailCell = (course, key) => <td key={key}>{printValue(course[key], COURSE_DETAILS[key][1])}</td>;
  return (
    <>
      <table className="ps-table ps-detailed-table">
        <thead>
          <tr>
            <th scope="col" rowSpan={2}>STT</th>
            <th scope="col" rowSpan={2}>Mã lớp học phần</th>
            <th scope="col" rowSpan={2}>Tên môn học / học phần</th>
            <th scope="col" rowSpan={2}>Số tín chỉ</th>
            <th scope="colgroup" colSpan={4}>Thường xuyên · Hệ số 1</th>
            {detailAfterRegular.map(detailHeader)}
            <th scope="col" rowSpan={2}>Điểm tổng kết</th>
            {detailHeader("letterGrade")}<th rowSpan={2}>Hệ 4</th>{detailHeader("note")}<th rowSpan={2}>Trạng thái</th>
          </tr>
          <tr>{regularFields.map((key, index) => <th key={key} scope="col">{index + 1}</th>)}</tr>
        </thead>
        <tbody>
          {transcript.courses.map((course, index) => (
            <tr key={course.code}>
              <td>{course.sequence ?? index + 1}</td><td>{course.code}</td><td>{course.title}</td><td>{course.credits}</td>
              {regularFields.map((key) => detailCell(course, key))}
              {detailAfterRegular.map((key) => detailCell(course, key))}
              <td>{formatCourseScore(course.scoreHundredths)}</td>
              {detailCell(course, "letterGrade")}<td>{printValue(courseGrade(course.scoreHundredths)?.points, "decimal")}</td>
              {detailCell(course, "note")}{detailCell(course, "passed")}
            </tr>
          ))}
        </tbody>
      </table>
      {termSummary.length > 0 && <dl className="ps-info mb-[8pt] gap-y-[3pt]">
        {termSummary.map(([key, [label, type]]) => (
          <div key={key}><dt>{label}</dt><dd>{printValue(transcript[key], type)}</dd></div>
        ))}
      </dl>}
    </>
  );
}

function Courses({ courses }) {
  const summary = gradeSummary(courses);
  return (
    <table className="ps-table">
      <thead>
        <tr>
          <th>Mã học phần</th>
          <th>Tên học phần</th>
          <th className="text-center">Tín chỉ</th>
          <th className="text-center">Điểm / 10</th>
        </tr>
      </thead>
      <tbody>
        {courses.map(({ code, title, credits, scoreHundredths }) => (
          <tr key={code}>
            <td>{code}</td>
            <td>{title}<small className="block">{gradeLabel(scoreHundredths)}</small></td>
            <td className="text-center">{credits}</td>
            <td className="text-center">{formatCourseScore(scoreHundredths)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td colSpan={2}><strong>GPA tham khảo · {gpa(courses)}</strong></td>
          <td className="text-center"><strong>{summary.credits} TC</strong></td>
          <td className="text-center">
            <strong>TB: {summary.average === null ? "—" : scoreFormat.format(summary.average)}</strong>
          </td>
        </tr>
      </tfoot>
    </table>
  );
}

function PrintTerm({ data }) {
  const { file, record, qrSrc, draft, url } = data;
  const { transcript, fingerprint } = file;
  const { studentName, studentId, institution, program, term, courses,
          totalCreditsEarned, graduationStatus } = transcript;
  const detailed = hasDetails(transcript);

  return (
    <div className={detailed ? "print-sheet print-sheet-detailed" : "print-sheet"} aria-hidden="true">
      <header className="ps-header">
        <div className="min-w-0 flex-1 wrap-anywhere">
          <p className="mb-[4pt] text-[13pt] font-bold uppercase">{institution}</p>
          <h1>BẢNG ĐIỂM HỌC KỲ</h1>
          <p className="mt-[3pt] text-[#333] italic">{term}</p>
        </div>
        <div className="ps-qr">
          {qrSrc && <><a href={url}><img src={qrSrc} width={104} height={104} alt="QR xác minh" /></a>
            <small>Quét để xác minh</small></>}
        </div>
      </header>

      <dl className="ps-info">
        <div><dt>Họ và tên</dt><dd>{studentName}</dd></div>
        <div><dt>Mã sinh viên</dt><dd>{studentId}</dd></div>
        <div><dt>Chương trình đào tạo</dt><dd>{program}</dd></div>
        {!detailed && totalCreditsEarned != null && (
          <div><dt>Tổng tín chỉ tích lũy</dt><dd>{totalCreditsEarned} TC</dd></div>
        )}
        <CumulativeGpa terms={[data]} />
        {graduationStatus && (
          <div><dt>Trạng thái tốt nghiệp</dt><dd>{graduationStatus}</dd></div>
        )}
      </dl>

      {detailed ? <DetailedCourses transcript={transcript} /> : <Courses courses={courses} />}

      <footer className="mt-[4pt] break-inside-avoid border-t-[1pt] border-[#aaa] pt-[8pt]">
        {draft ? <p className="mb-[3pt] text-[9pt] font-bold tracking-[.5pt] uppercase">Bản nháp · Chưa phát hành trên blockchain</p> : <div>
          <p className="mb-[3pt] text-[9pt] font-bold tracking-[.5pt] uppercase">Xác thực bằng Blockchain</p>
          <p className="mb-[3pt] rounded-[2pt] bg-[#f5f5f5] px-[4pt] py-[2pt] font-['Courier_New',Courier,monospace] text-[7.5pt] break-all">{fingerprint}</p>
          {record && (
            <p className="mb-[2pt] text-[8pt] text-[#333]">
              Phát hành: {dateFormat.format(record.issuedAt * 1000)}
              {" · "}Địa chỉ phát hành: {record.issuer}
            </p>
          )}
          {record?.revokedAt > 0 && (
            <p className="my-[3pt] text-[10pt] font-bold text-[#c00]">
              ⚠ {record.replacement ? "ĐÃ ĐƯỢC THAY THẾ" : "ĐÃ THU HỒI"} · {dateFormat.format(record.revokedAt * 1000)}
            </p>
          )}
          <p className="mt-[2pt] text-[7.5pt] break-all text-[#333]"><a href={url}>{url}</a></p>
        </div>}
      </footer>
    </div>
  );
}
