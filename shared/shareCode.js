export function isShareCode(value) {
  return /^bd1_[A-Za-z0-9_-]{43}$/u.test(value);
}
