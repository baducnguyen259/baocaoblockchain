import React from "react";

// Giữ nguyên nội dung để người dùng có thể chạm hoặc dùng phím Tab để đọc đủ.
export function ShortText({ children }) {
  return <span className="short-text" title={children} tabIndex={0}>{children}</span>;
}
