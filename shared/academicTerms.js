const collator = new Intl.Collator("vi", { numeric: true, sensitivity: "base" });
export const MAX_TERMS = 32;

function academicTermParts(term) {
  const year = /\b(\d{4})\s*[-–—/]\s*\d{4}\b/u.exec(term)?.[1];
  const semester = /(?:HK|(?:học\s+)?k[ỳì])\s*(\d+)/iu.exec(term)?.[1];
  return year && semester ? { year: Number(year), semester: Number(semester) } : null;
}

export function academicTermKey(term) {
  const parts = academicTermParts(term);
  return parts ? `${parts.year}:${parts.semester}` : term.trim().toLocaleLowerCase("vi");
}

export function compareAcademicTerms(first, second) {
  const left = academicTermParts(first);
  const right = academicTermParts(second);
  if (left && right) return left.year - right.year || left.semester - right.semester;
  if (left || right) return left ? -1 : 1;
  return collator.compare(first, second);
}
