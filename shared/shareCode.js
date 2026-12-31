/** Kiểm tra tiền tố bd1_ và 43 ký tự Base64URL của mã chia sẻ. */
export function isShareCode(value) {
  return /^bd1_[A-Za-z0-9_-]{43}$/u.test(value);
}
