import { useEffect, useState } from "react";
import QRCode from "qrcode";

export function createQrImage(value, size, margin = 1) {
  return QRCode.toDataURL(value, { width: size * 2, margin, errorCorrectionLevel: "M" });
}

/**
 * Render một QR Code dạng thẻ <img> từ value.
 * Dùng data URL (base64 PNG) nên in được tốt qua @media print.
 */
export function QrCode({ value, size = 160, className }) {
  const [src, setSrc] = useState(null);

  useEffect(() => {
    if (!value) { setSrc(null); return; }
    createQrImage(value, size)
      .then(setSrc)
      .catch(() => setSrc(null));
  }, [value, size]);

  if (!src) return null;
  return (
    <img
      src={src}
      width={size}
      height={size}
      alt="QR Code xác minh bảng điểm"
      className={className}
      style={{ imageRendering: "pixelated" }}
    />
  );
}
