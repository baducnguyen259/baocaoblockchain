import { ShortText } from "../../components/ui/ShortText.jsx";
import { useEffect, useState } from "react";
import { officeRequest } from "../../services/office.js";
import { gpa, gradeLabel } from "#shared/gpa.js";
import { gradeSummary } from "#shared/transcript.js";
import { dateFormat, formatCourseScore, scoreFormat, verificationUrl } from "../../utils/format.js";

// Hồ sơ do trường cập nhật chỉ được hiển thị khi ví trùng với ví trên blockchain.
function IssuerDetails({ record, registryId, fingerprint, institution }) {
  const [profile, setProfile] = useState(null);
  useEffect(() => {
    let current = true;
    officeRequest("issuer?fingerprint=" + encodeURIComponent(fingerprint)).then(data => {
      if (current && data?.wallet?.toLowerCase() === record.issuer.toLowerCase()) setProfile(data);
    }).catch(() => { /* Vẫn hiển thị ví và hiệu lực trên chuỗi khi kho hồ sơ mất kết nối. */ });
    return () => { current = false; };
  }, [fingerprint, record.issuer]);
  return (
    <>
      <div><dt>Trường</dt><dd>{institution || profile?.institution || "Chưa cập nhật"}</dd></div>
      <div><dt>Người cấp</dt><dd>{profile?.fullName || "Chưa cập nhật"}</dd></div>
      <div><dt>Chức vụ</dt><dd>{profile?.position || "Chưa cập nhật"}</dd></div>
      {profile?.fullName && <div><dt>Nguồn thông tin</dt><dd>Hồ sơ hiện tại do trường cung cấp</dd></div>}
      {record.issuerName && <div><dt>Đơn vị cấp đã xác nhận</dt><dd><ShortText>{record.issuerName}</ShortText></dd></div>}
      <div><dt>Địa chỉ ví ký</dt><dd>{record.issuer}</dd></div>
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

// Mã QR nhiều kỳ có thể chứa các ví ký khác nhau và không có tệp chi tiết.
export function ChainDetails({ entries, registryId }) {
  const [index, setIndex] = useState(0);
  const { fingerprint, record } = entries[index];
  return <>
    {entries.length > 1 && <label>Xem thông tin phát hành
      <select value={index} onChange={event => setIndex(Number(event.target.value))}>
        {entries.map((entry, i) => <option key={entry.fingerprint} value={i}>Bản ghi {i + 1}</option>)}
      </select>
    </label>}
    <dl className="document-meta">
      <div><dt>Mã xác thực</dt><dd>{fingerprint}</dd></div>
      <IssuerDetails key={fingerprint} fingerprint={fingerprint} record={record} registryId={registryId} />
    </dl>
  </>;
}

export function DocumentDetails({ file, record }) {
  const { studentName, studentId, institution, program, term, courses } = file.transcript;
  const summary = gradeSummary(courses);
  const details = [
    ["Họ và tên", <ShortText>{studentName}</ShortText>], ["Mã sinh viên", studentId],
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
        <IssuerDetails key={file.fingerprint} fingerprint={file.fingerprint} record={record} registryId={file.registryId} institution={institution} />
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
