import { useEffect, useState } from "react";
import { createQrImage } from "../components/ui/QrCode.jsx";
import { transcriptSetUrl } from "../utils/format.js";
import { compareAcademicTerms } from "#shared/academicTerms.js";

export function useTranscriptPrint(chain) {
  const [printData, setPrintData] = useState(null);

  useEffect(() => {
    if (!printData) return;
    let current = true;
    const images = [...document.querySelectorAll(".print-sheet img")];
    Promise.allSettled(images.map((image) => image.decode())).then(() => {
      if (current) window.print();
    });
    return () => { current = false; };
  }, [printData]);

  async function preparePrint(value) {
    const terms = Array.isArray(value) ? [...value] : [value];
    terms.sort((a, b) => compareAcademicTerms(a.file.transcript.term, b.file.transcript.term));
    if (terms[0].draft) {
      setPrintData(terms);
      return;
    }
    const url = transcriptSetUrl(terms.map(({ file }) => file), chain.config.verificationOrigin);
    const qrSrc = await createQrImage(url, 300, 4);
    setPrintData([{ ...terms[0], qrSrc, url }, ...terms.slice(1)]);
  }

  return { printData, preparePrint, clearPrint: () => setPrintData(null) };
}
