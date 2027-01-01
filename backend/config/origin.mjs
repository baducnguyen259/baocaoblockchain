export const origin = new URL(process.env.OFFICE_ORIGIN || process.env.RENDER_EXTERNAL_URL);
if (origin.protocol !== "https:" &&
  !(origin.protocol === "http:" && ["localhost", "127.0.0.1"].includes(origin.hostname))) {
  throw new Error("OFFICE_ORIGIN phải là địa chỉ HTTPS hoặc HTTP loopback khi thử cục bộ.");
}
