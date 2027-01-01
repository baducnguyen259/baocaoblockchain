import { ShortText } from "../components/ui/ShortText.jsx";
import { gradeLabel, gpa } from "#shared/gpa.js";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { gradeSummary } from "#shared/transcript.js";
import { dateFormat, formatCourseScore, scoreFormat } from "#shared/format.js";

function Semester({ file, record }) {
  const { term, courses, termGpa10 } = file.transcript;
  const summary = gradeSummary(courses);
  const average = termGpa10 ?? summary.average;
  return <section className="card my-4">
    <h2>{term}</h2>
    <p>Người cấp · {record.fullName || "Chưa cập nhật"}</p>
    <p>Chức vụ · {record.position || "Chưa cập nhật"}</p>
    <p className="text-sm text-muted">Ví phát hành {record.issuer}</p>
    {Boolean(record.revokedAt) && <strong className="text-error">Đã thu hồi hoặc thay thế</strong>}
    <p className="mt-1 text-muted">
      {summary.credits} tín chỉ · Điểm trung bình {average === null ? "—" : scoreFormat.format(average)}
    </p>
    <p>GPA · {gpa(courses)}</p>
    <table className="my-4 [&_td]:px-1 [&_th]:px-1">
      <thead><tr><th>Học phần</th><th className="text-right">TC</th><th className="text-right">Điểm</th></tr></thead>
      <tbody>{courses.map(course => <tr key={course.code}>
        <td><ShortText>{course.title}</ShortText><small className="block text-muted">{course.code}</small><small className="block">{gradeLabel(course.scoreHundredths)}</small></td>
        <td className="text-right">{course.credits}</td>
        <td className="text-right whitespace-nowrap">{formatCourseScore(course.scoreHundredths) || "—"}</td>
      </tr>)}</tbody>
    </table>
    <details className="text-sm text-muted">
      <summary className="cursor-pointer py-2 font-medium text-primary">Thông tin phát hành</summary>
      <p>{dateFormat.format(Number(record.issuedAt) * 1000)}</p>
      <p className="mt-2">Mã xác thực {file.fingerprint}</p>
    </details>
  </section>;
}

function MobileVerification({ files, records }) {
  const { studentName, studentId, institution, program } = files[0].transcript;
  const valid = records.every(record => !record.revokedAt);
  return <main className="mx-auto max-w-[680px] px-4 py-7 leading-relaxed wrap-anywhere">
    <small className="text-muted">Sổ bảng điểm · Mạng demo</small>
    <h1 className="my-2 text-2xl"><ShortText>{`${studentName} · ${studentId}`}</ShortText></h1>
    <p><ShortText>{`${institution} · ${program}`}</ShortText></p>
    <strong className={valid ? "text-[#087048]" : "text-error"}>
      {valid ? "Đã xác minh " + files.length + " học kỳ" : "Có học kỳ không còn hiệu lực"}
    </strong>
    {files.map((file, index) => <Semester key={file.fingerprint} file={file} record={records[index]}/>)}
  </main>;
}

export function renderPage(files, records) {
  return renderToStaticMarkup(<MobileVerification files={files} records={records}/>);
}
