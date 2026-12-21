import { appBaseUrl } from "../utils/format.js";

export async function officeRequest(path, data) {
  const response = await fetch(new URL(`office/${path}`, appBaseUrl()), {
    cache: "no-store",
    ...(data === undefined ? {} : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    })
  });
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error("Dịch vụ phòng đào tạo chưa sẵn sàng.");
  }
  const value = await response.json();
  if (!response.ok) {
    if (response.status === 401 && path !== "login" && path !== "campus/login") window.dispatchEvent(new Event("office-session-expired"));
    throw Object.assign(new Error(value.message), { status: response.status });
  }
  return value;
}
