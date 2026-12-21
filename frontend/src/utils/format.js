import { orderedFiles, setCode } from "#shared/transcriptSet.js";

export { dateFormat, formatCourseScore, scoreFormat } from "#shared/format.js";

export function shortHex(value) {
  return `${value.slice(0, 10)}…${value.slice(-8)}`;
}

function downloadJson(value, filename) {
  const content = new Blob([JSON.stringify(value, null, 2) + "\n"], { type: "application/json" });
  const url = URL.createObjectURL(content);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function studentFilename(studentId) {
  return studentId.replace(/[^a-z0-9_-]/giu, "-").slice(0, 32);
}

export function downloadTranscript(file) {
  downloadJson(file, `bang-diem-${studentFilename(file.transcript.studentId)}-${file.fingerprint.slice(2, 10)}.json`);
}

export function downloadTranscriptSet(files) {
  downloadJson(files, `bang-diem-cac-hoc-ky-${studentFilename(files[0].transcript.studentId)}.json`);
}
export function appBaseUrl() {
  return new URL(import.meta.env.BASE_URL, window.location.href);
}

export function verificationUrl({ fingerprint, registryId }, shareCode) {
  const url = appBaseUrl();
  url.search = new URLSearchParams({ f: fingerprint, r: registryId }).toString();
  if (shareCode) url.hash = shareCode;
  return url.href;
}

export function transcriptSetUrl(files, origin) {
  const ordered = orderedFiles(files);
  const url = origin ? new URL(origin) : appBaseUrl();
  url.search = new URLSearchParams({ f: setCode(ordered), r: ordered[0].registryId }).toString();
  return url.href;
}
