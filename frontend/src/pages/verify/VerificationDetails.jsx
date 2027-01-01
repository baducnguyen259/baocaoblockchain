import { ShortText } from "../../components/ui/ShortText.jsx";
import { gpa, gradeLabel } from "#shared/gpa.js";
import { gradeSummary } from "#shared/transcript.js";
import { dateFormat, formatCourseScore, scoreFormat, verificationUrl } from "../../utils/format.js";

export function IssuerDetails({ record, registryId }) {
  return (
    <>
      {record.issuerName && <div><dt>Đơn vị cấp đã xác nhận</dt><dd><ShortText>{record.issuerName}</ShortText></dd></div>}
      <div><dt>Địa chỉ phát hành</dt><dd>{record.issuer}</dd></div>
      <div><dt>Thời gian phát hành</dt><dd>{dateFormat.format(record.issuedAt * 1000)}</dd></div>
      {record.revokedAt > 0 && (
        <div><dt>{record.replacement ? "Thời gian thay thế" : "Thời gian thu hồi"}</dt>
          <dd>{dateFormat.format(record.revokedAt * 1000)}</dd></div>
      )}
      {record.replacement && (
        <div><dt>Bản đính chính</dt><dd><a className="button plain"
          href={verificationUrl({ fingerprint: record.replacement, registryId })}>Xác minh bản mới</a></dd></div>
      )}
    </>
  );
}

export function DocumentDetails({ file, record }) {
  const { studentName, studentId, institution, program, term, courses } = file.transcript;
  const summary = gradeSummary(courses);
  const details = [
    ["Họ và tên", <ShortText>{studentName}</ShortText>], ["Mã sinh viên", studentId],
    ["Đơn vị đào tạo", <ShortText>{institution}</ShortText>],
    ["Chương trình đào tạo", <ShortText>{program}</ShortText>], ["Học kỳ", <ShortText>{term}</ShortText>],
    ["GPA tham khảo", gpa(courses)],
    ["Điểm trung bình", (file.transcript.termGpa10 ?? summary.average) === null ? "Chưa có điểm"
      : `${scoreFormat.format(file.transcript.termGpa10 ?? summary.average)} / 10`],
    ["Mã xác thực", file.fingerprint]
  ];
  return (
    <>
      <dl className="document-meta">
        {details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        <IssuerDetails record={record} registryId={file.registryId} />
      </dl>
      <div className="table-scroll mt-4">
        <table>
          <thead>
            <tr><th scope="col">Học phần</th><th scope="col">Tín chỉ</th><th scope="col">Điểm / 10</th></tr>
          </thead>
          <tbody>
            {courses.map(({ code, title, credits, scoreHundredths }) => (
              <tr key={code}>
                <td><ShortText>{`${code} · ${title}`}</ShortText></td><td>{credits}</td><td>{formatCourseScore(scoreHundredths) || "Chưa có điểm"}<small className="block">{gradeLabel(scoreHundredths)}</small></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
